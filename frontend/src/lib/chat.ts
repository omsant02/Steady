import { API_URL, type Mode, type Tier } from "@/lib/api";
import type { StockSymbol } from "@/lib/contracts";

export type ChatMessage = { role: "user" | "assistant"; text: string };

// Plan fields. Goal fields only exist in goals mode.
type PlanFields = {
  mode: Mode;
  tier: Tier;
  goalName?: string;
  targetUsd?: number;
  goalMonth?: string; // YYYY-MM
  monthlyUsd?: number; // monthly auto-invest agreed in chat
};

export type ChatAction =
  | ({ type: "deposit"; amountUsd: number } & PlanFields)
  | ({ type: "deposit_stock"; symbol: StockSymbol; amount: number } & PlanFields)
  | {
      type: "update_plan";
      mode?: Mode;
      tier?: Tier;
      goalName?: string;
      targetUsd?: number;
      goalMonth?: string;
      monthlyUsd?: number;
    }
  | { type: "withdraw"; amountUsd?: number }
  | { type: "withdraw_stock"; symbol: StockSymbol; amount?: number }; // amount omitted = all

export async function sendChat(
  user: string,
  messages: ChatMessage[],
): Promise<{ reply: string; actions: ChatAction[] }> {
  const res = await fetch(`${API_URL}/api/chat?user=${user}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
  });
  if (!res.ok) throw new Error(`Chat failed (${res.status})`);
  return res.json();
}