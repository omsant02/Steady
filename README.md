# Steady

**An AI agent that moves your money between yield and safety. You approve, and on-chain guards enforce the limits.**

Steady is a savings app for people who hold crypto and tokenized stocks. You chat with an AI agent, tap approve, and the agent moves your funds across Hyperliquid (yield) and Robinhood Chain (tokenized stocks). Every move passes code-enforced limits, and on Robinhood Chain every swap is checked by a **Uniswap v4 hook** before it settles.

> Testnet prototype. No mainnet funds. Yield is variable and not promised.

- Live app: [VERCEL_URL]
- Demo video (under 4 min): [VIDEO_URL]
- Built for ETHGlobal Agentic Markets

---

## The problem

A person holding a tokenized stock like TSLA has two bad choices. Leave it and ride the swings, or sell it by hand and let the cash sit idle. An AI agent can manage that for them, but nobody should hand an AI an open wallet. Steady lets the agent propose and act, while the contracts decide what is allowed.

## What it does

| You | The agent | The contracts |
|---|---|---|
| Chat, tap approve | Reads positions and price range, proposes a move | Enforce limits on every move. A bad proposal reverts. |

1. **Savings (no goal, no exit fee).** Park money and earn. Withdraw any time.
2. **Hyperliquid side (HyperEVM testnet):** delta-neutral funding carry (spot long, perp short), USDC lending, and the HLP market-making vault.
3. **Robinhood Chain side:** tokenized stocks. When the agent decides to de-risk, it **swaps the stock into USDG through a Uniswap v4 pool guarded by our hook**, then parks the USDG in a Morpho USDG market to earn lending yield. When the price dips, it buys the stock back.

The app's **"Where your money is"** map shows, live, how much sits in each place: stock tokens, the Uniswap swap node, Morpho, and each Hyperliquid strategy.

## Architecture

```mermaid
flowchart LR
  U["User wallet"] --> FE["Steady app (Next.js)"]
  FE <--> API["Backend API + AI agent"]
  API --> G{"Guardrails"}
  G --> OP["Operator wallet"]

  subgraph HL["Hyperliquid / HyperEVM testnet"]
    HUB["HubVault"] --> S1["Delta-neutral carry"]
    HUB --> S2["USDC lending"]
    HUB --> S3["HLP vault"]
  end

  subgraph RH["Robinhood Chain testnet"]
    SV["StockVault"] --> SW["SwapHelper"]
    SW --> POOL[("Uniswap v4 USDG/TSLA pool")]
    HOOK["OracleGuardHook"] -. "checks every swap" .-> POOL
    SV --> MM["Morpho USDG market (mock)"]
  end

  OP --> HUB
  OP --> SV
```

**One rotation, step by step**

```mermaid
sequenceDiagram
  participant A as AI agent
  participant B as Backend
  participant V as StockVault
  participant H as OracleGuardHook
  participant P as Uniswap v4 pool
  participant M as Morpho USDG

  A->>B: propose "sell 50% of TSLA"
  B->>B: guardrails check
  B->>V: anchor oracle, then sell in small chunks
  V->>P: swap TSLA to USDG via SwapHelper
  P->>H: beforeSwap (oracle gap, size, slippage)
  H-->>P: allow or revert
  P-->>V: USDG out
  V->>M: park USDG, earn lending yield
  B->>B: log decision and tx hashes
```

## Uniswap v4: how it is used

Uniswap v4 is the swap venue on Robinhood Chain, and a custom hook makes it safe for an AI to trade there.

- **Pool:** USDG/TSLA, 0.3% fee. We **deployed and seeded it with real liquidity** (about 163 USDG + 0.65 TSLA in a ±6% range) in `contracts/script/DeployRobinhood.s.sol`.
- **Hook: `OracleGuardHook`**, deployed at a mined address with the `beforeSwap` and `afterSwap` flags. On every guarded swap it enforces:
  - the pool price may not deviate more than **3%** from the oracle price,
  - a single buy is capped at **50 USDG**,
  - sells carry **1% max slippage** (`minOut`).
- **Vault rule:** a buy-back must return at least as many tokens as were sold. The backend also only buys back when the pool gives at least 0.5% more tokens than were sold.
- **Result:** the agent can propose a trade, but it cannot push through one that breaks these limits. The hook reverts it on-chain.

**Verify it yourself**

