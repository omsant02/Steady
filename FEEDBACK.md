# Uniswap v4 developer feedback

Project: Steady (ETHGlobal Agentic Markets). Repo: https://github.com/omsant02/Steady

## What we built with Uniswap

- A Uniswap v4 USDG/TSLA pool on Robinhood Chain testnet.
- `OracleGuardHook` (`beforeSwap` + `afterSwap`): rejects a swap if the pool price is more than 3% from the oracle, caps buys at 50 USDG and limits sells to 1% slippage.
- `SwapHelper`: the contract our vault uses to swap through the pool and the hook.
- An AI agent proposes trades, and the hook and vault enforce the limits on-chain.

## What worked well

- The hook model fits the problem. We could put risk rules in `beforeSwap` without forking a pool or an AMM.
- `PoolManager` stores pool state in a way we could read directly with `extsload`. Our backend reads price and liquidity straight from the PoolManager.
- The hook permission model is clear once you understand it. The permission bits come from the hook address.

## Where we got stuck

- **Chain docs.** We could not find Uniswap v4 deployment information for Robinhood Chain testnet in the docs, and the same was true for Hyperliquid's testnet. We worked out the PoolManager address and setup ourselves. A per-chain page listing PoolManager, PositionManager, and the test routers, including testnets, would have saved us a lot of time.
- **Hook address mining.** The hook's address has to encode its permissions, so we had to mine a CREATE2 salt. This was the least obvious part. A short end-to-end guide with a working deploy script (mine salt, deploy, initialize pool) would help new builders.
- **Swapping from a contract.** v4's unlock/callback pattern means you can't just call swap from a vault. We wrote a `SwapHelper` to settle and take tokens. A minimal, documented "swap from a contract" example would help.
- **Seeding liquidity.** For a one-time seed we used `PoolModifyLiquidityTest`. A documented, supported way to add liquidity from a script would be clearer than finding a test helper.
- **Reading pool state.** Reading price and liquidity directly needed `extsload` and our own slot math. Clearer docs on `StateLibrary` and its use outside Solidity would help.

## Suggestions

- Publish a per-chain deployments page, including testnets and newer chains.
- Add a "hook with price protection" example, since oracle-guarded swaps are a common use case.
- Document how to mine a hook address and how to debug a revert caused by wrong permission bits.