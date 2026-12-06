# Steady

**Goal-based savings run by an AI agent. It spreads your money across crypto yield and tokenized stocks and rebalances it, within limits enforced on-chain.**

- Live app: https://frontend-liart-one-24.vercel.app/
- Backend API: https://steady-production-469ecb4f.up.railway.app
- Built for ETHGlobal Agentic Markets. Testnet prototype, no mainnet funds.

<img width="1309" height="1165" alt="Steady dashboard" src="https://github.com/user-attachments/assets/8bef460d-9f57-4ec9-8f33-120c6e371463" />

## What it does

Most people know they should save and invest, but not where to put their money or when to move it. Steady is a savings account managed by an AI agent. You set a goal (a house, a car, an iPhone), or just park money with no goal and no exit fee, and add to it monthly. You talk to the agent in plain language.

- **Start with whatever you hold.** You don't need both crypto and stocks, or to pick any tokens. The agent converts what you have into the right mix.
- **Two markets that don't always move together.** Crypto yield on Hyperliquid (HyperEVM testnet): delta-neutral funding carry, USDC lending and the HLP vault. Tokenized stocks like Tesla on Robinhood Chain.
- **If one market falls, yield keeps coming from the other.** If both fall, the agent converts everything to stablecoins and lends them, so the money keeps earning.
- **A stock token on its own earns nothing.** When a stock looks stretched, the agent swaps it into USDG through a Uniswap v4 pool protected by our hook, lends the USDG on Morpho, and buys the stock back on a dip.
- **The AI never has a blank check.** Every move is checked against limits enforced by smart contracts, and every decision is logged with its reasoning and transaction hash.

## Architecture

<img width="1150" height="718" alt="Steady architecture" src="https://github.com/user-attachments/assets/a7c0c49f-adb7-472e-873f-265eb6394f6b" />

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

- **HubVault (HyperEVM)** is the main accounting contract: user deposits and positions across the Hyperliquid strategies.
- **StockVault (Robinhood Chain)** runs its own strategy for tokenized stocks: hold, rotate into USDG, lend, buy back.
- **Backend (Node, TypeScript)** runs the LLM agent. The agent only returns proposals. Deterministic guardrails check them and an operator wallet executes.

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

## Uniswap v4

A stock token needs a market to be turned into dollars. Steady uses a Uniswap v4 pool on Robinhood Chain, with a custom hook that makes it safe for an AI to trade there.

- **Pool:** USDG/TSLA, 0.3% fee. We deployed it and seeded it with liquidity (about 163 USDG + 0.65 TSLA, ±6% range) in `contracts/script/DeployRobinhood.s.sol`.
- **Hook `OracleGuardHook`** (`beforeSwap` + `afterSwap`, deployed at a mined address). On every guarded swap: pool price within **3%** of the oracle, a buy capped at **50 USDG**, sells with **1%** max slippage.
- **Vault rule:** a buy-back must return at least as many tokens as were sold.

The agent can propose any trade, but the hook reverts one that breaks the limits.

![Uniswap node and swap activity](docs/images/uniswap-activity.png)

**Where the code is**

- Hook: [`contracts/src/OracleGuardHook.sol`](contracts/src/OracleGuardHook.sol)
- Swap path: [`contracts/src/SwapHelper.sol`](contracts/src/SwapHelper.sol)
- Pool creation and liquidity seed: [`contracts/script/DeployRobinhood.s.sol`](contracts/script/DeployRobinhood.s.sol)
- Backend pool reads: [`backend/src`](backend/src)
- Developer feedback: [`FEEDBACK.md`](FEEDBACK.md)

### Verify it on-chain

Robinhood Chain testnet explorer:

