"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Positions } from "@/lib/api";
import { money } from "@/lib/allocation";
import { useActions } from "@/lib/useActions";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-dim">{label}</p>
      <p className="mt-1 tabular-nums">{value}</p>
    </div>
  );
}

export function HubCard({
  principalUsd,
  owedUsd,
  pendingUsd,
  goalDateSec,
  positions,
}: {
  principalUsd: number;
  owedUsd: number; // credited and ready to claim
  pendingUsd: number; // still building up
  goalDateSec: number;
  positions?: Positions;
}) {
  const queryClient = useQueryClient();
  const { claimUsdcYield, error, reset } = useActions();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const early = goalDateSec * 1000 > Date.now();
  const lockedUntil = positions?.positions.hlpLockedUntil;

  const onClaim = async () => {
    setBusy(true);
    reset();
    setNote("Confirm the claim in your wallet...");
    const ok = await claimUsdcYield();
    setNote(ok ? "Your yield is in your wallet." : null);
    setBusy(false);
    queryClient.invalidateQueries({ queryKey: ["steady-state"] });
  };

  return (
    <section className="rounded-2xl border border-line bg-field p-6">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="font-display text-xl font-semibold">
          USDC on Hyperliquid
        </h2>
        <span className="ml-auto tabular-nums">{money(principalUsd)}</span>
      </div>

      {positions && (
        <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
          <Stat
            label="Withdrawable right now"
            value={money(positions.hub.withdrawableNowUsd)}
          />
          <Stat
            label="Working in strategies"
            value={money(positions.hub.deployedUsd)}
          />
        </div>
      )}

      <p className="mt-4 text-sm text-muted">
        {money(owedUsd)} of yield is credited and ready to claim,{" "}
        {money(pendingUsd)} is still building up.
        {lockedUntil &&
          ` Part of your money sits in the HLP vault, locked until ${new Date(lockedUntil).toLocaleString()}.`}
        {early && " Leaving before your goal date charges an early-exit fee."}
      </p>
      <p className="mt-2 text-xs text-dim">
        To withdraw, ask Steady in the chat.
      </p>

      <div className="mt-4 flex items-center gap-3">
        {owedUsd > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={onClaim}
            className="rounded-full border border-mint/40 px-4 py-1.5 text-sm text-mint hover:bg-mint/10 disabled:opacity-50"
          >
            {busy ? "Claiming..." : `Claim ${money(owedUsd)}`}
          </button>
        )}
        {(error ?? note) && (
          <span className="text-sm text-muted">{error ?? note}</span>
        )}
      </div>
    </section>
  );
}