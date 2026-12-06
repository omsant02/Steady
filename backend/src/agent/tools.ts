import type { Address } from "viem";
import {
  DEFAULT_COINS,
  getFundingSnapshot,
  getRangeSignal,
} from "../hyperliquid/market.js";
import {
  CARRY_COIN,
  getCarryHealth,
  getHlpEquity,
  getLendingState,
} from "../hyperliquid/hl.js";
import { getRealPositions } from "../hyperliquid/positions.js";
import { hubDeployPct } from "../config.js";
import { getCarryPlan, hubInvestRoomUsd, minCarryOpenUsd } from "./capacity.js";
import { executeHyperliquid } from "./hlExecute.js";
import {
  CAPS,
  MAX_CHANGE_PER_CYCLE_PCT,
  STRATEGIES,
  checkProposal,
  type Allocation,
} from "./guardrails.js";
import { getWalletAssets } from "../chain/walletAssets.js";
import {
  fromUnits,
  getAllTokenMeta,
  getFundSplit,
  getHoldings,
  syncDepositsToHub,
} from "../chain/robinhood.js";
import {
  accrueMorphoYield,
  creditSurplusYield,
  rotateBySymbol,
  rotateToTarget,
} from "../chain/rotation.js";
import { getStockQuotes } from "../chain/prices.js";
import { getStockYield } from "./morpho.js";
import {
  appendDecision,
  currentUser,
  getBook,
  getProfile,
  readDecisions,
  saveBook,
  type ActionRecord,
} from "./state.js";

// Used only if the live rate request fails. Last values seen on the testnet UI.
const FALLBACK_LENDING_APY_PCT = 1.9;
const FALLBACK_HLP_APR_PCT = 4;

// Carry is only worth opening when its funding beats USDC lending by at least this many points.
const CARRY_MIN_EDGE_PCT = 2;

const HL_API =
  process.env.HL_TESTNET === "false"
    ? "https://api.hyperliquid.xyz"
    : "https://api.hyperliquid-testnet.xyz";
const HLP_VAULT_ADDRESS = "0xa15099a30bbf2e68942d6f4c43d70d04faeab0a0";

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

