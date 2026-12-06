import { cssVars } from "@/lib/cssVars";

const RULE = "absolute bg-rule-strong";

export function MapFork() {
  return (
    <div className="relative h-[440px] w-16 flex-none" aria-hidden="true">
      <span className={`${RULE} left-0 top-[220px] h-px w-5`} />
      <span className={`${RULE} left-5 top-[100px] h-60 w-px`} />
      <span className={`${RULE} left-5 top-[100px] h-px w-11`} />
      <span className={`${RULE} left-5 top-[340px] h-px w-11`} />
      <span
        className="steady-dot"
        style={{ left: 0, top: 218, animationDelay: "1.2s", ...cssVars({ "--dx": "15px" }) }}
      />
      <span
        className="steady-dot"
        style={{ left: 20, top: 98, animationDelay: "1.6s", ...cssVars({ "--dx": "39px" }) }}
      />
      <span
        className="steady-dot"
        style={{ left: 20, top: 338, animationDelay: "1.6s", ...cssVars({ "--dx": "39px" }) }}
      />
    </div>
  );
}