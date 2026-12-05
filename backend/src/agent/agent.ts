import "dotenv/config";
import { GoogleGenAI } from "@google/genai";
import { executeTool, toolDeclarations } from "./tools.js";
import { withStockYield } from "./morpho.js";
import { SYSTEM_PROMPT } from "./agentPrompt.js";

// Comma-separated keys. Each key should belong to its own AI Studio project (quota is per project).
const keys = (process.env.GEMINI_API_KEYS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
if (keys.length === 0)
  throw new Error("GEMINI_API_KEYS missing in backend/.env");
const clients = keys.map((apiKey) => new GoogleGenAI({ apiKey }));

const PRIMARY_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
const FALLBACKS = (process.env.GEMINI_FALLBACK_MODELS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const MAX_TURNS = 8;
const REQUEST_TIMEOUT_MS = 25_000;
const SHORT_COOLDOWN_MS = 60_000;
const LONG_COOLDOWN_MS = 10 * 60_000;

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

function isRetryable(e: unknown) {
  return /429|RESOURCE_EXHAUSTED|503|UNAVAILABLE|500|408|timeout|timed out|ECONNRESET|unusable|fetch failed/i.test(
    errMsg(e),
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Reject if a request takes longer than ms, so a hung call cannot freeze a cycle.
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`request timed out after ${ms / 1000}s`)),
      ms,
    );
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

// Failover memory: key x model pairs that just failed are skipped until their cooldown ends.
const cooldownUntil = new Map<string, number>();
const pairId = (k: number, model: string) => `${k}:${model}`;
const onCooldown = (k: number, model: string) =>
  (cooldownUntil.get(pairId(k, model)) ?? 0) > Date.now();
function markFailed(k: number, model: string, e: unknown) {
  const ms = isRetryable(e) ? SHORT_COOLDOWN_MS : LONG_COOLDOWN_MS;
  cooldownUntil.set(pairId(k, model), Date.now() + ms);
}

export type Pin = { client: any; model: string; k: number };

const HEDGE_MS = 4_000;
let lastGood: string | null = null; // the key x model pair that last answered

// First request of a cycle. Starts with the pair that last worked; if it has not
// answered within HEDGE_MS, the next pair is started in parallel and the first
// answer wins. Slow or failing pairs go on cooldown.
export async function firstRequest(
  params: Record<string, unknown>,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<{ interaction: any; pin: Pin }> {
  const models = [
    PRIMARY_MODEL,
    ...FALLBACKS.filter((m) => m !== PRIMARY_MODEL),
  ];
  const all: Array<[number, string]> = [];
  for (const model of models)
    for (let k = 0; k < clients.length; k++) all.push([k, model]);

  let pairs = all.filter(([k, m]) => !onCooldown(k, m));
  if (pairs.length === 0) pairs = all; // everything cooling down: try anyway
  pairs.sort(
    (a, b) =>
      Number(pairId(b[0], b[1]) === lastGood) -
      Number(pairId(a[0], a[1]) === lastGood),
  );

  return new Promise((resolve, reject) => {
    let started = 0;
    let failed = 0;
    let done = false;
    let lastError: unknown;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const startNext = () => {
      if (done || started >= pairs.length) return;
      clearTimeout(timer);
      const [k, model] = pairs[started++];
      const t0 = Date.now();
      withTimeout(
        (clients[k] as any).interactions.create({ ...params, model }),
        timeoutMs,
      )
        .then((interaction) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          lastGood = pairId(k, model);
          console.log(`key#${k + 1} ${model} ok in ${Date.now() - t0}ms`);
          resolve({ interaction, pin: { client: clients[k], model, k } });
        })
        .catch((e) => {
          lastError = e;
          markFailed(k, model, e);
          console.log(
            `key#${k + 1} ${model} failed: ${errMsg(e).slice(0, 100)}`,
          );
          failed++;
          if (done) return;
          if (failed >= pairs.length) {
            done = true;
            clearTimeout(timer);
            reject(lastError);
          } else {
            startNext();
          }
        });
      timer = setTimeout(startNext, HEDGE_MS);
    };
    startNext();
  });
}

// Later turns must stay on the same key and model: the conversation state lives in that project.
export async function followUp(
  params: Record<string, unknown>,
  pin: Pin,
): Promise<any> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await withTimeout(
        pin.client.interactions.create({ ...params, model: pin.model }),
        REQUEST_TIMEOUT_MS,
      );
    } catch (e) {
      lastError = e;
      console.log(
        `follow-up key#${pin.k + 1} ${pin.model} attempt ${attempt + 1} failed: ${errMsg(e).slice(0, 100)}`,
      );
      if (!isRetryable(e)) break;
      await sleep(1000 * 2 ** attempt + Math.random() * 500);
    }
  }
  markFailed(pin.k, pin.model, lastError);
  throw lastError;
}

export async function runAgentCycle() {
  let input: unknown = "Run a review cycle for the user's portfolio now.";
  let previousId: string | undefined;
  let pin: Pin | undefined;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const params = {
      input,
      tools: toolDeclarations,
      system_instruction: SYSTEM_PROMPT,
      generation_config: { temperature: 0.3 },
      ...(previousId ? { previous_interaction_id: previousId } : {}),
    };

    let interaction: any;
    if (!pin) {
      const r = await firstRequest(params);
      interaction = r.interaction;
      pin = r.pin;
    } else {
      interaction = await followUp(params, pin);
    }

    const results: unknown[] = [];
    for (const step of interaction.steps ?? []) {
      if (step.type === "function_call") {
        let result: unknown;
        try {
          result = await executeTool(
            step.name,
            (step.arguments ?? {}) as Record<string, unknown>,
          );
          if (step.name === "get_market_snapshot")
            result = await withStockYield(result);
        } catch (e) {
          result = { error: e instanceof Error ? e.message : String(e) };
        }
        results.push({
          type: "function_result",
          name: step.name,
          call_id: step.id,
          result: [{ type: "text", text: JSON.stringify(result) }],
        });
      }
    }

    if (results.length === 0) return interaction.output_text as string;

    input = results;
    previousId = interaction.id;
  }
  return "Stopped: reached the maximum number of turns.";
}