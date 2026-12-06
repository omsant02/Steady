"use client";

import { useState } from "react";
import type { Abi, Address } from "viem";
import {
  useAccount,
  usePublicClient,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { hyperEvmTestnet, robinhoodTestnet } from "@/lib/chains";

export type TxStep =
  | "idle"
  | "switching"
  | "approving"
  | "depositing"
  | "planning"
  | "done"
  | "error";

export type TxChainId = typeof hyperEvmTestnet.id | typeof robinhoodTestnet.id;

export type Call = {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
};

export function useTx() {
  const { address, chainId } = useAccount();
  const hubClient = usePublicClient({ chainId: hyperEvmTestnet.id });
  const rhClient = usePublicClient({ chainId: robinhoodTestnet.id });
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const [step, setStep] = useState<TxStep>("idle");
  const [error, setError] = useState<string | null>(null);

  const clientFor = (id: TxChainId) =>
    id === hyperEvmTestnet.id ? hubClient : rhClient;

  async function ensureChain(id: TxChainId) {
    if (chainId === id) return;
    setStep("switching");
    await switchChainAsync({ chainId: id });
  }

  /** Sends one transaction and waits for it to be mined. */
  async function send(id: TxChainId, call: Call, as: TxStep) {
    const client = clientFor(id);
    if (!client) throw new Error("Wallet not ready");
    setStep(as);
    const hash = await writeContractAsync({
      chainId: id,
      ...call,
    } as Parameters<typeof writeContractAsync>[0]);
    await client.waitForTransactionReceipt({ hash });
  }

  async function read<T>(id: TxChainId, call: Call): Promise<T> {
    const client = clientFor(id);
    if (!client) throw new Error("Wallet not ready");
    return (await client.readContract(call as never)) as T;
  }

  /** Runs a wallet flow and turns any failure into an error message. */
  async function guard(fn: () => Promise<void>): Promise<boolean> {
    if (!address) {
      setError("Wallet not ready");
      setStep("error");
      return false;
    }
    setError(null);
    try {
      await fn();
      setStep("done");
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg.split("\n")[0]);
      setStep("error");
      return false;
    }
  }

  function reset() {
    setStep("idle");
    setError(null);
  }

  return { address, step, error, ensureChain, send, read, guard, reset };
}