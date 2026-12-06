import Link from "next/link";
import { SteadyLogo } from "@/components/brand/SteadyLogo";

export function SiteFooter() {
  return (
    <footer className="flex flex-wrap items-start justify-between gap-6 border-t border-rule pb-12 pt-8">
      <SteadyLogo size={24} />
      <p className="m-0 max-w-[560px] text-[13px] leading-[1.6] text-ink-muted">
        Runs on testnets, built for ETHGlobal Agentic Markets. Morpho and price feeds are simulated
        there. Not financial advice, and returns are never guaranteed.
      </p>
      <div className="flex gap-5 text-sm text-accent">
        <Link href="/app">Launch app</Link>
        <a href="https://github.com/omsant02/Steady">GitHub</a>
      </div>
    </footer>
  );
}