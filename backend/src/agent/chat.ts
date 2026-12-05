import { firstRequest } from "./agent.js";
import { executeTool } from "./tools.js";
import { withStockYield } from "./morpho.js";
import { CHAT_PROMPT } from "./chatPrompt.js";
import {
  clientTools,
  handleClientTool,
  type ChatAction,
} from "./chatTools.js";

export { STOCK_SYMBOLS } from "./chatTools.js";
export type { ChatAction } from "./chatTools.js";

export type ChatMessage = { role: "user" | "assistant"; text: string };

const CHAT_TIMEOUT_MS = 12_000;
const CONTEXT_TIMEOUT_MS = 8_000;
const CONTEXT_MAX_CHARS = 20_000;

function timeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`timed out after ${ms / 1000}s`)), ms),
    ),
  ]);
}

// Read everything the model may need up front, so a chat message is one LLM request.
async function loadContext(): Promise<string> {
  const safe = async (name: string) => {
    try {
      return await timeout(executeTool(name, {}), CONTEXT_TIMEOUT_MS);
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  };
  const [portfolio, wallet, market] = await Promise.all([
    safe("get_portfolio"),
    safe("get_wallet_assets"),
    safe("get_market_snapshot"),
  ]);
  return JSON.stringify({
    portfolio,
    wallet,
    market: await withStockYield(market),
  }).slice(0, CONTEXT_MAX_CHARS);
}

function transcript(messages: ChatMessage[], context: string): string {
  const lines = messages.map(
    (m) => `${m.role === "user" ? "User" : "Steady"}: ${m.text}`,
  );
  return `Live app data (JSON):\n${context}\n\nConversation so far:\n${lines.join("\n")}\n\nReply to the user's latest message as Steady.`;
}

function fallbackReply(actions: ChatAction[], errors: string[]): string {
  if (errors.length > 0) return `I couldn't do that: ${errors[0]}.`;
  if (actions.some((a) => a.type === "withdraw" || a.type === "withdraw_stock")) {
    return "Done. Your wallet will ask you to confirm the withdrawal. Nothing moves until you confirm there.";
  }
  if (actions.some((a) => a.type === "deposit" || a.type === "deposit_stock")) {
    return "Done. Your wallet will ask you to approve and then confirm the deposit. Nothing moves until you confirm there.";
  }
  if (actions.length > 0) return "Got it, I've updated your plan.";
  return "Sorry, I didn't catch that. Could you say it again?";
}

export async function runChat(
  messages: ChatMessage[],
): Promise<{ reply: string; actions: ChatAction[] }> {
  const actions: ChatAction[] = [];
  const errors: string[] = [];
  const context = await loadContext();

  const { interaction } = await firstRequest(
    {
      input: transcript(messages, context),
      tools: clientTools,
      system_instruction: CHAT_PROMPT,
      generation_config: { temperature: 0.4 },
    },
    CHAT_TIMEOUT_MS,
  );

  for (const step of interaction.steps ?? []) {
    if (step.type !== "function_call") continue;
    const r = handleClientTool(
      step.name,
      (step.arguments ?? {}) as Record<string, any>,
      actions,
    );
    if (r.error) errors.push(r.error);
  }

  const text = ((interaction.output_text as string) ?? "").trim();
  return { reply: text || fallbackReply(actions, errors), actions };
}