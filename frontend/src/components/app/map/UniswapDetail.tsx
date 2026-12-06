"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import type { Decision } from "@/lib/api";
import { DEMO_ROTATE_PCT, demoRotate } from "@/lib/demo";
import { rhAddressUrl, rhTxUrl } from "@/lib/explorer";
import { hookEvents } from "@/lib/hookActivity";
import type { MapNodeData } from "@/lib/mapModel";
import { HOOK_LIMITS, RH_HOOK } from "@/lib/uniswap";

const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-4)}`;

function DemoTrigger() {
  const { address } = useAccount();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const run = async () => {
    if (!address) return;
    setBusy(true);
    setNote("Selling through the hook. This takes a minute...");
    try {
      const r = await demoRotate(address);
      setNote(
        r.actions.length === 0
          ? "Nothing to rotate. Deposit stock tokens first."
          : "Done. The swaps are listed above.",
      );
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Demo rotation failed");
    } finally {
      setBusy(false);
      queryClient.invalidateQueries({ queryKey: ["steady-state"] });
      queryClient.invalidateQueries({ queryKey: ["rh-status"] });
    }
  };

  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-dashed border-rule-strong px-4 py-3">
      <p className="m-0 min-w-[240px] flex-1 text-[13px] leading-relaxed text-ink-muted">
        <span className="font-steady-mono text-xs tracking-[0.06em] text-amber-ink">
          TESTNET DEMO{" "}
        </span>
        Sells {DEMO_ROTATE_PCT}% of your TSLA into USDG through the real swap path, without
        waiting for the market.
      </p>
      <button
        type="button"
        onClick={run}
        disabled={busy || !address}
        className="inline-flex min-h-11 items-center rounded-[10px] border border-accent px-4 text-sm font-medium text-accent hover:bg-wash disabled:opacity-50"
      >
        {busy ? "Working..." : "Run demo rotation"}
      </button>
      {note && <span className="basis-full text-[13px] text-ink-muted">{note}</span>}
    </div>
  );
}

export function UniswapDetail({
  node,
  decisions,
}: {
  node: MapNodeData;
  decisions: Decision[];
}) {
  const events = hookEvents(decisions, 40)
    .filter((e) => e.kind === "sell" || e.kind === "buyback" || e.kind === "wait" || e.failed)
    .slice(0, 4);
  const hookUrl = RH_HOOK ? rhAddressUrl(RH_HOOK) : null;

  return (
    <div className="mt-5 border-t border-rule pt-[18px]">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <div className="min-w-[280px] flex-1">
          <div className="flex items-baseline gap-3">
            <h3 className="m-0 text-base font-medium">{node.title}</h3>
            <span className="font-steady-mono text-[15px] font-medium">{node.amountLabel}</span>
          </div>
          <p className="mt-2 text-[14.5px] leading-[1.6] text-ink-soft">
            Every stock swap goes through this hook on Robinhood Chain. The AI proposes the trade;
            the hook and the vault enforce the limits on-chain:{" "}
            {HOOK_LIMITS.map((l) => `${l.value} ${l.label.toLowerCase()}`).join(" · ")}.
          </p>
        </div>
        {RH_HOOK && (
          <span className="rounded-full border border-rule px-3 py-2 font-steady-mono text-[12.5px] text-ink-muted">
            {hookUrl ? (
              <a href={hookUrl} target="_blank" rel="noreferrer" className="text-accent underline">
                Hook {short(RH_HOOK)}
              </a>
            ) : (
              <>Hook {short(RH_HOOK)}</>
            )}
          </span>
        )}
      </div>

      {events.length === 0 ? (
        <p className="mt-3 text-sm text-ink-muted">
          No swaps yet. Once Steady sells a stock into USDG, each swap shows up here with its
          transaction.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-rule border-y border-rule">
          {events.map((e) => {
            const url = e.hash ? rhTxUrl(e.hash) : null;
            return (
              <li
                key={e.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-[13.5px]"
              >
                <span className="min-w-0 text-ink">
                  {e.title}
                  <span className="ml-2 text-ink-muted">{e.detail}</span>
                </span>
                <span className="flex-none font-steady-mono text-xs text-ink-muted">
                  {new Date(e.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  {e.hash && (
                    <>
                      {" "}
                      {url ? (
                        <a href={url} target="_blank" rel="noreferrer" className="text-accent underline">
                          tx {short(e.hash)}
                        </a>
                      ) : (
                        short(e.hash)
                      )}
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <DemoTrigger />
    </div>
  );
}