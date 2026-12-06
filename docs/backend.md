# Steady backend

Testnet only. No real funds. Yields are variable and never guaranteed.

The backend is a Node and TypeScript service. An AI agent proposes how a user's deposits are allocated, code guardrails approve or reject every proposal, and executors carry out approved actions on Hyperliquid testnet and Robinhood Chain testnet. A keeper runs the agent, monthly SIPs (automatic monthly auto-investing, explained below) and yield payouts on a timer.

## How it fits together

```
user wallet --deposit USDC--> SteadyHub (HyperEVM) --deployToCore--> HyperCore, operator account (wallet B)
                                                                      |-- USDC lending
                                                                      |-- HLP vault
                                                                      |-- delta-neutral carry (spot long + perp short)

user wallet --deposit stock--> StockVault (Robinhood Chain) --sell / park / buy back--> Uniswap v4 pool + MockMorpho

Gemini agent --proposal--> guardrails (code) --approved--> executors --> chains
keeper --> due SIPs, agent cycle, yield settlement
```

The agent only proposes. It cannot move funds. Guardrails and the contracts decide what is allowed.

## Modes

- Savings: a plain deposit with no goal and no SIP. The goal date on the hub is 0, so there is no early-exit fee.
- Goals: saving toward a target amount by a month, with a SIP. A SIP (Systematic Investment Plan, the Indian term; internationally a monthly auto-invest, recurring buy or dollar-cost averaging plan) is an amount deposited automatically every month toward the goal. The user can change the amount at any time. Leaving before the goal date charges the hub's early-exit fee.

## Source layout

| Folder | What it holds |
|---|---|
| `src/agent` | the agent loop and prompt, tools, guardrails, per-user state, the Hyperliquid executor, the chat assistant |
| `src/chain` | HyperEVM and Robinhood Chain code: hub and vault access, hub to HyperCore flow, exit preparation, SIP keeper, yield settlement, stock rotation, pool quotes, oracle |
| `src/hyperliquid` | Hyperliquid API code: orders, lending, HLP, carry, market data, positions, account value |
| `src/api` | the HTTP server and the keeper timer |
| `src/scripts` | command-line tools used during development and operations |
| `src/abi` | contract ABIs |

## The agent

Four tools: `get_wallet_assets`, `get_market_snapshot`, `get_portfolio`, `propose_allocation`. The model is Gemini (flash-lite by default) with several API keys and models for failover.

Each cycle the agent reads the portfolio and the market, then proposes a target allocation with a short reasoning. If the guardrails reject it, the reasons go back to the agent, which can retry twice. Every proposal, approved or not, is stored as a decision with its actions.

Guardrails (`src/agent/guardrails.ts`):

- Allowed actions only: open or close carry, lend supply or withdraw, HLP deposit, stock sell, park, unpark, buy back, hold.
- Per-strategy caps by risk tier (percent of the portfolio):

| Strategy | Conservative | Balanced | Aggressive |
|---|---|---|---|
| carry | 40 | 40 | 40 |
| lending | 60 | 40 | 30 |
| hlp | 5 | 15 | 25 |
| stocks | 40 | 70 | 100 |
| robinhood (USDG on Morpho) | 100 | 100 | 100 |

- Directional trading is off (cap 0 in every tier).
- At most 20% of the portfolio moves in one cycle. The first deployment is exempt.
- Limits block increases only. A position that is already above a cap is never force-sold.
- HLP can only grow (4-day lock after each deposit).
- Hyperliquid strategies can only use USDC deposited on HyperEVM, Robinhood strategies only stock tokens deposited on Robinhood Chain.
- Only 70% of hub deposits may be deployed to HyperCore (`HUB_DEPLOY_PCT`). The rest stays in the hub so users can always withdraw.

## Hub and HyperCore

```
deploy:  SteadyHub.deployToCore --> CoreDepositWallet.depositFor --> operator account on HyperCore
recall:  HyperCore spot --sendAsset--> operator on HyperEVM --ERC-20 transfer--> SteadyHub --acknowledgeCoreReturn--> books updated
```

The deploy amount is capped by the hub's own accounting, the free hub balance and the 70% cap. A recall checks that HyperCore actually holds the amount before anything leaves. Each Core to EVM send costs about 0.002 USDC.

## Hyperliquid strategies

- Lending: USDC supplied through Hyperliquid's borrow and lend. A withdrawal must leave at least 1 USDC supplied.
- HLP: the Hyperliquidity Provider vault. Minimum deposit used here is 5 USDC. A deposit locks the vault position for 4 days.
- Carry: long spot and short perp on one coin (`CARRY_COIN`), which earns that coin's perp funding. The executor checks both order prices against the exchange's reference-price limit before opening, sizes the short to what the spot buy actually filled, and sells the spot back if the short fails. Both legs must reach the 10 USDC minimum order value. The perp leg carries a builder code fee of 0.1%.

Testnet note: the ETH spot book on testnet is unusable (bids near 45, asks above 950, mark 50), so carry runs on HYPE, the only pair with a fillable book. Spot and perp prices differ on testnet, so a carry round trip loses money there. Testnet carry shows the mechanics only. Carry performance is shown through the mainnet funding backtest, not through testnet results.

## Robinhood Chain stocks

For each stock the agent sets what percent of the holding should sit in USDG. It uses the stock's position in its 52-week range (0 is the low, 100 the high): near the high it sells into USDG, in the middle it holds, near the low it buys back.

- Swaps are cut into chunks of at most 40 USDG, because the pool is shallow and the hook allows at most 3% pool-to-oracle deviation and 50 USDG per buy.
- The vault buys the stock back only if the quote returns at least as many units as were sold, plus a 0.5% margin.
- Sold stock is parked in MockMorpho. The operator tops up MockMorpho at the real Morpho vault APY so the share price rises like the real one.
- Gains (cheaper re-entry plus Morpho yield) are recognised and credited to the user, who can claim them from the vault.
- The price feed is a single MockFeed that the backend keeps at the pool price, so only TSLA is supported.

