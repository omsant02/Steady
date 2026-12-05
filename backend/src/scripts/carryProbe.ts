import "dotenv/config";
import { HttpTransport, InfoClient } from "@nktkas/hyperliquid";

const info = new InfoClient({
  transport: new HttpTransport({ isTestnet: process.env.HL_TESTNET === "true" }),
});
const B = process.env.WALLET_B as `0x${string}`;

async function show(label: string, fn: () => Promise<unknown>) {
  console.log(`\n--- ${label}`);
  try {
    console.log(JSON.stringify(await fn(), null, 2));
  } catch (e) {
    console.log("error:", e instanceof Error ? e.message : String(e));
  }
}

async function top(coin: string) {
  const b = await info.l2Book({ coin });
  return { coin, bids: b?.levels?.[0]?.slice(0, 3), asks: b?.levels?.[1]?.slice(0, 3) };
}

// Testnet order books for the two carry legs (what openCarry prices from).
await show("spot book @1137 (UETH/USDC)", () => top("@1137"));
await show("perp book ETH", () => top("ETH"));

// Reference prices the exchange checks order prices against.
await show("perp ETH mark / oracle / mid", async () => {
  const [meta, ctxs] = await info.metaAndAssetCtxs();
  const i = meta.universe.findIndex((u) => u.name === "ETH");
  const c: any = ctxs[i];
  return { markPx: c.markPx, oraclePx: c.oraclePx, midPx: c.midPx };
});
await show("spot @1137 mark / mid", async () => {
  const [, ctxs] = await info.spotMetaAndAssetCtxs();
  const c: any = (ctxs as any[]).find((x) => x?.coin === "@1137");
  return c ? { markPx: c.markPx, midPx: c.midPx } : "not found";
});

// What wallet B holds from the failed carry attempt.
await show("B spot balances", async () => {
  const s = await info.spotClearinghouseState({ user: B });
  return s.balances.filter((b) => Number(b.total) > 0);
});
await show("B ETH perp position", async () => {
  const p = await info.clearinghouseState({ user: B });
  return p.assetPositions.map((a) => a.position).filter((x) => x.coin === "ETH");
});