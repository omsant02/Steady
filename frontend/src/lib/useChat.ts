"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import {
  fromUsdc,
  prepareExit,
  runSteady,
  saveProfile,
  type Mode,
  type Tier,
} from "@/lib/api";
import { money } from "@/lib/allocation";
import { sendChat, type ChatAction, type ChatMessage } from "@/lib/chat";
import { buildPlan } from "@/lib/planSetup";
import { unwindStock } from "@/lib/unwind";
import { useActions } from "@/lib/useActions";
import { useRobinhood } from "@/lib/useRobinhood";
import { useSteadyState } from "@/lib/useSteadyState";

type UiMessage = ChatMessage & { hidden?: boolean };

const GREETING_SIGNAL =
  "[system] The user just connected their wallet. Greet them now.";
const FALLBACK_GREETING =
  "Hi, I'm Steady. I can read your wallet, put your money to work inside hard risk limits and explain every move I make. Do you want Savings, or a Goal with a target date?";

type PlanPatch = {
  mode?: Mode;
  tier?: Tier;
  goalName?: string;
  targetUsd?: number;
  goalMonth?: string;
};

// The saved profile keeps the goal date as the first day of the goal month.
const profilePatch = (a: PlanPatch) => ({
  mode: a.mode,
  tier: a.tier,
  goalName: a.goalName,
  targetUsd: a.targetUsd,
  goalDate: a.goalMonth ? `${a.goalMonth}-01` : undefined,
});

const errText = (e: unknown) =>
  e instanceof Error ? e.message : "unknown error";