- Hook on the explorer: https://explorer.testnet.chain.robinhood.com/address/0x34CC1dA5bdA31D5f981Cbf911873768153cD00c0
- Swaps that went through the hook:

| Action | Tx |
|---|---|
| Sold TSLA for USDG (via hook) | [TX_HASH_1] |
| Sold TSLA for USDG (via hook) | [TX_HASH_2] |
| Oracle anchor | [TX_HASH_3] |
| Parked USDG on Morpho | [TX_HASH_4] |

Link format: `https://explorer.testnet.chain.robinhood.com/tx/<hash>`. The same hashes appear with links under the Uniswap node in the app.

## The agent and its guardrails

- The agent is an LLM, but it never holds keys or sends transactions. It returns a **proposal**. The backend checks it against deterministic rules, then the operator wallet executes it.
- For stock tokens, the rules key off the stock's **52-week range position**: de-risk near the top of the range, hold in the middle, buy back on a dip when the pool returns more tokens than were sold.
- Every decision, with its reasoning and tx hashes, is logged and shown in the app under **Agent decisions**.

## Business model

Steady earns from **Hyperliquid builder codes**. Orders placed through Steady carry our builder code, which pays a small fee share on each fill. There is no custody fee, no performance fee and no fee in the contracts.

Proof of builder-code revenue: [BUILDER_CODE_REVENUE_SCREENSHOT]

The yield strategy itself is backed by an earlier funding-carry backtest (~11%): [BACKTEST_REPO_URL]

## Proof the agent moves real funds

- Hyperliquid testnet: earn / lending vault positions: [SCREENSHOT]
- Hyperliquid testnet: HLP vault deposit: [SCREENSHOT]
- Robinhood Chain: Uniswap hook swap transactions: see the table above
- Agent decision log with reasoning: [SCREENSHOT]

## What is real and what is simulated

| Part | Status |
|---|---|
| Uniswap v4 pool, hook and swaps on Robinhood Chain testnet | **Real**, on-chain, linked above |
| Hyperliquid strategies on testnet (carry, lending, HLP) | **Real** testnet positions, no simulated yield |
| Morpho USDG market | **Mock** (`MockMorpho`) on testnet |
| Price feed for the hook | **Mock** feed on testnet, anchored to the pool price by the backend |
| Pool price vs market price | Testnet pool price differs from the real TSLA price |
| "Run demo rotation" button | **Testnet-only** trigger so the swap path can be shown without waiting for the market |
| Stock vault | One depositor per token in practice; TSLA only |

## Contracts

| Contract | Chain | Role |
|---|---|---|
| `HubVault` | HyperEVM testnet | Holds user funds for the Hyperliquid strategies. Address in `docs/contracts.md`. |
| `StockVault` | Robinhood testnet | Holds stock tokens, runs guarded rotations. `0x34E38c7Fb5900D63Ac45b1C662f17F1813944425` |
| `OracleGuardHook` | Robinhood testnet | Uniswap v4 hook. `0x34CC1dA5bdA31D5f981Cbf911873768153cD00c0` |
| `SwapHelper` | Robinhood testnet | Routes swaps through the pool and the hook |
| `MockFeed`, `MockMorpho` | Robinhood testnet | Testnet stand-ins for the oracle and the Morpho market |

## Run it locally

```bash
# contracts
cd contracts && forge build && forge test

# backend (port 8787)
cd backend && npm install && npx tsx src/api/server.ts

# frontend (needs NEXT_PUBLIC_API_URL in frontend/.env.local)
cd frontend && npm install && npm run dev
```

Contracts are deployed with `contracts/script/DeployRobinhood.s.sol` (see `contracts/.env` for the required variables).

## Repo layout

```
contracts/   Solidity: hub, StockVault, OracleGuardHook, SwapHelper, Forge tests
backend/     Node + TypeScript: AI agent, guardrails, rotation, keeper, API
frontend/    Next.js app and landing page
docs/        Contract addresses and design notes
```

## Future scope

- Agent-managed liquidity provision on the Uniswap v4 pool. Today liquidity is seeded once at deploy.
- A multi-depositor stock vault with per-user accounting, and more stock tokens.
- A validator / threshold-signing design so no single operator key can move funds: [DESIGN_DOC_LINK]
- A production oracle in place of the testnet feed, Chainlink CRE automation, and audits before any mainnet use.

## Team

[TEAM_NAMES]