- [OracleGuardHook](https://explorer.testnet.chain.robinhood.com/address/0x34CC1dA5bdA31D5f981Cbf911873768153cD00c0): open its transactions to see the guarded swaps.
- [StockVault](https://explorer.testnet.chain.robinhood.com/address/0x34E38c7Fb5900D63Ac45b1C662f17F1813944425): open its transactions to see the sells, USDG parking and buy-backs.

![Swap on the Robinhood explorer](docs/images/explorer-swap.png)

## Proof the agent moves real funds

| Hyperliquid testnet: earn / lending | Hyperliquid testnet: HLP vault |
|---|---|
| <img width="1963" height="1018" alt="Hyperliquid earn vault" src="https://github.com/user-attachments/assets/c353994e-ab50-4c02-b138-0b8f2b481943" /> | <img width="1948" height="961" alt="Hyperliquid HLP vault" src="https://github.com/user-attachments/assets/f52fd708-a697-4f3d-a648-5749a6ce6d52" /> |

## Business model

Steady earns from **Hyperliquid builder codes**: orders placed through Steady carry our builder code, which pays a small fee share on each fill. No custody fee and no fee in the contracts.

<img width="1429" height="658" alt="Builder code revenue" src="https://github.com/user-attachments/assets/cc278876-a420-4639-8faf-390451704245" />

The yield strategy is backed by an earlier funding-carry backtest (~11%): [BACKTEST_REPO_URL]

## Built for this hackathon

- **New:** the Uniswap v4 pool, `OracleGuardHook`, `SwapHelper`, the guarded rotation path, the AI agent and guardrails, the whole frontend, and a fresh redeploy of the contracts with real testnet USDG.
- **Carried over:** the hub/spoke vault design from our earlier prototype.

## What is real and what is simulated

| Part | Status |
|---|---|
| Uniswap v4 pool, hook and swaps on Robinhood Chain testnet | **Real**, linked above |
| Hyperliquid strategies on testnet (carry, lending, HLP) | **Real** testnet positions, no simulated yield |
| Morpho USDG market | **Mock** (`MockMorpho`) |
| Price feed for the hook | **Mock** feed, anchored to the pool price by the backend |
| Pool price vs market price | The testnet pool price differs from the real TSLA price |
| "Run demo rotation" button | **Testnet-only** trigger to show the swap path on demand |
| Stock vault | One depositor per token in practice; TSLA only |

## Deployments

| Component | Where | Address / link |
|---|---|---|
| Frontend | Vercel | https://frontend-liart-one-24.vercel.app/ |
| Backend API | Railway | https://steady-production-469ecb4f.up.railway.app |
| `HubVault` | HyperEVM testnet | See `docs/contracts.md` |
| `StockVault` | Robinhood Chain testnet | [`0x34E38c7Fb5900D63Ac45b1C662f17F1813944425`](https://explorer.testnet.chain.robinhood.com/address/0x34E38c7Fb5900D63Ac45b1C662f17F1813944425) |
| `OracleGuardHook` | Robinhood Chain testnet | [`0x34CC1dA5bdA31D5f981Cbf911873768153cD00c0`](https://explorer.testnet.chain.robinhood.com/address/0x34CC1dA5bdA31D5f981Cbf911873768153cD00c0) |
| `SwapHelper` | Robinhood Chain testnet | Routes swaps through the pool and the hook. See `docs/contracts.md` |
| `MockFeed`, `MockMorpho` | Robinhood Chain testnet | Testnet stand-ins for the oracle and the Morpho market. See `docs/contracts.md` |

## Run it locally

```bash
# contracts
cd contracts && forge build && forge test

# backend (port 8787)
cd backend && npm install && npx tsx src/api/server.ts

# frontend (needs NEXT_PUBLIC_API_URL in frontend/.env.local)
cd frontend && npm install && npm run dev
```

Contracts are deployed with `contracts/script/DeployRobinhood.s.sol` (variables in `contracts/.env`).

```
contracts/   Solidity: hub, StockVault, OracleGuardHook, SwapHelper, Forge tests
backend/     Node + TypeScript: AI agent, guardrails, rotation, keeper, API
frontend/    Next.js app and landing page
docs/        Contract addresses, design notes and images
```

## Future scope

No keys on any server: a validator network (t-of-n nodes in secure enclaves) verifies every move against the user's signed goal and signs together, so no full key ever exists. The on-chain guard and a watchtower bound the worst case.

- Agent-managed liquidity on the Uniswap v4 pools. Today liquidity is seeded once at deploy.
- Signed goals (EIP-712), key tiers, and fast lanes for de-risking with slow lanes for new risk.
- A multi-depositor stock vault with per-user accounting, and more stock tokens and venues.
- A production oracle in place of the testnet feed, Chainlink CRE automation, and audits before any mainnet use.