async function hlInfo(body: Record<string, unknown>): Promise<any> {
  const res = await fetch(`${HL_API}/info`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Live lending supply APY and HLP APR from Hyperliquid's public info API.
async function getLiveRates() {
  const [lend, hlp] = await Promise.allSettled([
    hlInfo({ type: "borrowLendReserveState", token: 0 }),
    hlInfo({ type: "vaultDetails", vaultAddress: HLP_VAULT_ADDRESS }),
  ]);

  const supply =
    lend.status === "fulfilled" ? Number(lend.value?.supplyYearlyRate) : NaN;
  const util =
    lend.status === "fulfilled" ? Number(lend.value?.utilization) : NaN;
  const apr = hlp.status === "fulfilled" ? Number(hlp.value?.apr) : NaN;

  return {
    lending: Number.isFinite(supply)
      ? {
          supplyApyPct: Number((supply * 100).toFixed(2)),
          utilizationPct: Number.isFinite(util)
            ? Number((util * 100).toFixed(1))
            : null,
          source: "live",
          note: "USDC supply rate read live from Hyperliquid; variable",
        }
      : {
          supplyApyPct: FALLBACK_LENDING_APY_PCT,
          utilizationPct: null,
          source: "fallback",
          note: "live read failed; last value seen on the testnet Earn page",
        },
    hlp: Number.isFinite(apr)
      ? {
          aprPct: Number((apr * 100).toFixed(2)),
          source: "live",
          note: "read live from Hyperliquid vault details; illiquid, 4-day lockup",
        }
      : {
          aprPct: FALLBACK_HLP_APR_PCT,
          source: "fallback",
          note: "live read failed; last value seen on the vault page; illiquid, 4-day lockup",
        },
  };
}

// The carry coin's perp funding, annualized in percent. Hyperliquid reports an hourly rate.
async function getCarryFundingPct(): Promise<number | null> {
  const res = await hlInfo({ type: "metaAndAssetCtxs" });
  const i = res?.[0]?.universe?.findIndex((u: any) => u.name === CARRY_COIN);
  const hourly = Number(res?.[1]?.[i]?.funding);
  return i >= 0 && Number.isFinite(hourly) ? hourly * 24 * 365 * 100 : null;
}

export const toolDeclarations = [
  {
    type: "function",
    name: "get_wallet_assets",
    description:
      "What the current user holds: funds already deposited in the vaults, USDC on HyperEVM, stock tokens on Robinhood Chain (wallet and vault, with USD values), and HyperCore spot balances. Read-only; use it to suggest deposits.",
    parameters: {
      type: "object",
      properties: {
        detail: { type: "boolean", description: "Optional. Unused." },
      },
    },
  },
  {
    type: "function",
    name: "get_market_snapshot",
    description:
      "Current perp funding rates (annualized %), prices, and 1-year range signals for the given coins (the carry coin is always included), the live lending supply APY and HLP APR, whether carry can open now (carry.available, carry.coin, carry.minOpenUsd), plus live stock quotes (price, day move, position in the 52-week range) for the Robinhood Chain stock tokens.",
    parameters: {
      type: "object",
      properties: {
        coins: {
          type: "array",
          items: { type: "string" },
          description:
            "Coins to look at, e.g. ['ETH','BTC','SOL']. Defaults to ETH, BTC, SOL plus the carry coin.",
        },
      },
    },
  },
  {
    type: "function",
    name: "get_portfolio",
    description:
      "The user's mode (savings or goals), risk tier, deployable funds, how those funds split between Hyperliquid and Robinhood Chain, how much of the Hyperliquid funds may be deployed and how much room is left, the carry plan (whether carry is recommended now and at what size, worked out in code), the real Hyperliquid positions (lending, HLP, carry), their stock-token holdings (with how much of each is already in USDG), current allocation (percent per strategy), the caps for their tier, and the goal when the mode is goals.",
    parameters: {
      type: "object",
      properties: {
        detail: {
          type: "boolean",
          description: "Set true to include raw lending and HLP state.",
        },
      },
    },
  },
  {
    type: "function",
    name: "propose_allocation",
    description:
      "Propose a new target allocation (percent of deployable funds per strategy, remainder stays idle cash). The guardrails check it; if approved, the actions are executed. If rejected, the reasons are returned so you can propose a corrected allocation. Hyperliquid strategies can only use funds deposited on Hyperliquid, and only the investable share. For stock tokens on Robinhood Chain, set the 'rotate' map instead of stocks/robinhood: it decides, per stock, how much sits in USDG on Morpho; the stocks and robinhood percentages are then computed for you.",
    parameters: {
      type: "object",
      properties: {
        carry: {
          type: "number",
          description:
            "Delta-neutral carry on Hyperliquid, percent. It is opened or closed in one go: set 0 to close, or a size to open; it is not resized afterwards.",
        },
        lending: {
          type: "number",
          description: "Hyperliquid USDC lending (portfolio-margin), percent.",
        },
        hlp: {
          type: "number",
          description:
            "HLP vault, percent. Illiquid (4-day lock), can only grow.",
        },
        directional: {
          type: "number",
          description: "Not live. Always 0.",
        },
        rotate: {
          type: "object",
          description:
            'Per stock held on Robinhood Chain: the percent (0 to 100) of that holding that should sit in USDG earning the Morpho rate. 0 keeps it as stock, 100 sells all of it into USDG. Include every stock the user holds, e.g. {"PLTR":100,"AMZN":50,"NFLX":0}.',
          properties: {
            TSLA: { type: "number" },
            AMZN: { type: "number" },
            AMD: { type: "number" },
            NFLX: { type: "number" },
            PLTR: { type: "number" },
          },
        },
        stocks: {
          type: "number",
          description:
            "Only if you do not set rotate: stock tokens held on Robinhood Chain, percent.",
        },
        robinhood: {
          type: "number",
          description:
            "Only if you do not set rotate: stock tokens sold into USDG and lent on Morpho, percent.",
        },
        reasoning: {
          type: "string",
          description: "Short plain-language explanation shown to the user.",
        },
      },
      required: ["carry", "lending", "hlp", "directional", "reasoning"],
    },
  },
];

// Deployable funds = Hyperliquid deposits (hub) + stock tokens in the Robinhood vault at live prices.
// Falls back to the stored book value if the on-chain read fails.
async function getFunds(fallbackUsd: number) {
  try {
    const split = await getFundSplit(currentUser() as Address);
    if (Number.isFinite(split.totalUsd)) {
      return { usd: split.totalUsd, source: "hub" as const, split };
    }
  } catch {
    // fall through to the book value
  }
  return { usd: fallbackUsd, source: "book" as const, split: null };
}

type Funds = Awaited<ReturnType<typeof getFunds>>;

// How much more the Hyperliquid strategies may take, in dollars, plus the real positions.
async function hyperliquidRoom(funds: Funds) {
  const investablePct = funds.split
    ? (funds.split.hubSharePct * hubDeployPct()) / 100
    : 0;
  const positions =
    funds.split && funds.split.hubUsd > 0
      ? await getRealPositions().catch(() => null)
      : null;
  let roomUsd: number | null = null;
  if (funds.split && positions && funds.usd > 0) {
    roomUsd = round2(
      await hubInvestRoomUsd(funds.usd, investablePct, positions.investedUsd).catch(
        () => 0,
      ),
    );
  }
  return { investablePct, positions, roomUsd };
}

// The carry plan plus the funding-versus-lending comparison, so the code (not the model)
// says whether carry is worth opening.
async function getCarryAdvice(
  totalUsd: number,
  roomUsd: number | null,
  carryUsd: number,
) {
  const [plan, fundingPct, rates] = await Promise.all([
    getCarryPlan(roomUsd, totalUsd, carryUsd),
    getCarryFundingPct().catch(() => null),
    getLiveRates(),
  ]);
  const lendingPct = rates.lending.supplyApyPct;
  const edgePct = fundingPct === null ? null : round2(fundingPct - lendingPct);
  return {
    ...plan,
    fundingAnnualPct: fundingPct === null ? null : round2(fundingPct),
    lendingApyPct: lendingPct,
    edgePct,
    recommended:
      plan.fitsNow && edgePct !== null && edgePct >= CARRY_MIN_EDGE_PCT,
  };
}

async function getStockMarket() {
  try {
    const metas = await getAllTokenMeta();
    const quotes = await getStockQuotes(metas.map((m) => m.symbol));
    return Object.values(quotes).filter(Boolean);
  } catch {
    return [];
  }
}

async function getMarketSnapshot(args: Record<string, unknown>) {
  const requested =
    Array.isArray(args.coins) && args.coins.length
      ? (args.coins as string[])
      : DEFAULT_COINS;
  // The carry coin's funding rate is always part of the snapshot.
  const coins = requested.includes(CARRY_COIN)
    ? requested
    : [...requested, CARRY_COIN];
  const [funding, rates, stocks, carryHealth] = await Promise.all([
    getFundingSnapshot(coins),
    getLiveRates(),
    getStockMarket(),
    getCarryHealth(),
  ]);
  const ranges = await Promise.all(
    coins.map((c) =>
      getRangeSignal(c).catch((e) => ({
        coin: c,
        error: e instanceof Error ? e.message : String(e),
      })),
    ),
  );
  const minOpenUsd = await minCarryOpenUsd(carryHealth).catch(() => null);
  return {
    funding,
    ranges,
    lending: rates.lending,
    hlp: rates.hlp,
    stocks,
    carry: {
      coin: CARRY_COIN,
      available: carryHealth.ok,
      reason: carryHealth.reason,
      // Smallest USDC amount that can open a carry right now (both legs must reach the minimum order).
      minOpenUsd,
    },
  };
}

async function getPortfolio(args: Record<string, unknown>) {
  const user = currentUser() as Address;
  const book = await getBook();
  const profile = await getProfile();

  // Keep the hub books in step with the Robinhood vault before reading them.
  try {
    await syncDepositsToHub(user, book.tier);
  } catch {
    // reading still works without the sync
  }

  const funds = await getFunds(book.totalUsd);
  const deployPct = hubDeployPct();
  const { investablePct, positions, roomUsd } = await hyperliquidRoom(funds);

  // Whether carry is recommended now and at what size, worked out in code so the model does no sums.
  const carry = await getCarryAdvice(funds.usd, roomUsd, positions?.carryUsd ?? 0);

  const rh = await getHoldings(user).catch(() => null);
  // Only the allocations of earlier decisions, not their wording, so old excuses are not copied.
  const recent = (await readDecisions(3)).map((d) => ({
    time: d.time,
    approved: d.approved,
    allocationPct: d.to,
  }));
  const daysLeft = profile.goalDate
    ? Math.max(
        0,
        Math.round((Date.parse(profile.goalDate) - Date.now()) / 86_400_000),
      )
    : null;
  const initial = STRATEGIES.every((s) => book.allocation[s] === 0);

  const base = {
    mode: profile.mode,
    tier: book.tier,
    totalUsd: funds.usd,
    totalUsdSource: funds.source,
    fundsByChain: funds.split
      ? {
          hyperliquidUsd: round2(funds.split.hubUsd),
          robinhoodUsd: round2(funds.split.rhUsd),
          hyperliquidSharePct: round1(funds.split.hubSharePct),
          // Share of the whole portfolio that Hyperliquid strategies may use. The rest of the
          // Hyperliquid deposits stays in the hub as an exit reserve.
          hyperliquidInvestablePct: round1(investablePct),
          deployCapPct: deployPct,
          // What is still free to invest on Hyperliquid, on top of the real positions.
          hyperliquidAvailableToInvestUsd: roomUsd,
          hyperliquidRoomPct:
            roomUsd !== null && funds.usd > 0
              ? round1((roomUsd / funds.usd) * 100)
              : null,
          robinhoodSharePct: round1(funds.split.rhSharePct),
        }
      : null,
    hyperliquidPositions: positions
      ? {
          lendingUsd: round2(positions.lendingUsd),
          hlpUsd: round2(positions.hlpUsd),
          hlpLockedUntil:
            positions.hlpLockedUntilMs > Date.now()
              ? new Date(positions.hlpLockedUntilMs).toISOString()
              : null,
          carryUsd: round2(positions.carryUsd),
        }
      : null,
    carry,
    stockHoldings: rh
      ? rh.holdings
          .filter((h) => h.units > 0n)
          .map((h) => ({
            symbol: h.symbol,
            units: fromUnits(h.units, h.decimals),
            priceUsd: h.priceUsd,
            valueUsd: round2(h.valueUsd),
            heldUsd: round2(h.heldUsd),
            rotatedIntoUsdgUsd: round2(h.rotatedUsd),
            rotatedPct:
              h.units > 0n
                ? round1((Number(h.rotatedUnits) / Number(h.units)) * 100)
                : 0,
          }))
      : [],
    goal:
      profile.mode === "goals"
        ? {
            name: profile.goalName,
            targetUsd: profile.targetUsd,
            goalDate: profile.goalDate,
            daysLeft,
          }
        : null,
    memoryNotes: profile.notes,
    recentDecisions: recent,
    allocationPct: book.allocation,
    isInitialDeployment: initial,
    caps: CAPS[book.tier],
    maxChangePerCyclePct: MAX_CHANGE_PER_CYCLE_PCT,
  };
  if (!args.detail) return base;
  const [lending, hlp] = await Promise.all([getLendingState(), getHlpEquity()]);
  return { ...base, lending, hlp };
}

// rotate map from the model: SYMBOL -> percent of that holding in USDG (0 to 100).
function parseRotate(raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== "object") return null;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v);
    if (Number.isFinite(n))
      out[k.toUpperCase()] = Math.min(100, Math.max(0, n));
  }
  return Object.keys(out).length > 0 ? out : null;
}

