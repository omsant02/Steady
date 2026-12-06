import { cssVars } from "@/lib/cssVars";

/** Each caption shows for one 4s step of the 24s loop. Keep in sync with globals.css. */
export const STEP_SECONDS = 4;

const CAPTIONS = [
  "You tell Steady what you’re saving for, in plain words.",
  "The agent reads live markets and proposes a plan.",
  "You approve in your wallet. Smart-contract guards set the limits.",
  "Funds go to crypto strategies on Hyperliquid.",
  "And to stock tokens on Robinhood Chain.",
  "If markets fall, it rotates to stablecoins and lends them. Uniswap v4 checks every swap.",
];

export function MapCaptions() {
  return (
    <div className="mt-6 grid min-h-[46px] justify-items-center" aria-live="off">
      {CAPTIONS.map((text, i) => (
        <div
          key={text}
          className="steady-cap flex items-center gap-2.5 rounded-full bg-ink px-5 py-[11px] text-sm text-white"
          style={{ gridArea: "1 / 1", ...cssVars({ "--d": `${i * STEP_SECONDS}s` }) }}
        >
          <span className="font-steady-mono text-xs text-[#7fd6bf]">{String(i + 1).padStart(2, "0")}</span>
          <span>{text}</span>
        </div>
      ))}
    </div>
  );
}