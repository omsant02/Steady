"use client";

import { useAccount, useConnect, useDisconnect } from "wagmi";
import { ChainSwitcher } from "@/components/app/ChainSwitcher";

const btn =
  "inline-flex min-h-11 items-center rounded-[10px] px-5 text-sm font-medium transition-colors disabled:opacity-60";

export function ConnectButton() {
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();

  if (!isConnected) {
    return (
      <button
        className={`${btn} bg-ink text-white hover:bg-accent-deep`}
        disabled={isPending}
        onClick={() => connect({ connector: connectors[0] })}
      >
        {isPending ? "Connecting..." : "Connect wallet"}
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <ChainSwitcher />
      <span className="rounded-full border border-rule bg-white px-3.5 py-2.5 font-steady-mono text-[12.5px]">
        {address?.slice(0, 6)}…{address?.slice(-4)}
      </span>
      <button
        className={`${btn} border border-rule bg-white text-ink-soft hover:text-ink`}
        onClick={() => disconnect()}
      >
        Disconnect
      </button>
    </div>
  );
}