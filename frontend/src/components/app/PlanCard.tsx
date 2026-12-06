import { fromUsdc, type HubPosition, type Profile } from "@/lib/api";
import { money } from "@/lib/allocation";
import { monthsUntil } from "@/lib/dates";
import { PLANS, calcPlan } from "@/lib/plan";
import { GoalPath } from "@/components/landing/GoalPath";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-dim">{label}</p>
      <p className="mt-1 font-display text-xl font-semibold tabular-nums">
        {value}
      </p>
    </div>
  );
}

export function PlanCard({
  profile,
  hub,
  totalUsd,
}: {
  profile: Profile;
  hub: HubPosition;
  totalUsd: number;
}) {
  const yieldUsd = fromUsdc(hub.totalYieldEarned) + fromUsdc(hub.pendingYield);
  const risk = PLANS[profile.tier].label;

  if (profile.mode === "savings") {
    return (
      <section className="rounded-2xl border border-line bg-field p-6">
        <div className="flex items-baseline gap-3">
          <h2 className="font-display text-xl font-semibold">Savings</h2>
          <span className="text-sm text-muted">{risk}</span>
        </div>
        <p className="mt-1 text-sm text-muted">
          A plain deposit with no goal. Leave any time, there is no exit fee.
        </p>
        <div className="mt-6 grid grid-cols-2 gap-4">
          <Stat label="You've put in" value={money(totalUsd)} />
          <Stat label="Yield so far" value={money(yieldUsd)} />
        </div>
        <p className="mt-4 text-xs text-dim">
          Yield is variable and not promised. This is a testnet prototype.
        </p>
      </section>
    );
  }

  const remaining = Math.max(profile.targetUsd - totalUsd, 0);
  const months = monthsUntil(profile.goalDate);
  const plan =
    months > 0 && remaining > 0
      ? calcPlan(remaining, months, profile.tier)
      : null;
  const dateLabel = profile.goalDate
    ? new Date(profile.goalDate).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      })
    : "no date set";

  return (
    <section className="rounded-2xl border border-line bg-field p-6">
      <div className="flex items-baseline gap-3">
        <h2 className="font-display text-xl font-semibold">
          {profile.goalName}
        </h2>
        <span className="text-sm text-muted">{risk}</span>
      </div>
      <p className="mt-1 text-sm text-muted">
        Target {money(profile.targetUsd)} by {dateLabel}
      </p>

      <div className="mt-5">
        {plan ? (
          <GoalPath points={plan.points} months={months} />
        ) : (
          <p className="rounded-xl bg-deep px-4 py-6 text-sm text-muted">
            {remaining === 0
              ? "You've reached your target."
              : "Tell Steady a goal date to see your path."}
          </p>
        )}
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="You've put in" value={money(totalUsd)} />
        <Stat label="Yield so far" value={money(yieldUsd)} />
        <Stat label="Months left" value={String(months)} />
        <Stat
          label="Monthly auto-invest (estimate)"
          value={plan ? money(plan.pmt) : "n/a"}
        />
      </div>

      <p className="mt-4 text-xs text-dim">
        The path is an illustrative projection. Real yields vary and are not
        promised. Leaving before the goal date charges an early-exit fee.
      </p>
    </section>
  );
}