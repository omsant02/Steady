import { API_URL } from "@/lib/api";

// Share of the holding the testnet demo trigger moves into USDG.
export const DEMO_ROTATE_PCT = 50;

export type DemoRotateResult = { ok: boolean; actions: unknown[]; note?: string };

export async function demoRotate(
  user: string,
  symbol = "TSLA",
  pct = DEMO_ROTATE_PCT,
): Promise<DemoRotateResult> {
  const res = await fetch(`${API_URL}/api/demo-rotate?user=${user}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ symbol, pct }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Demo rotation failed (${res.status})`);
  return data as DemoRotateResult;
}