// The stocks / robinhood percentages that follow from a rotate map.
async function deriveRhTargets(
  user: Address,
  rotate: Record<string, number>,
  totalUsd: number,
) {
  const { holdings, totalUsd: rhUsd } = await getHoldings(user);
  let rotatedUsd = 0;
  for (const h of holdings) {
    const pct =
      rotate[h.symbol.toUpperCase()] ??
      (h.units > 0n ? (Number(h.rotatedUnits) / Number(h.units)) * 100 : 0);
    rotatedUsd += (h.valueUsd * pct) / 100;
  }
  return {
    robinhood: round1((rotatedUsd / totalUsd) * 100),
    stocks: round1(((rhUsd - rotatedUsd) / totalUsd) * 100),
  };
}

async function execute(
  current: Allocation,
  target: Allocation,
  totalUsd: number,
  rhUsd: number,
  rotate: Record<string, number> | null,
) {
  const actions: ActionRecord[] = [];

  actions.push(...(await executeHyperliquid(current, target, totalUsd)));

  // Robinhood Chain: accrue the Morpho yield, rotate stock <-> USDG per stock, credit any gain.
  if (rhUsd > 0 || current.robinhood > 0) {
    const user = currentUser() as Address;
    const stockYield = await getStockYield();
    const accrual = await accrueMorphoYield(stockYield.supplyApyPct);
    if (accrual) actions.push(accrual);

    if (rotate) {
      actions.push(...(await rotateBySymbol(user, rotate)));
    } else {
      actions.push(
        ...(await rotateToTarget(user, (target.robinhood / 100) * totalUsd)),
      );
    }
    actions.push(...(await creditSurplusYield(user)));
  }

  return actions;
}

