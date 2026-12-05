import "dotenv/config";
import { HttpTransport, InfoClient } from "@nktkas/hyperliquid";

const info = new InfoClient({
  transport: new HttpTransport({ isTestnet: process.env.HL_TESTNET === "true" }),
});

const [spotMeta, spotCtxs] = await info.spotMetaAndAssetCtxs();
const [perpMeta, perpCtxs] = await info.metaAndAssetCtxs();
const perpIndex = new Map(perpMeta.universe.map((u, i) => [u.name, i]));

console.log("Spot pairs (USDC quote) that have a matching perp. A usable carry pair has a small spread and ask close to mark.\n");

for (const pair of spotMeta.universe) {
  if (pair.tokens[1] !== 0) continue; // USDC quote only
  const base = spotMeta.tokens[pair.tokens[0]]?.name ?? "?";
  const perpName = perpIndex.has(base)
    ? base
    : base.startsWith("U") && perpIndex.has(base.slice(1))
      ? base.slice(1)
      : null;
  if (!perpName) continue;

  try {
    const ctx: any = (spotCtxs as any[]).find((c) => c?.coin === pair.name);
    const book = await info.l2Book({ coin: pair.name });
    const bid = Number(book?.levels?.[0]?.[0]?.px);
    const ask = Number(book?.levels?.[1]?.[0]?.px);
    if (!bid || !ask) {
      console.log(`${pair.name} ${base}: empty book`);
      continue;
    }
    const mark = Number(ctx?.markPx);
    const perpMark = Number((perpCtxs as any[])[perpIndex.get(perpName)!].markPx);
    const spreadPct = ((ask - bid) / bid) * 100;
    const askVsMarkPct = ((ask - mark) / mark) * 100;
    console.log(
      `${pair.name} ${base} -> perp ${perpName} | bid ${bid} ask ${ask} | spot mark ${mark} | perp mark ${perpMark} | spread ${spreadPct.toFixed(2)}% | ask vs mark ${askVsMarkPct.toFixed(2)}%`,
    );
  } catch (e) {
    console.log(`${pair.name} ${base}: ${e instanceof Error ? e.message : String(e)}`);
  }
}