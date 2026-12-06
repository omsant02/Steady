import type { ReactNode } from "react";
import { Providers } from "@/components/app/Providers";
import { TopBar } from "@/components/app/TopBar";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <div className="steady min-h-screen bg-paper text-ink">
        <TopBar />
        <main className="mx-auto max-w-[1280px] px-6 pb-14 pt-2">{children}</main>
      </div>
    </Providers>
  );
}