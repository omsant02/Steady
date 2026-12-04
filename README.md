# Steady

An AI agent for automatic, guarded investing. You set a goal in plain language, the agent proposes each move, you approve it, and on-chain guards keep every trade inside hard limits.

Built for the ETHGlobal Agentic Markets hackathon. Testnet only.

## Status

Work in progress. Nothing here is production code, and nothing holds real funds.

## Layout

| Path        | Purpose                                              |
| ----------- | ---------------------------------------------------- |
| `contracts` | Solidity contracts and Foundry tests                 |
| `backend`   | TypeScript service: the agent, guardrails, execution |
| `frontend`  | Next.js app: chat and approval UI                    |
| `docs`      | Design notes                                         |

## Planned

- Uniswap v4 hook that rejects unsafe swaps on-chain (stale oracle, oversized swap, price deviation)
- Hyperliquid strategy execution and accounting on HyperEVM
- Chat-first approval flow for non-technical users
