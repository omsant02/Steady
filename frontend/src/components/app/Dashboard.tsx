"use client";

import { useAccount } from "wagmi";
import { fromUsdc } from "@/lib/api";
import { buildPortfolio } from "@/lib/portfolio";
import { usePositions } from "@/lib/usePositions";
import { useRobinhood } from "@/lib/useRobinhood";
import { useSteadyState } from "@/lib/useSteadyState";
import { AllocationCard } from "@/components/app/AllocationCard";
import { ConnectButton } from "@/components/app/ConnectButton";
import { DecisionsCard } from "@/components/app/DecisionsCard";
import { EmptyState } from "@/components/app/EmptyState";
import { HubCard } from "@/components/app/HubCard";
import { PlanCard } from "@/components/app/PlanCard";
import { RobinhoodCard } from "@/components/app/RobinhoodCard";

export function Dashboard() {
  const { isConnected, status } = useAccount();
  const { data, error, isLoading } = useSteadyState();
  const { data: positions } = usePositions();
  const { data: rh, isLoading: rhLoading } = useRobinhood();

  if (status === "connecting" || status === "reconnecting") {
    return <p className="text-muted">Checking your wallet...</p>;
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
    return <p className="text-muted">Loading your portfolio...</p>;
  }

  if (error || !data) {
    return (
      <p className="text-danger">
        Can't reach Steady's backend. Is the API running?
      </p>
    );
  }

  const principalUsd = fromUsdc(data.hub.hubPrincipal);
  const owedUsd = fromUsdc(data.hub.yieldOwed);
  const folio = buildPortfolio(principalUsd, positions, rh);

  if (folio.totalUsd === 0 && owedUsd === 0) {
    return (
      <EmptyState
        title="Let's get you started"
        body="Tell Steady in the chat what you want: Savings, or a Goal with a target date. It will suggest a plan and send the deposit to your wallet."
      />
    );
  }

  return (
    <div className="grid content-start gap-6">
      <PlanCard profile={data.profile} hub={data.hub} totalUsd={folio.totalUsd} />
      <AllocationCard
        allocation={folio.allocation}
        amountsUsd={folio.amountsUsd}
        totalUsd={folio.totalUsd}
        readyUsd={folio.readyUsd}
        stockApy={rh?.morphoApyPct}
        hlpLockedUntil={positions?.positions.hlpLockedUntil}
      />
      {(principalUsd > 0 || owedUsd > 0) && (
        <HubCard
          principalUsd={principalUsd}
          owedUsd={owedUsd}
          pendingUsd={fromUsdc(data.hub.pendingYield)}
          goalDateSec={Number(data.hub.goalDate)}
          positions={positions}
        />
      )}
      {rh && rh.totalUsd > 0 && <RobinhoodCard status={rh} />}
      <DecisionsCard decisions={data.decisions} />
    </div>
  );
}