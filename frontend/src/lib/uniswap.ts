// The deployed OracleGuardHook on Robinhood Chain testnet (docs/contracts.md).
export const RH_HOOK: `0x${string}` | null = "0x34CC1dA5bdA31D5f981Cbf911873768153cD00c0";

// Limits applied to every stock swap (hook and vault, enforced on-chain).
export const HOOK_LIMITS = [
  {
    value: "3%",
    label: "Max oracle gap",
    text: "A swap priced more than 3% away from the oracle is rejected.",
  },
  {
    value: "50 USDG",
    label: "Buy cap",
    text: "No single buy can spend more than 50 USDG.",
  },
  {
    value: "1%",
    label: "Sell slippage",
    text: "A sale reverts if it returns more than 1% below the pool quote.",
  },
] as const;