export type TierName = "conservative" | "balanced" | "aggressive";
export type Mode = "savings" | "goals";

export const TIERS: TierName[] = ["conservative", "balanced", "aggressive"];
export const MODES: Mode[] = ["savings", "goals"];

// Stock tokens that can be deposited on Robinhood Chain.
export const STOCK_SYMBOLS = ["TSLA", "AMZN", "AMD", "NFLX", "PLTR"];

// Fields that describe the plan a deposit belongs to. Goal fields only exist in goals mode.
type PlanFields = {
  mode: Mode;
  tier: TierName;
  goalName?: string;
  targetUsd?: number;
  goalMonth?: string; // YYYY-MM
  monthlyUsd?: number; // monthly auto-invest the user agreed to
};

// What the frontend is asked to do. Chat never moves money itself: the user signs in their wallet.
export type ChatAction =
  | ({ type: "deposit"; amountUsd: number } & PlanFields)
  | ({ type: "deposit_stock"; symbol: string; amount: number } & PlanFields)
  | {
      type: "update_plan";
      mode?: Mode;
      tier?: TierName;
      goalName?: string;
      targetUsd?: number;
      goalMonth?: string;
      monthlyUsd?: number;
    }
  | { type: "withdraw"; amountUsd?: number } // amount omitted = everything that can leave now
  | { type: "withdraw_stock"; symbol: string; amount?: number }; // amount omitted = all of that token

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const planProps = {
  mode: {
    type: "string",
    enum: MODES,
    description:
      "savings = plain deposit with no goal; goals = saving toward a target by a month",
  },
  tier: { type: "string", enum: TIERS },
  goalName: { type: "string", description: "Goals mode only" },
  targetUsd: { type: "number", description: "Goals mode only" },
  goalMonth: {
    type: "string",
    description: "Goals mode only. Target month as YYYY-MM",
  },
  monthlyUsd: {
    type: "number",
    description:
      "Goals mode only. The monthly auto-invest in USD that you and the user agreed on in the plan summary. Always include it for a goal when a monthly amount was discussed.",
  },
};

export const clientTools = [
  {
    type: "function",
    name: "propose_deposit",
    description:
      "Send a USDC deposit request to the user's wallet (Hyperliquid side). Call only after the user explicitly confirmed the full plan.",
    parameters: {
      type: "object",
      properties: {
        amountUsd: { type: "number", description: "USDC to deposit" },
        ...planProps,
      },
      required: ["amountUsd", "mode", "tier"],
    },
  },
  {
    type: "function",
    name: "propose_stock_deposit",
    description:
      "Send a stock-token deposit request to the user's wallet (Robinhood Chain). Call only after the user explicitly confirmed the full plan.",
    parameters: {
      type: "object",
      properties: {
        symbol: { type: "string", enum: STOCK_SYMBOLS },
        amount: {
          type: "number",
          description: "Number of stock tokens to deposit",
        },
        ...planProps,
      },
      required: ["symbol", "amount", "mode", "tier"],
    },
  },
  {
    type: "function",
    name: "update_plan",
    description:
      "Change the user's saved plan: switch between savings and goals, change the risk level, or edit the goal or the monthly amount. Include only fields that change. Switching to goals needs a target and a month.",
    parameters: { type: "object", properties: planProps },
  },
  {
    type: "function",
    name: "propose_withdraw",
    description:
      "Send a request to the user's wallet to withdraw USDC from the Hyperliquid-side vault. Omit amountUsd to withdraw everything that can leave right now. Call only after the user explicitly confirmed.",
    parameters: {
      type: "object",
      properties: {
        amountUsd: {
          type: "number",
          description: "USDC to withdraw. Omit for everything available now.",
        },
      },
    },
  },
  {
    type: "function",
    name: "propose_stock_withdraw",
    description:
      "Send a request to the user's wallet to withdraw a stock token from the Robinhood Chain vault. Set amount to the number of tokens the user asked for; omit it only when the user wants all of that token. Call only after the user explicitly confirmed.",
    parameters: {
      type: "object",
      properties: {
        symbol: { type: "string", enum: STOCK_SYMBOLS },
        amount: {
          type: "number",
          description:
            "Number of stock tokens to withdraw. Omit to withdraw all of that token.",
        },
      },
      required: ["symbol"],
    },
  },
];

