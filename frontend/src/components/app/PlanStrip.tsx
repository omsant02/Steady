import { fromUsdc, type HubPosition, type Profile } from "@/lib/api";
import { money } from "@/lib/allocation";
import { monthsUntil } from "@/lib/dates";
import { PLANS, calcPlan } from "@/lib/plan";

type Props = {
  profile: Profile;
  hub: HubPosition;
  totalUsd: number;
};

export function PlanStrip({ profile, hub, totalUsd }: Props) {
  const yieldUsd = fromUsdc(hub.totalYieldEarned) + fromUsdc(hub.pendingYield);
  const risk = PLANS[profile.tier].label;
  const goals = profile.mode === "goals";

  const remaining = Math.max(profile.targetUsd - totalUsd, 0);
  const months = goals ? monthsUntil(profile.goalDate) : 0;
  const plan =
    goals && months > 0 && remaining > 0 ? calcPlan(remaining, months, profile.tier) : null;
  const progress =
    goals && profile.targetUsd > 0
      ? Math.min(100, Math.round((totalUsd / profile.targetUsd) * 100))
      : 0;
  const dateLabel = profile.goalDate
    ? new Date(profile.goalDate).toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : "no date set";

  return (
    <section className="flex flex-wrap items-center justify-between gap-x-10 gap-y-6 rounded-[20px] border border-rule bg-white p-6">
      <div>
        <div className="font-steady-mono text-xs tracking-[0.06em] text-ink-muted">TOTAL VALUE</div>
        <h1 className="mt-1.5 text-5xl font-medium leading-[1.05] tracking-[-0.035em]">
          {money(totalUsd)}
        </h1>
        <div className="mt-1.5 text-[13.5px] text-ink-muted">
          Across Hyperliquid and Robinhood Chain
        </div>
      </div>

      {goals ? (
        <div className="min-w-[220px] max-w-[340px] flex-1">
          <div className="flex justify-between font-steady-mono text-xs uppercase tracking-[0.06em] text-ink-muted">
            <span>Goal · {profile.goalName}</span>
            <span>{progress}%</span>
          </div>
          <div className="mt-2 text-[15px] font-medium">
            {money(profile.targetUsd)} by {dateLabel}
          </div>
          <div className="mt-2.5 h-2 rounded-full bg-[#e7eae4]">
            <div className="h-2 rounded-full bg-accent" style={{ width: `${progress}%` }} />
          </div>
          <div className="mt-2 text-[12.5px] text-ink-muted">
            {plan
              ? `About ${money(plan.pmt)} a month, auto-invested (estimate)`
              : remaining === 0
                ? "You’ve reached your target."
                : "Tell Steady a goal date to see your path."}
          </div>
        </div>
      ) : (
        <div className="min-w-[220px] max-w-[340px] flex-1">
          <div className="font-steady-mono text-xs uppercase tracking-[0.06em] text-ink-muted">
            Savings
          </div>
          <div className="mt-2 text-[15px] font-medium">No goal, no exit fee</div>
          <div className="mt-2 text-[12.5px] text-ink-muted">Leave any time.</div>
        </div>
      )}

      <div className="flex flex-col items-start gap-2">
        <span className="rounded-full border border-rule px-3 py-1.5 font-steady-mono text-[12.5px]">
          {risk}
        </span>
        <span className="text-[12.5px] text-ink-muted">Yield so far {money(yieldUsd)}</span>
      </div>

      <p className="m-0 basis-full text-xs leading-relaxed text-ink-muted">
        Yield is variable and not promised. This is a testnet prototype.
        {goals && " Leaving before the goal date charges an early-exit fee."}
      </p>
    </section>
  );
}