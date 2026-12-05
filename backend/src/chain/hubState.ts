import { parseAbi, type Address } from "viem";
import { HUB, hubAbi, hubPublic } from "./vault.js";

const erc20Abi = parseAbi(["function balanceOf(address) view returns (uint256)"]);

const readHub = async (name: string) =>
  (await hubPublic.readContract({
    address: HUB,
    abi: hubAbi,
    functionName: name,
  })) as bigint;

// What the hub can pay out right now. Mirrors the contract's _withdrawable():
// min(free balance after the yield reserve, principal that is not on HyperCore).
export async function getHubLiquidity() {
  const [principal, deployed, reserve] = await Promise.all([
    readHub("totalHubPrincipal"),
    readHub("deployedToCore"),
    readHub("yieldReserve"),
  ]);
  const asset = (await hubPublic.readContract({
    address: HUB,
    abi: hubAbi,
    functionName: "asset",
  })) as Address;
  const balance = (await hubPublic.readContract({
    address: asset,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [HUB],
  })) as bigint;

  const free = balance > reserve ? balance - reserve : 0n;
  const notDeployed = principal > deployed ? principal - deployed : 0n;
  const withdrawable = free < notDeployed ? free : notDeployed;
  return { principal, deployed, reserve, balance, withdrawable };
}