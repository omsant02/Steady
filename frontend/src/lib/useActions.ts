"use client";

import { parseUnits, type Address } from "viem";
import { hyperEvmTestnet, robinhoodTestnet } from "@/lib/chains";
import type { Tier } from "@/lib/api";
import {
  HUB_VAULT,
  RH_VAULT,
  SIP_INTERVAL_SEC,
  STOCK_DECIMALS,
  STOCK_TOKENS,
  TIER_INDEX,
  USDC,
  USDC_DECIMALS,
  erc20Abi,
  hubAbi,
  stockVaultAbi,
  type StockSymbol,
} from "@/lib/contracts";
import type { DepositPlan } from "@/lib/planSetup";
import { useTx, type TxChainId } from "@/lib/useTx";

const HUB = hyperEvmTestnet.id;
const RH = robinhoodTestnet.id;

const usdc = (n: number) => parseUnits(n.toFixed(USDC_DECIMALS), USDC_DECIMALS);
const stock = (n: number) => parseUnits(n.toFixed(6), STOCK_DECIMALS);
const floor6 = (n: number) => Math.floor(n * 1e6) / 1e6;

export function useActions() {
  const { address, step, error, ensureChain, send, read, guard, reset } =
    useTx();

  async function approveIfNeeded(
    chain: TxChainId,
    token: Address,
    spender: Address,
    amount: bigint,
  ) {
    const allowance = await read<bigint>(chain, {
      address: token,
      abi: erc20Abi,
      functionName: "allowance",
      args: [address, spender],
    });
    if (allowance >= amount) return;
    await send(
      chain,
      {
        address: token,
        abi: erc20Abi,
        functionName: "approve",
        args: [spender, amount],
      },
      "approving",
    );
  }

  const hubCall = (functionName: string, args?: readonly unknown[]) => ({
    address: HUB_VAULT,
    abi: hubAbi,
    functionName,
    args,
  });

  const stockVaultCall = (functionName: string, args: readonly unknown[]) => ({
    address: RH_VAULT,
    abi: stockVaultAbi,
    functionName,
    args,
  });

  /** USDC into the hub. Also approves enough for the monthly auto-invest, if there is one. */
  function deposit(amountUsd: number, plan: DepositPlan): Promise<boolean> {
    return guard(async () => {
      await ensureChain(HUB);
      const sipTotal =
        plan.mode === "goals" ? (plan.monthlyUsd ?? 0) * (plan.months ?? 1) : 0;
      await approveIfNeeded(HUB, USDC, HUB_VAULT, usdc(amountUsd + sipTotal));
      await send(
        HUB,
        hubCall("deposit", [usdc(amountUsd), TIER_INDEX[plan.tier]]),
        "depositing",
      );
    });
  }

  /** Goals: goal date and monthly auto-invest. Savings: no monthly plan. */
  function setPlan(plan: DepositPlan): Promise<boolean> {
    return guard(async () => {
      await ensureChain(HUB);
      if (plan.mode === "savings") {
        await send(HUB, hubCall("cancelSip"), "planning");
        return;
      }
      if (plan.goalDateSec) {
        await send(
          HUB,
          hubCall("setGoal", [BigInt(plan.goalDateSec)]),
          "planning",
        );
      }
      const monthly = plan.monthlyUsd ?? 0;
      if (monthly > 0) {
        await approveIfNeeded(
          HUB,
          USDC,
          HUB_VAULT,
          usdc(monthly * (plan.months ?? 1)),
        );
        await send(
          HUB,
          hubCall("setSip", [
            usdc(monthly),
            SIP_INTERVAL_SEC,
            TIER_INDEX[plan.tier],
          ]),
          "planning",
        );
      }
    });
  }

  /** Move every live deposit and the monthly auto-invest to a new risk level. */
  function setTier(tier: Tier): Promise<boolean> {
    return guard(async () => {
      await ensureChain(HUB);
      await send(HUB, hubCall("updateRiskTier", [TIER_INDEX[tier]]), "planning");
    });
  }

  function cancelSip(): Promise<boolean> {
    return guard(async () => {
      await ensureChain(HUB);
      await send(HUB, hubCall("cancelSip"), "planning");
    });
  }

  /** Take USDC out of the hub. Call /api/prepare-exit first so the money is back in the hub. */
  function withdrawUsdc(amountUsd: number): Promise<boolean> {
    return guard(async () => {
      await ensureChain(HUB);
      await send(
        HUB,
        hubCall("withdraw", [usdc(floor6(amountUsd))]),
        "depositing",
      );
    });
  }

  /** Pay out the yield that has been credited to the user. */
  function claimUsdcYield(): Promise<boolean> {
    return guard(async () => {
      await ensureChain(HUB);
      await send(HUB, hubCall("claimYield"), "depositing");
    });
  }

  /** Stock tokens into the Robinhood Chain vault. */
  function depositStock(
    symbol: StockSymbol,
    units: number,
    tier: Tier,
  ): Promise<boolean> {
    return guard(async () => {
      await ensureChain(RH);
      const token = STOCK_TOKENS[symbol];
      const amount = stock(units);
      await approveIfNeeded(RH, token, RH_VAULT, amount);
      await send(
        RH,
        stockVaultCall("deposit", [token, amount, TIER_INDEX[tier]]),
        "depositing",
      );
    });
  }

  function withdrawStock(symbol: StockSymbol, units: number): Promise<boolean> {
    return guard(async () => {
      await ensureChain(RH);
      await send(
        RH,
        stockVaultCall("withdraw", [STOCK_TOKENS[symbol], stock(floor6(units))]),
        "depositing",
      );
    });
  }

  function claimStockYield(symbol: StockSymbol): Promise<boolean> {
    return guard(async () => {
      await ensureChain(RH);
      await send(
        RH,
        stockVaultCall("claimYield", [STOCK_TOKENS[symbol]]),
        "depositing",
      );
    });
  }

  return {
    step,
    error,
    reset,
    deposit,
    setPlan,
    setTier,
    cancelSip,
    withdrawUsdc,
    claimUsdcYield,
    depositStock,
    withdrawStock,
    claimStockYield,
  };
}