import { SteadyLogo } from "@/components/brand/SteadyLogo";
import { ConnectButton } from "@/components/app/ConnectButton";

export function TopBar() {
  return (
    <header>
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-6 py-5">
        <SteadyLogo />
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <span className="rounded-full border border-rule bg-white px-3 py-2 font-steady-mono text-[12.5px] text-amber-ink">
            Testnet
          </span>
          <ConnectButton />
        </div>
      </div>
    </header>
  );
}