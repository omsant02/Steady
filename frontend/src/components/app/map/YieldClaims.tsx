"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { RhStatus } from "@/lib/api";
import { money } from "@/lib/allocation";
import { STOCK_TOKENS, type StockSymbol } from "@/lib/contracts";
import { useActions } from "@/lib/useActions";

const BTN =
  "inline-flex min-h-11 items-center rounded-[10px] border border-accent px-4 text-sm font-medium text-accent hover:bg-wash disabled:opacity-50";

type Props = {
  owedUsd: number; // USDC yield credited and ready to claim
  rh?: RhStatus;
};

export function YieldClaims({ owedUsd, rh }: Props) {
  const queryClient = useQueryClient();
  const { claimUsdcYield, claimStockYield, error, reset } = useActions();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const claimable = (rh?.tokens ?? []).filter(
    (t) => t.yieldClaimable > 0 && t.symbol in STOCK_TOKENS,
  );
  if (owedUsd <= 0 && claimable.length === 0) return null;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["steady-state"] });
    queryClient.invalidateQueries({ queryKey: ["rh-status"] });
  };

  const claimUsdc = async () => {
    setBusyKey("usdc");
    reset();
    setNote("Confirm the claim in your wallet...");
    const ok = await claimUsdcYield();
    setNote(ok ? "Your yield is in your wallet." : null);
    setBusyKey(null);
    refresh();
  };

  const claimStock = async (symbol: StockSymbol) => {
    setBusyKey(symbol);
    await claimStockYield(symbol);
    setBusyKey(null);
    refresh();
  };

  return (
    <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-rule pt-5">
      <span className="font-steady-mono text-xs tracking-[0.06em] text-ink-muted">YIELD READY</span>
      {owedUsd > 0 && (
        <button type="button" disabled={busyKey !== null} onClick={claimUsdc} className={BTN}>
          {busyKey === "usdc" ? "Claiming..." : `Claim ${money(owedUsd)} USDC`}
        </button>
      )}
      {claimable.map((t) => (
        <button
          key={t.symbol}
          type="button"
          disabled={busyKey !== null}
          onClick={() => claimStock(t.symbol as StockSymbol)}
          className={BTN}
        >
          {busyKey === t.symbol
            ? "Claiming..."
            : `Claim ${t.yieldClaimable.toFixed(4)} ${t.symbol} (${money(t.yieldClaimableUsd)})`}
        </button>
      ))}
      {(error ?? note) && <span className="text-sm text-ink-muted">{error ?? note}</span>}
    </div>
  );
}