export function useChat() {
  const { address } = useAccount();
  const queryClient = useQueryClient();
  const actions = useActions();
  const { data: rh } = useRobinhood();
  const { data: state } = useSteadyState();
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const greetedFor = useRef<string | null>(null);
  const store = useRef<UiMessage[]>([]);

  const push = useCallback((m: UiMessage) => {
    store.current = [...store.current, m];
    setMessages(store.current);
  }, []);
  const say = (text: string) => push({ role: "assistant", text });

  const refresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["steady-state"] });
    queryClient.invalidateQueries({ queryKey: ["positions"] });
    queryClient.invalidateQueries({ queryKey: ["rh-status"] });
  }, [queryClient]);

  // live status while the wallet popups are open
  useEffect(() => {
    if (actions.step === "switching")
      say("Switch the network in your wallet to continue...");
    if (actions.step === "approving")
      say("Approve the spend in your wallet...");
    if (actions.step === "depositing")
      say("Now confirm the transaction in your wallet.");
    if (actions.step === "planning")
      say(
        "Confirm the next step in your wallet (goal date, monthly plan or risk level).",
      );
    if (actions.step === "error" && actions.error)
      say(`Wallet error: ${actions.error}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions.step]);

  const principalUsd = () => fromUsdc(state?.hub.hubPrincipal ?? "0");

  // ---- deposits ----
  const handleDeposit = async (
    a: Extract<ChatAction, { type: "deposit" | "deposit_stock" }>,
  ) => {
    if (!address) return;
    await saveProfile(address, profilePatch(a));
    refresh();

    if (a.type === "deposit_stock") {
      const ok = await actions.depositStock(a.symbol, a.amount, a.tier);
      refresh();
      if (!ok) {
        say(
          "The deposit didn't go through, so nothing moved. Tell me when you want to try again.",
        );
        return;
      }
    } else {
      const plan = buildPlan(a, a.amountUsd, principalUsd());
      const ok = await actions.deposit(a.amountUsd, plan);
      refresh();
      if (!ok) {
        say(
          "The deposit didn't go through, so nothing moved. Tell me when you want to try again.",
        );
        return;
      }
      if (plan.mode === "goals") {
        say(
          plan.monthlyUsd
            ? `Deposit confirmed. Next I'm setting your goal date and a monthly auto-invest of **${money(plan.monthlyUsd)}**. You can change it any time by asking me.`
            : "Deposit confirmed. Next I'm setting your goal date.",
        );
        const planOk = await actions.setPlan(plan);
        if (!planOk) {
          say(
            "Your deposit is in, but the goal setup didn't go through. Ask me to set it up again.",
          );
        }
      }
    }

    say("Deposit confirmed. I'm putting it to work now, give me a moment.");
    const r = await runSteady(address);
    say(
      r.summary ??
        (r.error
          ? `I couldn't finish deploying: ${r.error}`
          : "A review is already running."),
    );
    refresh();
  };

  // ---- plan changes ----
  const handleUpdatePlan = async (
    a: Extract<ChatAction, { type: "update_plan" }>,
  ) => {
    if (!address) return;
    // Read the saved plan before it is overwritten, so unchanged values can be skipped.
    const profile = state?.profile;
    await saveProfile(address, profilePatch(a));
    refresh();
    if (principalUsd() <= 0) {
      say("Got it, I've saved your plan. It starts with your first deposit.");
      return;
    }

    const mode = a.mode ?? profile?.mode ?? "savings";
    const tier = a.tier ?? profile?.tier ?? "balanced";

    // Only send the risk level transaction when the level really changes.
    if (a.tier && a.tier !== profile?.tier) {
      const ok = await actions.setTier(a.tier);
      if (!ok) say("The risk level change didn't go through.");
    }
    if (a.mode === "savings") {
      const ok = await actions.cancelSip();
      if (!ok) say("Stopping the monthly auto-invest didn't go through.");
    }
    if (
      mode === "goals" &&
      (a.mode === "goals" || a.goalMonth || a.targetUsd)
    ) {
      const month = a.goalMonth ?? profile?.goalDate?.slice(0, 7);
      const targetUsd = a.targetUsd ?? profile?.targetUsd;
      if (month && targetUsd) {
        const plan = buildPlan(
          {
            mode: "goals",
            tier,
            targetUsd,
            goalMonth: month,
            monthlyUsd: a.monthlyUsd,
          },
          0,
          principalUsd(),
        );
        const ok = await actions.setPlan(plan);
        if (!ok) say("Updating your goal on-chain didn't go through.");
      }
    }
    refresh();
    say("Your plan is updated.");
  };

  // ---- withdrawals ----
  const handleWithdraw = async (
    a: Extract<ChatAction, { type: "withdraw" | "withdraw_stock" }>,
  ) => {
    if (!address) return;
    let ok = false;
    try {
      if (a.type === "withdraw") {
        say(
          "Bringing your money back from its strategies first, this can take a moment...",
        );
        const exit = await prepareExit(address, a.amountUsd);
        if (exit.availableNowUsd <= 0) {
          say(
            exit.hlpLockedUntil
              ? `Nothing can leave right now: your money is locked in the HLP vault until ${new Date(exit.hlpLockedUntil).toLocaleString()}.`
              : "Nothing can leave right now. Please try again in a few minutes.",
          );
          refresh();
          return;
        }
        if (exit.shortfallUsd > 0.01) {
          say(
            `I can free **${money(exit.availableNowUsd)}** now. The other ${money(exit.shortfallUsd)} is locked${exit.hlpLockedUntil ? ` until ${new Date(exit.hlpLockedUntil).toLocaleString()}` : ""}.`,
          );
        }
        // Take out what was asked for, never more than what is free right now.
        const wanted =
          a.amountUsd && a.amountUsd > 0
            ? Math.min(a.amountUsd, exit.availableNowUsd)
            : exit.availableNowUsd;
        ok = await actions.withdrawUsdc(wanted);
        if (ok && fromUsdc(state?.hub.yieldOwed ?? "0") > 0) {
          say(
            "Withdrawal confirmed. Now claiming the yield that was credited to you.",
          );
          await actions.claimUsdcYield();
        }
        if (
          ok &&
          !a.amountUsd &&
          exit.shortfallUsd <= 0.01 &&
          state?.profile.mode === "goals"
        ) {
          await actions.cancelSip();
        }
      } else {
        const token = rh?.tokens.find((t) => t.symbol === a.symbol);
        if (!token || token.units <= 0) {
          say(`You don't have any ${a.symbol} deposited right now.`);
          return;
        }
        // Take out the number of tokens asked for (everything if no amount), never more than the vault holds.
        const units =
          a.amount && a.amount > 0
            ? Math.min(a.amount, token.units)
            : token.units;
        if (token.rotatedUsd > 0) {
          say(`Bringing ${a.symbol} back from USDG first...`);
          await unwindStock(address, a.symbol);
        }
        ok = await actions.withdrawStock(a.symbol, units);
      }
    } catch (e) {
      say(`I couldn't finish the withdrawal: ${errText(e)}`);
      refresh();
      return;
    }
    refresh();
    say(
      ok
        ? "Withdrawal confirmed. The funds are back in your wallet."
        : "The withdrawal didn't go through, so nothing moved. Tell me when you want to try again.",
    );
  };

  const handleActions = async (list: ChatAction[]) => {
    if (!address) return;
    for (const a of list) {
      try {
        if (a.type === "withdraw" || a.type === "withdraw_stock") {
          await handleWithdraw(a);
        } else if (a.type === "update_plan") {
          await handleUpdatePlan(a);
        } else {
          await handleDeposit(a);
        }
      } catch (e) {
        say(`I couldn't finish that: ${errText(e)}`);
        refresh();
      }
    }
  };

  const send = async (text: string, hidden = false) => {
    if (!address) return;
    push({ role: "user", text, hidden });
    setBusy(true);
    try {
      const history = store.current.map(({ role, text }) => ({ role, text }));
      const { reply, actions: list } = await sendChat(address, history);
      if (reply) say(reply);
      await handleActions(list);
    } catch {
      say(
        hidden
          ? FALLBACK_GREETING
          : "I couldn't reach my brain just now. Please try again in a moment.",
      );
    } finally {
      setBusy(false);
    }
  };

  const review = async () => {
    if (!address) return;
    say("Reviewing your portfolio against the live market...");
    setBusy(true);
    try {
      const r = await runSteady(address);
      say(
        r.summary ??
          (r.error
            ? `I couldn't finish the review: ${r.error}`
            : "A review is already running."),
      );
      refresh();
    } catch {
      say("I couldn't reach the backend for the review.");
    } finally {
      setBusy(false);
    }
  };

  // greet once per connected wallet; reset when it disconnects or changes
  useEffect(() => {
    if (!address) {
      greetedFor.current = null;
      store.current = [];
      setMessages([]);
      return;
    }
    if (greetedFor.current === address) return;
    greetedFor.current = address;
    store.current = [];
    setMessages([]);
    void send(GREETING_SIGNAL, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);

  return { messages: messages.filter((m) => !m.hidden), busy, send, review };
}