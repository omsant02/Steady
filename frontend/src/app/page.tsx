import { HeroSection } from "@/components/landing/HeroSection";
import { MoneyMap } from "@/components/landing/MoneyMap";
import { PointsSection } from "@/components/landing/PointsSection";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { SiteNav } from "@/components/landing/SiteNav";
import { WhoSection } from "@/components/landing/WhoSection";

export default function Home() {
  return (
    <div className="steady min-h-screen bg-paper text-ink">
      <div className="mx-auto max-w-[1200px] px-6">
        <SiteNav />
        <main>
          <HeroSection />
          <MoneyMap />
          <PointsSection />
          <WhoSection />
        </main>
        <SiteFooter />
      </div>
    </div>
  );
}