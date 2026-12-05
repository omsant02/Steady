import "dotenv/config";
import { ExchangeClient, HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import { privateKeyToAccount } from "viem/accounts";

const pk = process.env.PRIVATE_KEY as `0x${string}` | undefined;
if (!pk) throw new Error("PRIVATE_KEY missing in backend/.env");

const wallet = privateKeyToAccount(pk);
if (
  wallet.address.toLowerCase() !== (process.env.WALLET_B ?? "").toLowerCase()
) {
  throw new Error(`Key belongs to ${wallet.address}, not WALLET_B. Aborting.`);
}

export const OPERATOR = wallet.address;

const transport = new HttpTransport({
  isTestnet: process.env.HL_TESTNET === "true",
});
const info = new InfoClient({ transport });
const exchange = new ExchangeClient({ transport, wallet });

// ---- constants ----
// The coin the delta-neutral carry runs on. On testnet the ETH spot book is unusable, so the
// default is HYPE, which has a working spot book. Spot and perp are looked up at runtime.
export const CARRY_COIN = process.env.CARRY_COIN ?? "HYPE";
const USDC_TOKEN = 0;
const HLP_VAULT = "0xa15099a30bbf2e68942d6f4c43d70d04faeab0a0";
const BUILDER = process.env.BUILDER_ADDRESS as `0x${string}` | undefined;
const BUILDER_FEE = 100; // tenths of a basis point = 0.1%
const MIN_LEND_REMAINDER = 1; // API rejected a full withdraw: "Minimum amount supplied is $1"
// The exchange rejects order prices more than 80% away from the reference (mark) price.
const MAX_AWAY_FROM_MARK = 0.7;

// Hyperliquid prices: at most 5 significant figures
const fmt = (n: number) => Number(n.toPrecision(5)).toString();
const floorTo = (n: number, decimals: number) => {
  const f = 10 ** decimals;
  return Math.floor(n * f) / f;
};

async function topOfBook(coin: string) {
  const book = await info.l2Book({ coin });
  const bid = Number(book?.levels?.[0]?.[0]?.px);
  const ask = Number(book?.levels?.[1]?.[0]?.px);
  if (!bid || !ask) throw new Error(`No order book for ${coin}`);
  return { bid, ask };
}

// Throws if any order status carries an error, otherwise returns the statuses.
function checkOrder(label: string, res: unknown) {
  const statuses = (res as any)?.response?.data?.statuses ?? [];
  for (const s of statuses) {
    if (s?.error) throw new Error(`${label}: ${s.error}`);
  }
  return statuses;
}

const filledSize = (statuses: any[]) =>
  statuses.reduce((a, s) => a + Number(s?.filled?.totalSz ?? 0), 0);

// ---------------- read ----------------

export async function getCoreState() {
  const spot = await info.spotClearinghouseState({ user: OPERATOR });
  const balances = spot.balances
    .filter((b) => Number(b.total) > 0)
    .map((b) => ({ coin: b.coin, total: b.total, hold: b.hold }));
  let perpPositions: unknown[] = [];
  try {
    const perp = await info.clearinghouseState({ user: OPERATOR });
    perpPositions = perp.assetPositions.map((p) => p.position);
  } catch (e) {
    perpPositions = [{ error: e instanceof Error ? e.message : String(e) }];
  }
  return { account: OPERATOR, balances, perpPositions };
}

export async function getLendingState() {
  return info.borrowLendUserState({ user: OPERATOR });
}

export async function getHlpEquity() {
  const all = await info.userVaultEquities({ user: OPERATOR });
  const hlp = all.find(
    (v) => v.vaultAddress.toLowerCase() === HLP_VAULT.toLowerCase(),
  );
  return hlp ?? null; // { vaultAddress, equity, lockedUntilTimestamp } or null
}

// ---------------- delta-neutral carry ----------------

export type CarryPair = {
  coin: string;
  perpAsset: number;
  perpSzDecimals: number;
  spotCoin: string; // book name, e.g. "@1035"
  spotAsset: number; // 10000 + pair index
  spotToken: string; // base token name in spot balances
  spotSzDecimals: number;
};

const pairCache = new Map<string, CarryPair>();

// Finds the perp and the matching USDC spot pair for a coin (spot token is the coin or "U"+coin).
export async function getCarryPair(coin = CARRY_COIN): Promise<CarryPair> {
  const hit = pairCache.get(coin);
  if (hit) return hit;

  const [perp, spot] = await Promise.all([info.meta(), info.spotMeta()]);
  const perpAsset = perp.universe.findIndex((u) => u.name === coin);
  if (perpAsset < 0) throw new Error(`no ${coin} perp on this network`);

  const tokenByIndex = new Map(spot.tokens.map((t) => [t.index, t]));
  const pair = spot.universe.find((p) => {
    if (p.tokens[1] !== USDC_TOKEN) return false;
    const base = tokenByIndex.get(p.tokens[0])?.name;
    return base === coin || base === `U${coin}`;
  });
  if (!pair) throw new Error(`no ${coin}/USDC spot pair on this network`);
  const base = tokenByIndex.get(pair.tokens[0])!;

  const found: CarryPair = {
    coin,
    perpAsset,
    perpSzDecimals: perp.universe[perpAsset].szDecimals,
    spotCoin: pair.name,
    spotAsset: 10000 + pair.index,
    spotToken: base.name,
    spotSzDecimals: base.szDecimals,
  };
  pairCache.set(coin, found);
  return found;
}

export type CarryHealth = {
  ok: boolean;
  reason: string | null;
  coin: string;
  spotAsk?: number;
  spotBid?: number;
  spotMark?: number;
  perpBid?: number;
  perpMark?: number;
};

// Carry only opens when both order prices stay inside the exchange's reference-price limit.
export async function getCarryHealth(coin = CARRY_COIN): Promise<CarryHealth> {
  try {
    const pair = await getCarryPair(coin);
    const [spotBook, perpBook, spotCtxs, perpCtxs] = await Promise.all([
      topOfBook(pair.spotCoin),
      topOfBook(coin),
      info.spotMetaAndAssetCtxs(),
      info.metaAndAssetCtxs(),
    ]);
    const spotCtx: any = (spotCtxs[1] as any[]).find((c) => c?.coin === pair.spotCoin);
    const spotMark = Number(spotCtx?.markPx);
    const perpMark = Number((perpCtxs[1] as any[])[pair.perpAsset]?.markPx);

    const base = {
      coin,
      spotAsk: spotBook.ask,
      spotBid: spotBook.bid,
      spotMark,
      perpBid: perpBook.bid,
      perpMark,
    };
    const away = (px: number, ref: number) => Math.abs(px - ref) / ref;

    if (!spotMark || !perpMark)
      return { ...base, ok: false, reason: `no mark price for ${coin}` };
    if (away(spotBook.ask * 1.02, spotMark) > MAX_AWAY_FROM_MARK)
      return {
        ...base,
        ok: false,
        reason: `${coin} spot ask ${spotBook.ask} is too far from its mark ${spotMark}; the exchange would reject the order`,
      };
    if (away(perpBook.bid * 0.98, perpMark) > MAX_AWAY_FROM_MARK)
      return {
        ...base,
        ok: false,
        reason: `${coin} perp bid ${perpBook.bid} is too far from its mark ${perpMark}`,
      };
    return { ...base, ok: true, reason: null };
  } catch (e) {
    return { ok: false, coin, reason: e instanceof Error ? e.message : String(e) };
  }
}

async function sellSpot(pair: CarryPair, size: string, bid: number) {
  const res = await exchange.order({
    orders: [
      {
        a: pair.spotAsset,
        b: false,
        p: fmt(bid * 0.98),
        s: size,
        r: false,
        t: { limit: { tif: "Ioc" } },
      },
    ],
    grouping: "na",
  });
  return checkOrder("spot sell", res);
}

// Spot buy first, then a perp short sized to what actually filled.
// If the short fails, the spot is sold back so nothing stays unhedged.
export async function openCarry(sizeBase: string, coin = CARRY_COIN) {
  const health = await getCarryHealth(coin);
  if (!health.ok) throw new Error(`carry unavailable: ${health.reason}`);
  const pair = await getCarryPair(coin);

  const buyRes = await exchange.order({
    orders: [
      {
        a: pair.spotAsset,
        b: true,
        p: fmt(health.spotAsk! * 1.02),
        s: sizeBase,
        r: false,
        t: { limit: { tif: "Ioc" } },
      },
    ],
    grouping: "na",
  });
  const spotStatuses = checkOrder("spot buy", buyRes);
  const filled = filledSize(spotStatuses);
  if (filled <= 0) throw new Error("spot buy did not fill, nothing opened");

  const shortSize = floorTo(filled, pair.perpSzDecimals).toFixed(pair.perpSzDecimals);
  try {
    if (Number(shortSize) <= 0) throw new Error("filled size too small to short");
    const shortRes = await exchange.order({
      orders: [
        {
          a: pair.perpAsset,
          b: false,
          p: fmt(health.perpBid! * 0.98),
          s: shortSize,
          r: false,
          t: { limit: { tif: "Ioc" } },
        },
      ],
      grouping: "na",
      ...(BUILDER ? { builder: { b: BUILDER, f: BUILDER_FEE } } : {}),
    });
    const perpStatuses = checkOrder("perp short", shortRes);
    return { coin, spot: spotStatuses, perp: perpStatuses };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    const sellSize = floorTo(filled, pair.spotSzDecimals).toFixed(pair.spotSzDecimals);
    try {
      await sellSpot(pair, sellSize, health.spotBid!);
    } catch (e2) {
      throw new Error(
        `perp short failed (${reason}) and selling the spot back also failed (${e2 instanceof Error ? e2.message : String(e2)}): ${sellSize} ${pair.spotToken} is unhedged`,
      );
    }
    throw new Error(`perp short failed (${reason}); the spot was sold back`);
  }
}

export async function closeCarry(perpSize: string, coin = CARRY_COIN) {
  const pair = await getCarryPair(coin);
  const perp = await topOfBook(coin);
  const spot = await topOfBook(pair.spotCoin);

  const perpRes = await exchange.order({
    orders: [
      {
        a: pair.perpAsset,
        b: true,
        p: fmt(perp.ask * 1.02),
        s: perpSize,
        r: true,
        t: { limit: { tif: "Ioc" } },
      },
    ],
    grouping: "na",
  });
  const perpStatuses = checkOrder("perp close", perpRes);

  const state = await info.spotClearinghouseState({ user: OPERATOR });
  const total = Number(state.balances.find((b) => b.coin === pair.spotToken)?.total ?? 0);
  const sellSize = floorTo(total, pair.spotSzDecimals).toFixed(pair.spotSzDecimals);

  let spotStatuses: unknown[] = [];
  if (Number(sellSize) > 0) spotStatuses = await sellSpot(pair, sellSize, spot.bid);
  return { perp: perpStatuses, spot: spotStatuses, sold: sellSize, token: pair.spotToken };
}

// ---------------- HyperCore USDC lending ----------------

export async function lendSupply(amountUsdc: string) {
  return exchange.borrowLend({
    operation: "supply",
    token: USDC_TOKEN,
    amount: amountUsdc,
  });
}

export async function lendWithdraw(amountUsdc: string) {
  const state = await getLendingState();
  const usdc = state.tokenToState.find(([token]) => token === USDC_TOKEN)?.[1];
  const supplied = Number(usdc?.supply?.value ?? 0);
  const remaining = supplied - Number(amountUsdc);
  if (remaining < MIN_LEND_REMAINDER) {
    throw new Error(
      `Refused: withdrawing ${amountUsdc} of ${supplied} would leave ${remaining.toFixed(4)} USDC; keep at least ${MIN_LEND_REMAINDER}`,
    );
  }
  return exchange.borrowLend({
    operation: "withdraw",
    token: USDC_TOKEN,
    amount: amountUsdc,
  });
}

// ---------------- HLP vault (4-day lockup after each deposit) ----------------

export async function hlpDeposit(amountUsdc: number) {
  const raw = Math.round(amountUsdc * 1e6); // verified: usd is 6-decimal raw units
  return exchange.vaultTransfer({
    vaultAddress: HLP_VAULT,
    isDeposit: true,
    usd: raw,
  });
}