## Withdrawals

The user signs the withdrawal in their wallet. The backend only frees the money first.

```
POST /api/prepare-exit --> idle Core money --> lending withdraw --> close carry --> recall to hub --> report what can leave now
user wallet --> SteadyHub.withdraw(amount)
```

- The hub pays out at most `min(free hub balance, principal not on HyperCore)`.
- HLP is never recalled while it is locked. If the request is larger than what can leave, the response carries a shortfall and the unlock date.
- The frontend withdraws the amount the response reports. `exitAll` reverts while part of the principal is deployed.
- After a prepare-exit the keeper leaves that user alone for 10 minutes so it cannot deploy the money again.

## Yield settlement

Real yield only. The hub's per-tier APY estimate stays at 0.

```
profit = HyperCore account value - baseline - hub deployed to Core
```

Account value is spot USDC, the carry's spot token, lending, HLP equity and unrealised perp PnL. The baseline is set once with `settleYield calibrate` and marks the point where profit is zero. Losses count: a losing carry round trip lowers the profit.

When the profit is at least 0.005 USDC the keeper settles it:

```
HyperCore --> operator on HyperEVM --> SteadyHub.fundYield --> SteadyHub.updateYield per hub deposit
```

Each deposit is credited in proportion to its remaining principal times the time since the last settlement. Users claim with `claimYield`.

Limits to know:

- HLP gains are valued at the vault's equity and are paid out of the operator's float, because HLP stays locked.
- On testnet with small deposits the real yield is a few cents a day.

## SIP (monthly auto-invest)

SIP stands for Systematic Investment Plan, the term used in India. Internationally the same thing is called a monthly auto-invest, recurring buy or dollar-cost averaging plan.

The user sets a SIP on the hub (`setSip`): an amount and an interval. The keeper calls `triggerSIP` for any SIP that is due. The hub pulls only the configured amount, once per interval, from the user's own approval. A failed pull (no balance or allowance) is logged and skipped.

## HTTP API

All routes take `?user=<address>` and default to the demo wallet.

| Route | Purpose |
|---|---|
| `GET /api/state` | book, profile, hub position, recent decisions, running state |
| `GET /api/positions` | real Hyperliquid positions and how much the hub can pay out now |
| `GET /api/yield` | settlement status: baseline, unsettled profit, total settled |
| `GET /api/performance` | Hyperliquid performance and the stock yield rate |
| `GET /api/robinhood` | stock holdings and rotation status |
| `GET /api/decisions` | the agent's decision log |
| `GET /api/profile`, `POST /api/profile` | mode, goal, risk tier |
| `POST /api/chat` | the chat assistant; returns a reply and wallet actions for the frontend |
| `POST /api/prepare-exit` | frees money for a withdrawal |
| `POST /api/run` | one agent cycle |
| `POST /api/tick` | a due SIP, then an agent cycle, then yield settlement |
| `POST /api/unwind` | demo control: buy a stock back under a small price shock |

## Environment variables

Values are never committed.

| Variable | Use |
|---|---|
| `RPC_URL`, `RH_RPC_URL` | HyperEVM and Robinhood Chain RPC endpoints |
| `VAULT` | SteadyHub address |
| `RH_VAULT`, `RH_USDG`, `RH_MORPHO`, `RH_FEED`, `RH_POOL_MANAGER` | Robinhood Chain contract addresses |
| `PRIVATE_KEY` | operator key (wallet B) |
| `WALLET_A`, `WALLET_B`, `AKEY` | demo user, operator, and the demo user's key for scripts |
| `HL_TESTNET` | `true` for Hyperliquid testnet |
| `BUILDER_ADDRESS` | builder code address for the 0.1% fee |
| `GEMINI_API_KEYS`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS` | agent models and keys |
| `CARRY_COIN` | coin for the carry, default HYPE |
| `HUB_DEPLOY_PCT` | share of hub deposits that may be deployed, default 70 |
| `KEEPER_INTERVAL_MIN`, `KEEPER_USERS` | keeper timer and the addresses it serves |
| `RH_CHUNK_USDG`, `ORACLE_REFRESH_MIN`, `UNWIND_SHOCK_PCT` | stock rotation and demo tuning |
| `PORT` | HTTP port |

Per-user state, the settlement baseline and the Morpho accrual clock are files in `backend/data`, which is not tracked by git. On a host, mount a persistent volume at that folder.

## Running

```
npm install
npm start
npx tsc --noEmit
```

## Scripts

| Script | Purpose |
|---|---|
| `agentRun.ts` | one agent cycle with the latest decision printed |
| `carryTest.ts` | `status`, `open <usd>` or `close` for the carry |
| `recall.ts` | `status`, `idle` or `<usd>`: bring hub money back from HyperCore |
| `settleYield.ts` | `status`, `calibrate`, `settle` or `test <usd>` (the test pays operator float, it is not profit) |
| `syncBook.ts` | rebuild a user's stored allocation from real positions |
| `hlpWithdraw.ts` | withdraw from HLP once the lock has passed |

The other scripts are one-off development utilities for checking balances, markets and vaults.

## What is mocked or limited on testnet

- MockFeed stands in for Chainlink stock feeds, which exist only on Robinhood mainnet.
- MockMorpho stands in for a real Morpho USDG vault; its yield is funded by the operator at the real Morpho rate.
- Hyperliquid positions are pooled in one operator account, so the demo assumes one hub user at a time.
- The stock side supports TSLA only.
- Testnet carry loses money on a round trip because of the spot and perp price gap.