import { cssVars } from "@/lib/cssVars";

const RULE = "absolute bg-rule-strong";

/** Splits your wallet into the two chains. Geometry matches the 360px map height. */
export function LiveFork() {
  return (
    <div className="relative h-[360px] w-[72px] flex-none" aria-hidden="true">
      <span className={`${RULE} left-0 top-[180px] h-px w-6`} />
      <span className={`${RULE} left-6 top-[85px] h-[190px] w-px`} />
      <span className={`${RULE} left-6 top-[85px] h-px w-12`} />
      <span className={`${RULE} left-6 top-[275px] h-px w-12`} />
      <span
        className="steady-dot"
        style={{ left: 0, top: 178, ...cssVars({ "--dx": "19px" }) }}
      />
      <span
        className="steady-dot"
        style={{ left: 24, top: 83, animationDelay: "1.3s", ...cssVars({ "--dx": "43px" }) }}
      />
      <span
        className="steady-dot"
        style={{ left: 24, top: 273, animationDelay: "1.3s", ...cssVars({ "--dx": "43px" }) }}
      />
    </div>
  );
}