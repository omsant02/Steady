import Link from "next/link";

type Props = {
  size?: number;
};

export function SteadyLogo({ size = 28 }: Props) {
  return (
    <Link href="/" className="flex items-center gap-2.5 text-ink" aria-label="Steady home">
      <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
        <line x1="3" y1="21" x2="25" y2="21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <circle cx="14" cy="14.5" r="5.5" fill="#0E7C66" />
      </svg>
      <span className="text-[21px] font-semibold tracking-[-0.03em]">steady</span>
    </Link>
  );
}