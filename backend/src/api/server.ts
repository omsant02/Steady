import "dotenv/config";
import http from "node:http";
import { runAgentCycle } from "../agent/agent.js";
import { runChat, STOCK_SYMBOLS } from "../agent/chat.js";
import {
  getBook,
  getProfile,
  isAddress,
  readDecisions,
  saveProfile,
  withUser,
} from "../agent/state.js";
import { syncBookFromReal } from "../agent/bookSync.js";
import { getHubPosition } from "../chain/vault.js";
import { getHubLiquidity } from "../chain/hubState.js";
import { prepareExit } from "../chain/exit.js";
import { runDueSips } from "../chain/sip.js";
import { getYieldStatus, settleYield } from "../chain/yield.js";
import { getRealPositions } from "../hyperliquid/positions.js";
import { getPerformance } from "../hyperliquid/performance.js";
import { getStockYield } from "../agent/morpho.js";
import { getRhStatus } from "../chain/rhStatus.js";
import { setShockPct } from "../chain/priceShock.js";
import { creditSurplusYield, rotateBySymbol } from "../chain/rotation.js";
import { demoRotate } from "./demoRotate.js";

const PORT = Number(process.env.PORT ?? process.env.API_PORT ?? 8787);
const KEEPER_MIN = Number(process.env.KEEPER_INTERVAL_MIN ?? 60);
const DEMO_USER = (process.env.WALLET_A ?? "").toLowerCase();
// Addresses the keeper reviews on every tick (comma separated). Defaults to the demo user.
const KEEPER_USERS = (process.env.KEEPER_USERS ?? DEMO_USER)
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);
const TIERS = ["conservative", "balanced", "aggressive"];
const MODES = ["savings", "goals"];
// Demo price control for the stock buy-back. Set UNWIND_SHOCK_PCT to change it.
const UNWIND_SHOCK_PCT = Number(process.env.UNWIND_SHOCK_PCT ?? -3);
// After money is recalled for a withdrawal, the keeper leaves that user alone for a while
// so it cannot deploy the money again before the user signs.
const EXIT_HOLD_MS = 10 * 60_000;

type LastRun = { time: string; summary?: string; error?: string };
const running = new Set<string>();
const lastRun = new Map<string, LastRun>();
const exitHold = new Map<string, number>();
const exitHeld = (user: string) => (exitHold.get(user) ?? 0) > Date.now();
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function cycle(user: string) {
  if (running.has(user)) return { skipped: true };
  if (exitHeld(user)) return { skipped: true, reason: "withdrawal in progress" };
  running.add(user);
  try {
    const summary = await withUser(user, async () => {
      try {
        await syncBookFromReal(user as `0x${string}`);
      } catch (e) {
        console.log("book sync failed:", errMsg(e));
      }
      return runAgentCycle();
    });
    lastRun.set(user, { time: new Date().toISOString(), summary });
    return { summary };
  } catch (e) {
    const error = errMsg(e);
    lastRun.set(user, { time: new Date().toISOString(), error });
    return { error };
  } finally {
    running.delete(user);
  }
}

// One keeper tick for a user: run a due SIP, review the portfolio, pay out measured yield.
async function keeperTick(user: string) {
  const out: Record<string, unknown> = {};
  try {
    out.sip = await runDueSips([user as `0x${string}`]);
  } catch (e) {
    out.sip = { error: errMsg(e) };
  }
  out.cycle = await cycle(user);
  try {
    out.settlement = await settleYield(user as `0x${string}`);
  } catch (e) {
    out.settlement = { error: errMsg(e) };
  }
  return out;
}

// bigint-safe JSON
const toJson = (data: unknown) =>
  JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v));

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type",
  });
  res.end(toJson(body));
}

function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

