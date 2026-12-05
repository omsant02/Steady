import type { Address } from "viem";
import { HUB, hubAbi, hubPublic, hubWrite } from "./vault.js";

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Runs every SIP that is due. Anyone may call triggerSIP; it only pulls what the user set up,
// from the user's own approval, so a failed pull (no balance or allowance) is just logged.
export async function runDueSips(users: Address[]) {
  const out: { user: Address; status: string; hash?: string }[] = [];
  const now = BigInt(Math.floor(Date.now() / 1000));
  for (const user of users) {
    try {
      const raw: any = await hubPublic.readContract({
        address: HUB,
        abi: hubAbi,
        functionName: "sips",
        args: [user],
      });
      const active = Boolean(raw.active ?? raw[4]);
      const nextAt = BigInt(raw.nextAt ?? raw[1]);
      if (!active) {
        out.push({ user, status: "no active SIP" });
      } else if (now < nextAt) {
        out.push({ user, status: `next SIP at ${new Date(Number(nextAt) * 1000).toISOString()}` });
      } else {
        const r = await hubWrite("triggerSIP", [user]);
        out.push({ user, status: "triggered", hash: r.hash });
      }
    } catch (e) {
      out.push({ user, status: `failed: ${errMsg(e).slice(0, 160)}` });
    }
  }
  return out;
}