type Parsed = { error: string } | { plan: PlanFields };

// Validates the plan part of a deposit. Savings never carries goal fields.
function parsePlan(args: Record<string, any>): Parsed {
  if (!MODES.includes(args.mode)) return { error: "invalid mode" };
  if (!TIERS.includes(args.tier)) return { error: "invalid risk level" };
  if (args.mode === "savings") return { plan: { mode: "savings", tier: args.tier } };

  const targetUsd = Number(args.targetUsd);
  if (!(targetUsd > 0)) return { error: "a goal needs a positive target" };
  if (!MONTH.test(String(args.goalMonth)))
    return { error: "the target month must be YYYY-MM" };

  const plan: PlanFields = {
    mode: "goals",
    tier: args.tier,
    goalName: String(args.goalName ?? "My goal"),
    targetUsd,
    goalMonth: String(args.goalMonth),
  };
  if (Number(args.monthlyUsd) > 0) plan.monthlyUsd = Number(args.monthlyUsd);
  return { plan };
}

// Turns a model tool call into an action for the frontend, or an error the model can read.
export function handleClientTool(
  name: string,
  args: Record<string, any>,
  actions: ChatAction[],
): { error?: string } {
  if (name === "propose_deposit" || name === "propose_stock_deposit") {
    const parsed = parsePlan(args);
    if ("error" in parsed) return { error: parsed.error };

    if (name === "propose_deposit") {
      const amountUsd = Number(args.amountUsd);
      if (!(amountUsd > 0)) return { error: "the deposit amount must be positive" };
      actions.push({ type: "deposit", amountUsd, ...parsed.plan });
      return {};
    }

    const amount = Number(args.amount);
    const symbol = String(args.symbol ?? "").toUpperCase();
    if (!(amount > 0)) return { error: "the number of tokens must be positive" };
    if (!STOCK_SYMBOLS.includes(symbol)) return { error: "unknown stock token" };
    actions.push({ type: "deposit_stock", symbol, amount, ...parsed.plan });
    return {};
  }

  if (name === "propose_withdraw") {
    const amountUsd = Number(args.amountUsd);
    actions.push(
      amountUsd > 0 ? { type: "withdraw", amountUsd } : { type: "withdraw" },
    );
    return {};
  }

  if (name === "propose_stock_withdraw") {
    const symbol = String(args.symbol ?? "").toUpperCase();
    if (!STOCK_SYMBOLS.includes(symbol)) return { error: "unknown stock token" };
    const amount = Number(args.amount);
    actions.push(
      amount > 0
        ? { type: "withdraw_stock", symbol, amount }
        : { type: "withdraw_stock", symbol },
    );
    return {};
  }

  if (name === "update_plan") {
    const action: ChatAction = { type: "update_plan" };
    if (MODES.includes(args.mode)) action.mode = args.mode;
    if (TIERS.includes(args.tier)) action.tier = args.tier;
    if (args.goalName) action.goalName = String(args.goalName);
    if (Number(args.targetUsd) > 0) action.targetUsd = Number(args.targetUsd);
    if (MONTH.test(String(args.goalMonth)))
      action.goalMonth = String(args.goalMonth);
    if (Number(args.monthlyUsd) > 0) action.monthlyUsd = Number(args.monthlyUsd);
    if (action.mode === "goals" && !(action.targetUsd && action.goalMonth))
      return { error: "switching to goals needs a target and a target month" };
    actions.push(action);
    return {};
  }

  return { error: `unknown action ${name}` };
}