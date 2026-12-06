"use client";

import { useState } from "react";
import { useAccount } from "wagmi";
import type { Decision, RhStatus } from "@/lib/api";
import { money } from "@/lib/allocation";
import { HL_ACCOUNT_URL } from "@/lib/links";
import type { MapModel, NodeId } from "@/lib/mapModel";
import { MapLink } from "@/components/landing/map/MapLink";
import { LiveFork } from "./LiveFork";
import { LiveNode } from "./LiveNode";
import { LiveRegion } from "./LiveRegion";
import { NodeDetail } from "./NodeDetail";
import { UniswapDetail } from "./UniswapDetail";
import { YieldClaims } from "./YieldClaims";

type Props = {
  model: MapModel;
  decisions: Decision[];
  owedUsd: number;
  withdrawableUsd?: number;
  rh?: RhStatus;
};

export function LiveMap({ model, decisions, owedUsd, withdrawableUsd, rh }: Props) {
  const { address } = useAccount();
  const [selected, setSelected] = useState<NodeId>("uniswap");
  const { nodes } = model;

  const node = (id: NodeId) => (
    <LiveNode node={nodes[id]} selected={selected === id} onSelect={setSelected} />
  );

  return (
    <section className="rounded-[20px] border border-rule bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-[17px] font-medium tracking-[-0.01em]">Where your money is</h2>
        <div className="flex gap-4 text-[12.5px] text-ink-muted">
          <span className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-[3px] bg-ink" />
            Holds or moved your money
          </span>
          <span className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-[3px] border border-rule-strong bg-white" />
            Idle
          </span>
        </div>
      </div>

      <div className="mt-5 overflow-x-auto">
        <div className="flex h-[360px] min-w-[660px] items-center">
          <div className="box-border w-[104px] flex-none rounded-[14px] border border-rule bg-white p-3.5">
            <div className="font-steady-mono text-[11px] tracking-[0.06em] text-ink-muted">YOU</div>
            <div className="mt-1.5 text-[14.5px] font-medium">Your wallet</div>
            <div className="mt-1 font-steady-mono text-xs text-ink-muted">
              {address ? `${address.slice(0, 6)}…${address.slice(-4)}` : ""}
            </div>
          </div>

          <LiveFork />

          <div className="flex h-[360px] min-w-0 flex-1 flex-col gap-5">
            <LiveRegion
              name="HYPERLIQUID"
              right={`${money(model.hyperUsd)} · ${money(model.hyperIdleUsd)} idle`}
            >
              {node("carry")}
              {node("lending")}
              {node("hlp")}
            </LiveRegion>

            <LiveRegion name="ROBINHOOD CHAIN" right={money(model.robinUsd)} joined>
              {node("stocks")}
              <MapLink width={14} />
              {node("uniswap")}
              <MapLink width={14} delay={1.3} />
              {node("morpho")}
            </LiveRegion>
          </div>
        </div>
      </div>

      {selected === "uniswap" ? (
        <UniswapDetail node={nodes.uniswap} decisions={decisions} />
      ) : (
        <NodeDetail node={nodes[selected]} />
      )}
      <YieldClaims owedUsd={owedUsd} rh={rh} />

      <p className="mt-5 text-xs leading-relaxed text-ink-muted">
        {withdrawableUsd !== undefined && `Withdrawable right now: ${money(withdrawableUsd)}. `}
        To add money or withdraw, ask Steady in the chat. Amounts are read from the real positions
        on Hyperliquid and Robinhood Chain (testnet).{" "}
        <a href={HL_ACCOUNT_URL} target="_blank" rel="noreferrer" className="text-accent underline">
          See them on Hyperliquid
        </a>
      </p>
    </section>
  );
}