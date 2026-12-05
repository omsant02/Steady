import "dotenv/config";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatUnits,
  http,
  parseAbi,
  parseUnits,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

// Wallet A deposits USDC into the SteadyHub (plain savings: no goal date, so no exit fee).
// Usage: npx tsx src/scripts/hubDeposit.ts <amountUsdc> [tier 0|1|2]
const key = process.env.AKEY as `0x${string}` | undefined;
if (!key) throw new Error("AKEY missing");
const account = privateKeyToAccount(key);
if (account.address.toLowerCase() !== (process.env.WALLET_A ?? "").toLowerCase())
  throw new Error(`Key belongs to ${account.address}, not WALLET_A. Aborting.`);

const [amountStr, tierStr] = process.argv.slice(2);
if (!amountStr) throw new Error("usage: hubDeposit.ts <amountUsdc> [tier]");
const amount = parseUnits(amountStr, 6);
const tier = Number(tierStr ?? "0");

const hub = process.env.VAULT as `0x${string}`;
const chain = defineChain({
  id: 998,
  name: "HyperEVM testnet",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: [process.env.RPC_URL!] } },
});

const hubAbi = parseAbi([
  "function asset() view returns (address)",
  "function deposit(uint256 amount, uint8 tier)",
]);
const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

async function main() {
  const pub = createPublicClient({ chain, transport: http() });
  const wallet = createWalletClient({ account, chain, transport: http() });

  const usdc = (await pub.readContract({ address: hub, abi: hubAbi, functionName: "asset" })) as `0x${string}`;
  const bal = (await pub.readContract({
    address: usdc,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [account.address],
  })) as bigint;
  if (bal < amount) throw new Error(`Wallet A has ${formatUnits(bal, 6)} USDC, need ${amountStr}`);

  const allowance = (await pub.readContract({
    address: usdc,
    abi: erc20Abi,
    functionName: "allowance",
    args: [account.address, hub],
  })) as bigint;

  if (allowance < amount) {
    const approveHash = await wallet.writeContract({
      address: usdc,
      abi: erc20Abi,
      functionName: "approve",
      args: [hub, amount],
    });
    await pub.waitForTransactionReceipt({ hash: approveHash });
    console.log("approved:", approveHash);
  }

  const { request } = await pub.simulateContract({
    account,
    address: hub,
    abi: hubAbi,
    functionName: "deposit",
    args: [amount, tier],
  });
  const hash = await wallet.writeContract(request);
  console.log("deposit tx:", hash);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  console.log("status:", receipt.status);
}

main().catch((e) => {
  console.error("Failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});