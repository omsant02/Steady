"use client";

import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { fetchState } from "@/lib/api";

export function useSteadyState() {
  const { address } = useAccount();
  return useQuery({
    queryKey: ["steady-state", address],
    queryFn: () => fetchState(address!),
    enabled: Boolean(address),
    refetchInterval: 15_000,
  });
}