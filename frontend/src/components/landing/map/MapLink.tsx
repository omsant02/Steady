import { cssVars } from "@/lib/cssVars";

type Props = {
  width: number;
  /** Seconds before the moving dot starts, so the lines don't pulse in unison. */
  delay?: number;
};

export function MapLink({ width, delay = 0 }: Props) {
  return (
    <div className="relative h-px flex-none bg-rule-strong" style={{ width }} aria-hidden="true">
      <span
        className="steady-dot"
        style={{
          top: -2,
          left: 0,
          animationDelay: `${delay}s`,
          ...cssVars({ "--dx": `${width - 5}px` }),
        }}
      />
    </div>
  );
}