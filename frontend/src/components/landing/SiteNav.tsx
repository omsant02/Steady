import Link from "next/link";
import { SteadyLogo } from "@/components/brand/SteadyLogo";

export function SiteNav() {
  return (
    <nav className="flex flex-wrap items-center justify-between gap-4 py-5">
      <SteadyLogo />
      <div className="flex items-center gap-6">
        <a href="#how" className="text-[15px] text-ink-soft">
          How it works
        </a>
        <a href="#who" className="text-[15px] text-ink-soft">
          Who it’s for
        </a>
        <Link
          href="/app"
          className="inline-flex min-h-11 items-center rounded-[10px] bg-ink px-5 text-[15px] font-medium text-white"
        >
          Launch app
        </Link>
      </div>
    </nav>
  );
}