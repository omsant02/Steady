import { formatUnits, parseAbi } from "viem";
import type { Address } from "viem";
import {
  HUB,
  account,
  acknowledgeCoreReturn,
  deployToCore,
  hubAbi,
  hubPublic,
  hubWalletClient,
} from "./vault.js";
import { getCoreUsdc, sendUsdcCoreToEvm } from "../hyperliquid/bridge.js";
import { hubDeployPct } from "../config.js";

const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);

let usdcAddr: Address | null = null;
async function usdcAddress(): Promise<Address> {
  if (!usdcAddr) {
    usdcAddr = (await hubPublic.readContract({
      address: HUB,
      abi: hubAbi,
      functionName: "asset",
    })) as Address;
  }
  return usdcAddr;
}

const readHub = async (name: string) =>
  (await hubPublic.readContract({ address: HUB, abi: hubAbi, functionName: name })) as bigint;

async function usdcBalance(who: Address): Promise<bigint> {
  return (await hubPublic.readContract({
    address: await usdcAddress(),
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [who],
  })) as bigint;
}

// Operator's USDC on HyperEVM (the stop between HyperCore and the hub).
export const operatorEvmUsdc = () => usdcBalance(account.address);

// Hub money currently deployed to HyperCore, in USD.
export async function deployedOnCoreUsd(): Promise<number> {
  return Number(await readHub("deployedToCore")) / 1e6;
}

async function pollUntil(label: string, check: () => Promise<boolean>, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 3_000));
  }
  throw new Error(`timed out waiting for ${label}`);
}

// Hub -> HyperCore. The amount is capped by the hub's own accounting, by the free hub balance
// and by the deploy cap (HUB_DEPLOY_PCT of hub principal, so users can always exit). Then the
// operator waits until the USDC shows up on HyperCore.
export async function deployToCoreChecked(requested6: bigint) {
  const [principal, deployed, reserve, hubBal] = await Promise.all([
    readHub("totalHubPrincipal"),
    readHub("deployedToCore"),
    readHub("yieldReserve"),
    usdcBalance(HUB),
  ]);
  const pct = hubDeployPct();
  const cap = (principal * BigInt(Math.round(pct * 100))) / 10_000n;
  const room = cap > deployed ? cap - deployed : 0n;
  const undeployed = principal > deployed ? principal - deployed : 0n;
  const free = hubBal > reserve ? hubBal - reserve : 0n;

  let amount = requested6;
  if (amount > undeployed) amount = undeployed;
  if (amount > free) amount = free;
  if (amount > room) amount = room;
  if (amount === 0n) {
    return {
      deployed: "0",
      note: room === 0n ? `deploy cap reached (${pct}% of hub principal)` : "nothing to deploy",
    };
  }

  const coreBefore = await getCoreUsdc();
  const tx = await deployToCore(amount);
  const target = coreBefore + Number(formatUnits(amount, 6)) - 0.000001;
  await pollUntil("USDC to arrive on HyperCore", async () => (await getCoreUsdc()) >= target);
  return { deployed: formatUnits(amount, 6), hash: tx.hash };
}

// HyperCore -> hub, the three legs we did by hand:
// 1) Core -> operator's EVM address (signed HyperCore action)
// 2) operator -> hub (plain ERC-20 transfer)
// 3) tell the hub's books the money is back (acknowledgeCoreReturn)
//
// Checks run BEFORE anything leaves HyperCore: the hub can only take back what it deployed,
// and Core must actually hold the amount. Otherwise we throw and nothing moves.
export async function recallFromCore(requested6: bigint) {
  if (requested6 === 0n) return { recalled: "0", note: "nothing requested" };

  const deployed = await readHub("deployedToCore");
  if (deployed === 0n) throw new Error("hub has nothing deployed to Core, nothing to recall");
  const amount6 = requested6 > deployed ? deployed : requested6;
  const amountStr = formatUnits(amount6, 6);

  const core = await getCoreUsdc();
  if (core < Number(amountStr)) {
    throw new Error(`HyperCore holds ${core} USDC, need ${amountStr}`);
  }

  const evmBefore = await operatorEvmUsdc();

  await sendUsdcCoreToEvm(amountStr);
  await pollUntil("USDC to arrive on HyperEVM", async () => (await operatorEvmUsdc()) >= evmBefore + amount6);

  const hash = await hubWalletClient.writeContract({
    address: await usdcAddress(),
    abi: erc20Abi,
    functionName: "transfer",
    args: [HUB, amount6],
  });
  const receipt = await hubPublic.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`USDC transfer to hub reverted (${hash})`);

  const ack = await acknowledgeCoreReturn(amount6);
  return { recalled: amountStr, transferHash: hash, ackHash: ack.hash };
}