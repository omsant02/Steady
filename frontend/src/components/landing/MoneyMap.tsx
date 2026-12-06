import { MapCaptions, STEP_SECONDS } from "./map/MapCaptions";
import { MapFork } from "./map/MapFork";
import { MapLink } from "./map/MapLink";
import { MapNode } from "./map/MapNode";
import { MapRegion } from "./map/MapRegion";

const at = (step: number) => step * STEP_SECONDS;

export function MoneyMap() {
  return (
    <section
      className="rounded-[22px] border border-rule bg-panel p-8"
      aria-label="How Steady moves your money"
    >
      <div className="overflow-x-auto">
        <div className="flex h-[440px] min-w-[1040px] items-center">
          <MapNode
            label="YOU"
            title="Your wallet"
            sub="USDC or stock tokens"
            litAt={at(0)}
            className="min-h-[104px] w-[130px] flex-none"
          />
          <MapLink width={44} />
          <MapNode
            strong
            label="STEADY AGENT"
            title="Reasons over live data"
            sub="Market data, Hyperliquid and Robinhood Chain tools, trading playbooks"
            litAt={at(1)}
            className="min-h-[132px] w-[190px] flex-none"
          />
          <MapLink width={44} delay={0.8} />
          <MapNode
            label="GUARDS"
            title="On-chain limits"
            sub="Approvals, caps, price checks"
            litAt={at(2)}
            className="min-h-[104px] w-[170px] flex-none"
          />
          <MapFork />

          <div className="flex h-[440px] min-w-0 flex-1 flex-col gap-10">
            <MapRegion name="HYPERLIQUID" tag="CRYPTO STRATEGIES">
              <MapNode compact title="Delta-neutral carry" sub="Earns funding, price-hedged" litAt={at(3)} className="min-w-0 flex-1" />
              <MapNode compact title="USDC lending" sub="Idle dollars earn yield" litAt={at(3)} className="min-w-0 flex-1" />
              <MapNode compact title="HLP vault" sub="Share of a market-making vault" litAt={at(3)} className="min-w-0 flex-1" />
            </MapRegion>

            <MapRegion name="ROBINHOOD CHAIN" tag="STOCK TOKENS" joined>
              <MapNode compact title="Stock tokens" sub="TSLA held in a vault" litAt={at(4)} className="min-w-0 flex-1" />
              <MapLink width={20} />
              <MapNode compact strong title="Uniswap v4 hook" sub="Rejects swaps priced off the oracle" litAt={at(5)} className="min-w-0 flex-1" />
              <MapLink width={20} delay={1.2} />
              <MapNode compact title="Morpho · USDG" sub="Stablecoins earn lending yield" litAt={at(5)} className="min-w-0 flex-1" />
            </MapRegion>
          </div>
        </div>
      </div>
      <MapCaptions />
    </section>
  );
}