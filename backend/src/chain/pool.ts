import {
  encodeAbiParameters,
  encodePacked,
  keccak256,
  parseAbi,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { RH_POOL_MANAGER, RH_USDG, getRhPoolKey, rhPublic } from "./vault.js";

// Reads a Uniswap v4 pool straight from the PoolManager storage (extsload), the same way
// v4's StateLibrary does, and quotes exact-input swaps with price impact. The vault's pools
// have a single liquidity range, so the in-range math below is exact for demo-sized swaps.

const managerAbi = parseAbi(["function extsload(bytes32 slot) view returns (bytes32)"]);

const Q96 = 1n << 96n;
const MASK160 = (1n << 160n) - 1n;
const MASK128 = (1n << 128n) - 1n;
const POOLS_SLOT = toHex(6n, { size: 32 }); // PoolManager._pools mapping slot
const FEE_DENOM = 1_000_000n;
const USDG_DECIMALS = 6;

export type PoolState = {
  sqrtPriceX96: bigint;
  liquidity: bigint;
  fee: number;
  usdgIsCurrency0: boolean;
};

async function slotValue(slot: Hex): Promise<bigint> {
  const v = (await rhPublic.readContract({
    address: RH_POOL_MANAGER,
    abi: managerAbi,
    functionName: "extsload",
    args: [slot],
  })) as Hex;
  return BigInt(v);
}

export async function getPoolState(stock: Address): Promise<PoolState> {
  const k = await getRhPoolKey(stock);
  const poolId = keccak256(
    encodeAbiParameters(
      [
        { type: "address" },
        { type: "address" },
        { type: "uint24" },
        { type: "int24" },
        { type: "address" },
      ],
      [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks],
    ),
  );
  const stateSlot = keccak256(encodePacked(["bytes32", "bytes32"], [poolId, POOLS_SLOT]));
  const liquiditySlot = toHex(BigInt(stateSlot) + 3n, { size: 32 });

  const [slot0, liq] = await Promise.all([slotValue(stateSlot), slotValue(liquiditySlot)]);
  return {
    sqrtPriceX96: slot0 & MASK160,
    liquidity: liq & MASK128,
    fee: k.fee,
    usdgIsCurrency0: k.currency0.toLowerCase() === RH_USDG.toLowerCase(),
  };
}

// USD per whole stock token, from the pool price.
export function poolPriceUsd(s: PoolState, stockDecimals: number): number {
  const root = Number(s.sqrtPriceX96) / 2 ** 96;
  const p = root * root; // raw currency1 per raw currency0
  const scale = 10 ** (stockDecimals - USDG_DECIMALS);
  return s.usdgIsCurrency0 ? scale / p : p * scale;
}

// Output amount for an exact-input swap, fee and price impact included (rounded down).
// sellingStock = true: stock in, USDG out. false: USDG in, stock out.
export function quoteExactIn(s: PoolState, sellingStock: boolean, amountIn: bigint): bigint {
  const L = s.liquidity;
  const P = s.sqrtPriceX96;
  if (L === 0n || amountIn === 0n) return 0n;
  const net = (amountIn * (FEE_DENOM - BigInt(s.fee))) / FEE_DENOM;
  const token0In = sellingStock ? !s.usdgIsCurrency0 : s.usdgIsCurrency0;

  if (token0In) {
    const newP = (L * Q96 * P) / (L * Q96 + net * P);
    return (L * (P - newP)) / Q96;
  }
  const newP = P + (net * Q96) / L;
  return (L * Q96 * (newP - P)) / (P * newP);
}
