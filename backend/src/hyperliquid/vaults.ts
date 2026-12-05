import "dotenv/config";
import { ExchangeClient, HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import { privateKeyToAccount } from "viem/accounts";
import { getHlpEquity } from "./hl.js";

// HLP vault withdrawals and the perp-account balance, for the operator wallet (B).
const pk = process.env.PRIVATE_KEY as `0x${string}` | undefined;
if (!pk) throw new Error("PRIVATE_KEY missing in backend/.env");

const wallet = privateKeyToAccount(pk);
const transport = new HttpTransport({
  isTestnet: process.env.HL_TESTNET === "true",
});
const info = new InfoClient({ transport });
const exchange = new ExchangeClient({ transport, wallet });

const HLP_VAULT = "0xa15099a30bbf2e68942d6f4c43d70d04faeab0a0";

// USDC sitting in the perp account that is free to move.
export async function perpWithdrawable(): Promise<number> {
  const s = await info.clearinghouseState({ user: wallet.address });
  return Number(s.withdrawable);
}

// Withdraw from HLP back to HyperCore. Refuses while the vault lock is still running.
export async function hlpWithdraw(amountUsdc: number) {
  const eq = (await getHlpEquity()) as any;
  const equity = Number(eq.equity);
  const lockedUntil = Number(eq.lockedUntilTimestamp ?? 0);
  if (lockedUntil > Date.now()) {
    throw new Error(`HLP locked until ${new Date(lockedUntil).toISOString()}`);
  }
  if (!(amountUsdc > 0) || amountUsdc > equity) {
    throw new Error(`Cannot withdraw ${amountUsdc}; HLP equity is ${equity}`);
  }
  const raw = Math.floor(amountUsdc * 1e6); // usd is 6-decimal raw units
  return exchange.vaultTransfer({
    vaultAddress: HLP_VAULT,
    isDeposit: false,
    usd: raw,
  });
}