async function getState(user: string) {
  const [book, profile, decisions] = await withUser(
    user,
    async () =>
      [await getBook(), await getProfile(), await readDecisions(20)] as const,
  );
  let hub: unknown = null;
  try {
    hub = await getHubPosition(user as `0x${string}`);
  } catch (e) {
    hub = { error: errMsg(e) };
  }
  return {
    user,
    book,
    profile,
    hub,
    decisions,
    running: running.has(user),
    exitHoldUntil: exitHeld(user) ? new Date(exitHold.get(user)!).toISOString() : null,
    lastRun: lastRun.get(user) ?? null,
    keeperIntervalMin: KEEPER_MIN,
  };
}

// What is really invested, and how much of the hub can be withdrawn right now.
async function getPositions() {
  const [real, liq] = await Promise.all([getRealPositions(), getHubLiquidity()]);
  return {
    positions: {
      lendingUsd: real.lendingUsd,
      hlpUsd: real.hlpUsd,
      hlpLockedUntil:
        real.hlpLockedUntilMs > Date.now()
          ? new Date(real.hlpLockedUntilMs).toISOString()
          : null,
      carryUsd: real.carryUsd,
      investedUsd: real.investedUsd,
    },
    hub: {
      principalUsd: Number(liq.principal) / 1e6,
      deployedUsd: Number(liq.deployed) / 1e6,
      withdrawableNowUsd: Number(liq.withdrawable) / 1e6,
    },
  };
}

