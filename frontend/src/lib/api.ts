export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787";

export type Mode = "savings" | "goals";

export type StrategyKey =
  | "carry"
  | "lending"
  | "hlp"
  | "directional"
  | "stocks"
  | "robinhood";

export type Allocation = Record<StrategyKey, number>;

export type Tier = "conservative" | "balanced" | "aggressive";

export type DecisionAction = {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  simulated: boolean;
};

export type Decision = {
  time: string;
  tier: Tier;
  from: Allocation;
  to: Allocation;
  approved: boolean;
  reasons: string[];
  reasoning: string;
  actions: DecisionAction[];
};

export type Profile = {
  mode: Mode;
  goalName: string;
  targetUsd: number;
  goalDate: string | null;
  tier: Tier;
  notes: string[];
};

/** Amounts are 6-decimal integer strings, goalDate is unix seconds. */
export type HubPosition = {
  hubPrincipal: string;
  rhPrincipal: string;
  yieldOwed: string;
  totalYieldEarned: string;
  pendingYield: string;
  goalDate: string;
};

export type SteadyState = {
  user: string;
  book: {
    tier: Tier;
    totalUsd: number;
    allocation: Allocation;
    updatedAt: string;
  };
  profile: Profile;
  hub: HubPosition;
  decisions: Decision[];
  running: boolean;
  exitHoldUntil: string | null;
  lastRun: { time: string; summary?: string; error?: string } | null;
  keeperIntervalMin: number;
};

/** USDC amounts come from the backend as 6-decimal integer strings. */
export function fromUsdc(raw: string): number {
  return Number(raw) / 1_000_000;
}

async function readJson<T>(res: Response, what: string): Promise<T> {
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `${what} failed (${res.status})`);
  return data as T;
}

export async function fetchState(user: string): Promise<SteadyState> {
  const res = await fetch(`${API_URL}/api/state?user=${user}`);
  const data = await readJson<SteadyState & { hub: { error?: string } }>(
    res,
    "State request",
  );
  if (data.hub?.error) throw new Error(data.hub.error);
  return data;
}

export async function saveProfile(
  user: string,
  patch: {
    mode?: Mode;
    goalName?: string;
    targetUsd?: number;
    goalDate?: string | null;
    tier?: Tier;
  },
): Promise<void> {
  const res = await fetch(`${API_URL}/api/profile?user=${user}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  await readJson(res, "Saving your plan");
}

export async function runSteady(
  user: string,
): Promise<{ summary?: string; error?: string; skipped?: boolean }> {
  const res = await fetch(`${API_URL}/api/run?user=${user}`, {
    method: "POST",
  });
  return readJson(res, "Run");
}

// What is really invested, and how much of the hub can be withdrawn right now.
export type Positions = {
  positions: {
    lendingUsd: number;
    hlpUsd: number;
    hlpLockedUntil: string | null;
    carryUsd: number;
    investedUsd: number;
  };
  hub: {
    principalUsd: number;
    deployedUsd: number;
    withdrawableNowUsd: number;
  };
};

export async function fetchPositions(): Promise<Positions> {
  const res = await fetch(`${API_URL}/api/positions`);
  return readJson(res, "Positions request");
}

// Frees money for a withdrawal. The user then signs the withdrawal in their wallet.
export type ExitPlan = {
  requestedUsd: number;
  availableNowUsd: number;
  shortfallUsd: number;
  hlpUsd: number;
  hlpLockedUntil: string | null;
  actions: unknown[];
};

export async function prepareExit(
  user: string,
  amountUsd?: number,
): Promise<ExitPlan> {
  const res = await fetch(`${API_URL}/api/prepare-exit?user=${user}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(amountUsd ? { amountUsd } : {}),
  });
  return readJson(res, "Preparing the withdrawal");
}

export type StrategyPerf = {
  capitalUsd: number | null;
  pnlUsd: number | null;
  returnPct: number | null;
  source: string;
};

export type Performance = {
  stockYield: { supplyApyPct: number | null };
  carry: StrategyPerf;
  lending: StrategyPerf;
  hlp: StrategyPerf;
  updatedAt: string;
};

export async function fetchPerformance(): Promise<Performance> {
  const res = await fetch(`${API_URL}/api/performance`);
  return readJson(res, "Performance request");
}

export type RhToken = {
  symbol: string;
  token: string;
  units: number;
  priceUsd: number | null;
  valueUsd: number;
  heldUsd: number;
  rotatedUsd: number;
  usdgIdle: number;
  morphoUsd: number;
  yieldClaimable: number;
  yieldClaimableUsd: number;
  pendingGainUnits: number;
};

export type RhStatus = {
  totalUsd: number;
  heldUsd: number;
  rotatedUsd: number;
  morphoUsd: number;
  claimableUsd: number;
  morphoApyPct: number | null;
  morphoVaults: { name: string; apyPct: number; tvlUsd: number }[];
  tokens: RhToken[];
};

export async function fetchRobinhood(user: string): Promise<RhStatus> {
  const res = await fetch(`${API_URL}/api/robinhood?user=${user}`);
  return readJson(res, "Stock status request");
}