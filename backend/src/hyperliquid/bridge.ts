import "dotenv/config";
import { ExchangeClient, HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import { privateKeyToAccount } from "viem/accounts";

// HyperCore <-> HyperEVM transfers for the operator wallet (B). Moving USDC out of HyperCore
// is a signed action from B's own key, so this needs the real key (an agent wallet cannot).
const pk = process.env.PRIVATE_KEY as `0x${string}` | undefined;
if (!pk) throw new Error("PRIVATE_KEY missing in backend/.env");

const wallet = privateKeyToAccount(pk);
const transport = new HttpTransport({
  isTestnet: process.env.HL_TESTNET === "true",
});
const info = new InfoClient({ transport });
const exchange = new ExchangeClient({ transport, wallet });

let usdcCache: { index: number; token: string } | null = null;

// USDC's spot token index and its "NAME:tokenId" string, read from HyperCore.
async function usdcToken() {
  if (usdcCache) return usdcCache;
  const meta = await info.spotMeta();
  const t = meta.tokens.find((x) => x.name === "USDC");
  if (!t) throw new Error("USDC not found in spotMeta");
  usdcCache = { index: t.index, token: `${t.name}:${t.tokenId}` };
  return usdcCache;
}

// System address of a token: byte 0x20, then zeros, with the token index in the last bytes.
export function systemAddress(index: number): `0x${string}` {
  return `0x20${index.toString(16).padStart(38, "0")}` as `0x${string}`;
}

// Spot USDC on HyperCore that is free to move (total minus what is on hold).
export async function getCoreUsdc(): Promise<number> {
  const state = await info.spotClearinghouseState({ user: wallet.address });
  const usdc = state.balances.find((b) => b.coin === "USDC");
  return usdc ? Number(usdc.total) - Number(usdc.hold) : 0;
}

// HyperCore -> HyperEVM. The USDC is credited to B's own EVM address.
export async function sendUsdcCoreToEvm(amountUsdc: string) {
  const { index, token } = await usdcToken();
  return exchange.sendAsset({
    destination: systemAddress(index),
    sourceDex: "spot",
    destinationDex: "spot",
    token: token as any,
    amount: amountUsdc,
  });
}