"use client";

import { useAccount } from "wagmi";
import { fromUsdc } from "@/lib/api";
import { hookTotals } from "@/lib/hookTotals";
import { buildMapModel } from "@/lib/mapModel";
import { usePositions } from "@/lib/usePositions";
import { useRobinhood } from "@/lib/useRobinhood";
import { useSteadyState } from "@/lib/useSteadyState";
import { ConnectButton } from "@/components/app/ConnectButton";
import { DecisionsCard } from "@/components/app/DecisionsCard";
import { EmptyState } from "@/components/app/EmptyState";
import { PlanStrip } from "@/components/app/PlanStrip";
import { LiveMap } from "@/components/app/map/LiveMap";

export function Dashboard() {
  const { isConnected, status } = useAccount();
  const { data, error, isLoading } = useSteadyState();
  const { data: positions } = usePositions();
  const { data: rh, isLoading: rhLoading } = useRobinhood();

  if (status === "connecting" || status === "reconnecting") {
    return <p className="text-ink-muted">Checking your wallet...</p>;
  }

  if (!isConnected) {
    return (
      <EmptyState
        title="Connect your wallet"
        body="Steady needs your wallet to show your plan, your money and what it has done for you."
      >
        <ConnectButton />
      </EmptyState>
    );
  }

  if (isLoading || rhLoading) {
    return <p className="text-ink-muted">Loading your portfolio...</p>;
  }

  if (error || !data) {
    return (
      <p className="text-[#b42318]">Can’t reach Steady’s backend. Is the API running?</p>
    );
  }

  const principalUsd = fromUsdc(data.hub.hubPrincipal);
  const owedUsd = fromUsdc(data.hub.yieldOwed);

  // The hub positions are hub-wide, not per wallet. Show them only for a wallet
  // that actually has money in the hub.
  const hubPositions = principalUsd > 0.005 ? positions : undefined;
  const model = buildMapModel(principalUsd, hubPositions, rh, hookTotals(data.decisions));

  if (model.totalUsd === 0 && owedUsd === 0) {
    return (
      <EmptyState
        title="Let’s get you started"
        body="Tell Steady in the chat what you want: Savings, or a Goal with a target date. It will suggest a plan and send the deposit to your wallet."
      />
    );
  }

  return (
    <div className="grid content-start gap-6">
      <PlanStrip profile={data.profile} hub={data.hub} totalUsd={model.totalUsd} />
      <LiveMap
        model={model}
        decisions={data.decisions}
        owedUsd={owedUsd}
        withdrawableUsd={hubPositions?.hub.withdrawableNowUsd}
        rh={rh}
      />
      <DecisionsCard decisions={data.decisions} />
    </div>
  );
}