let perfCache: { at: number; data: unknown } | null = null;
async function performance() {
  if (perfCache && Date.now() - perfCache.at < 30_000) return perfCache.data;
  const data = {
    ...(await getPerformance()),
    stockYield: await getStockYield(),
  };
  perfCache = { at: Date.now(), data };
  return data;
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});

    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const user = (url.searchParams.get("user") ?? DEMO_USER).toLowerCase();
    if (path.startsWith("/api/") && !isAddress(user)) {
      return send(res, 400, { error: "invalid or missing user address" });
    }

    if (req.method === "GET" && path === "/api/state")
      return send(res, 200, await getState(user));

    if (req.method === "GET" && path === "/api/positions")
      return send(res, 200, await getPositions());

    if (req.method === "GET" && path === "/api/yield")
      return send(res, 200, await getYieldStatus());

    if (req.method === "GET" && path === "/api/performance") {
      return send(res, 200, await performance());
    }

    if (req.method === "GET" && path === "/api/robinhood") {
      return send(
        res,
        200,
        await withUser(user, () => getRhStatus(user as `0x${string}`)),
      );
    }

    if (req.method === "GET" && path === "/api/decisions") {
      return send(res, 200, await withUser(user, () => readDecisions(50)));
    }

    if (req.method === "GET" && path === "/api/profile") {
      return send(res, 200, await withUser(user, () => getProfile()));
    }

    if (req.method === "POST" && path === "/api/profile") {
      const body = await readBody(req);
      const patch: Record<string, unknown> = {};
      if (MODES.includes(body.mode)) patch.mode = body.mode;
      if (typeof body.goalName === "string")
        patch.goalName = body.goalName.trim().slice(0, 60);
      if (typeof body.targetUsd === "number" && body.targetUsd > 0)
        patch.targetUsd = body.targetUsd;
      if (
        "goalDate" in body &&
        (body.goalDate === null || typeof body.goalDate === "string")
      ) {
        patch.goalDate = body.goalDate;
      }
      if (TIERS.includes(body.tier)) patch.tier = body.tier;
      const profile = await withUser(user, () => saveProfile(patch as any));
      return send(res, 200, profile);
    }

    if (req.method === "POST" && path === "/api/chat") {
      const body = await readBody(req);
      const messages = (Array.isArray(body.messages) ? body.messages : [])
        .filter(
          (m: any) =>
            (m?.role === "user" || m?.role === "assistant") &&
            typeof m?.text === "string",
        )
        .slice(-20)
        .map((m: any) => ({ role: m.role, text: m.text.slice(0, 2000) }));
      if (
        messages.length === 0 ||
        messages[messages.length - 1].role !== "user"
      ) {
        return send(res, 400, {
          error: "messages must end with a user message",
        });
      }
      // A follow-up is pinned to one key. If that key hangs, the whole chat is
      // retried once; the failed key is already on cooldown, so the retry
      // starts on a different key.
      const chat = async () => {
        try {
          return await runChat(messages);
        } catch {
          return await runChat(messages);
        }
      };
      return send(res, 200, await withUser(user, chat));
    }

    // Frees money for a withdrawal. The user then signs the withdrawal in their wallet.
    if (req.method === "POST" && path === "/api/prepare-exit") {
      const body = await readBody(req);
      const amountUsd =
        typeof body.amountUsd === "number" && body.amountUsd > 0
          ? body.amountUsd
          : undefined;
      if (running.has(user))
        return send(res, 409, {
          error: "Steady is busy with a review, try again in a moment",
        });
      running.add(user);
      try {
        const result = await withUser(user, async () => {
          const plan = await prepareExit(user as `0x${string}`, amountUsd);
          try {
            await syncBookFromReal(user as `0x${string}`);
          } catch {
            // the next cycle syncs again
          }
          return plan;
        });
        exitHold.set(user, Date.now() + EXIT_HOLD_MS);
        return send(res, 200, result);
      } finally {
        running.delete(user);
      }
    }

    if (req.method === "POST" && path === "/api/unwind") {
      const body = await readBody(req);
      const symbol = String(body.symbol ?? "").toUpperCase();
      if (!STOCK_SYMBOLS.includes(symbol))
        return send(res, 400, { error: "unknown stock token" });
      if (running.has(user))
        return send(res, 409, {
          error: "Steady is busy with a review, try again in a moment",
        });
      running.add(user);
      try {
        await setShockPct(UNWIND_SHOCK_PCT);
        const actions = await withUser(user, async () => {
          const unwound = await rotateBySymbol(user as `0x${string}`, {
            [symbol]: 0,
          });
          const credited = await creditSurplusYield(user as `0x${string}`);
          return [...unwound, ...credited];
        });
        return send(res, 200, { ok: true, actions });
      } finally {
        running.delete(user);
      }
    }

        // Testnet demo trigger: a real rotation through the Uniswap v4 swap path, logged as a decision.
    if (req.method === "POST" && path === "/api/demo-rotate") {
      const body = await readBody(req);
      const symbol = String(body.symbol ?? "TSLA").toUpperCase();
      const pct = typeof body.pct === "number" ? body.pct : 50;
      if (!STOCK_SYMBOLS.includes(symbol))
        return send(res, 400, { error: "unknown stock token" });
      if (pct < 0 || pct > 100)
        return send(res, 400, { error: "pct must be between 0 and 100" });
      if (running.has(user))
        return send(res, 409, {
          error: "Steady is busy with a review, try again in a moment",
        });
      running.add(user);
      try {
        return send(res, 200, await demoRotate(user, symbol, pct));
      } finally {
        running.delete(user);
      }
    }

    if (req.method === "POST" && path === "/api/run")
      return send(res, 200, await cycle(user));

    if (req.method === "POST" && path === "/api/tick")
      return send(res, 200, await keeperTick(user));

    send(res, 404, { error: "not found" });
  } catch (e) {
    send(res, 500, { error: errMsg(e) });
  }
});

server.listen(PORT, () => console.log(`API on http://localhost:${PORT}`));

// Keeper: SIP, review and yield payout for each keeper user, one after the other.
// Set KEEPER_INTERVAL_MIN=0 to disable.
if (KEEPER_MIN > 0) {
  setInterval(async () => {
    for (const user of KEEPER_USERS) {
      if (!isAddress(user)) continue;
      console.log(`Keeper: tick for ${user}`);
      await keeperTick(user);
    }
  }, KEEPER_MIN * 60_000);
}