async function proposeAllocation(args: Record<string, unknown>) {
  const book = await getBook();
  const user = currentUser() as Address;
  const current = book.allocation;
  const target = {} as Allocation;
  for (const s of STRATEGIES) {
    target[s] = args[s] === undefined ? current[s] : Number(args[s]);
  }
  const reasoning = String(args.reasoning ?? "");
  const initial = STRATEGIES.every((s) => current[s] === 0);

  const funds = await getFunds(book.totalUsd);
  const rotate =
    funds.split && funds.split.rhUsd > 0 ? parseRotate(args.rotate) : null;
  // Hyperliquid strategies may use only the deployable part of the hub deposits.
  const investablePct = funds.split
    ? (funds.split.hubSharePct * hubDeployPct()) / 100
    : undefined;

  // With a rotate map, the stocks and robinhood percentages are derived from it.
  if (rotate && funds.usd > 0) {
    try {
      const d = await deriveRhTargets(user, rotate, funds.usd);
      target.robinhood = d.robinhood;
      target.stocks = d.stocks;
    } catch {
      // keep the numbers the model gave
    }
  }

  // Carry rule: when carry fits and clearly beats lending, holding it at 0 is not accepted.
  if (funds.split && current.carry <= 0 && target.carry <= 0) {
    const room = await hyperliquidRoom(funds);
    const advice = await getCarryAdvice(
      funds.usd,
      room.roomUsd,
      room.positions?.carryUsd ?? 0,
    );
    if (advice.recommended && advice.sizePct !== null) {
      const reasons = [
        `carry rule: carry fits (minimum $${advice.minOpenUsd}, free room $${room.roomUsd}) and ${CARRY_COIN} funding of ${advice.fundingAnnualPct}% beats lending at ${advice.lendingApyPct}%. Set carry to ${advice.sizePct} and propose again.`,
      ];
      await appendDecision({
        time: new Date().toISOString(),
        tier: book.tier,
        from: current,
        to: target,
        approved: false,
        reasons,
        reasoning,
        actions: [],
      });
      return {
        approved: false,
        reasons,
        note: "Change only the carry percentage to the size given, keep the rest, then propose again.",
      };
    }
  }

  const verdict = checkProposal(book.tier, current, target, {
    initial,
    ...(funds.split
      ? {
          rhSharePct: funds.split.rhSharePct,
          hubSharePct: investablePct,
        }
      : {}),
  });
  if (!verdict.approved) {
    await appendDecision({
      time: new Date().toISOString(),
      tier: book.tier,
      from: current,
      to: target,
      approved: false,
      reasons: verdict.reasons,
      reasoning,
      actions: [],
    });
    return {
      approved: false,
      reasons: verdict.reasons,
      limits: {
        hyperliquidInvestablePct:
          investablePct !== undefined ? round1(investablePct) : null,
        robinhoodSharePct: funds.split ? round1(funds.split.rhSharePct) : null,
        caps: CAPS[book.tier],
        maxChangePerCyclePct: MAX_CHANGE_PER_CYCLE_PCT,
      },
      note: "stocks and robinhood are computed from your rotate map. Fix the Hyperliquid percentages or the rotate map, then propose again.",
    };
  }

  const rhUsd = funds.split?.rhUsd ?? 0;
  const actions = await execute(current, target, funds.usd, rhUsd, rotate);

  // Store what really exists, not what was asked for.
  if (funds.split && funds.usd > 0) {
    if (funds.split.hubUsd > 0) {
      try {
        const real = await getRealPositions();
        const pct = (usd: number) => round1((usd / funds.usd) * 100);
        target.lending = pct(real.lendingUsd);
        target.hlp = pct(real.hlpUsd);
        target.carry = pct(real.carryUsd);
      } catch {
        // keep the requested numbers if Hyperliquid cannot be read
      }
    }
    if (rhUsd > 0 || current.robinhood > 0) {
      try {
        const h = await getHoldings(user);
        target.stocks = round1((h.heldUsd / funds.usd) * 100);
        target.robinhood = round1((h.rotatedUsd / funds.usd) * 100);
      } catch {
        // keep the requested numbers
      }
    }
  }

  await saveBook({ ...book, allocation: target, totalUsd: funds.usd });
  await appendDecision({
    time: new Date().toISOString(),
    tier: book.tier,
    from: current,
    to: target,
    approved: true,
    reasons: [],
    reasoning,
    actions,
  });
  return { approved: true, newAllocationPct: target, actions };
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case "get_market_snapshot":
      return getMarketSnapshot(args);
    case "get_portfolio":
      return getPortfolio(args);
    case "get_wallet_assets":
      return getWalletAssets(currentUser());
    case "propose_allocation":
      return proposeAllocation(args);
    default:
      return { error: `Unknown tool: ${name}` };
  }
}