# Steady testnet deployments

Testnet only. No real funds.

## HyperEVM testnet

| Contract | Address |
|---|---|
| SteadyHub | 0x85Bae011d90B1563B3627Cfb6Aa090075DC4D827 |
| USDC | 0x2B3370eE501B4a559b57D449569354196457D8Ab |
| CoreDepositWallet | 0x0B80659a4076E9E93C7DbE0f10675A16a3e5C206 |

RPC: https://rpc.hyperliquid-testnet.xyz/evm

## Robinhood Chain testnet (chain id 46630)

| Contract | Address |
|---|---|
| StockVault | 0x34E38c7Fb5900D63Ac45b1C662f17F1813944425 |
| OracleGuardHook | 0x34CC1dA5bdA31D5f981Cbf911873768153cD00c0 |
| SwapHelper | 0x15B3Cf6798A782a728478658cECf4162a586d569 |
| MockFeed (TSLA price, pushed by backend) | 0xE53F86e9d4857ae701687e211189F39a56CCe5E2 |
| MockMorpho (USDG yield vault stand-in) | 0x801FcE575334627457e6AB7fC2518d458E307cFa |
| USDG | 0x7E955252E15c84f5768B83c41a71F9eba181802F |
| TSLA | 0xC9f9c86933092BbbfFF3CCb4b105A4A94bf3Bd4E |
| Uniswap v4 PoolManager | 0x8366a39cc670b4001a1121b8f6a443a643e40951 |

RPC: https://rpc.testnet.chain.robinhood.com

Pool: USDG / TSLA, fee 0.3%, tick spacing 60, hook = OracleGuardHook, started at the oracle price (250).

## Roles

- Wallet A (demo user, also the builder-code address): 0x0011D6E1FD8a043B9e4965F058e2d00901a383e7
- Wallet B (deployer, owner, operator, HyperCore trading account): 0x4C4d634DDE85EfcA9F498f7eF4F00A10565d8f06

## What is mocked on testnet

- MockFeed: Chainlink's stock price feeds exist only on Robinhood mainnet, so the backend pushes the TSLA price.
- MockMorpho: stand-in for a real Morpho USDG vault.

## Verified live flows

- Hub: deposit, deployToCore, return from HyperCore, acknowledgeCoreReturn, withdraw, yield credit and claim, exitAll.
- Spoke: deposit TSLA, sell through the real Uniswap v4 pool, park in MockMorpho, unpark, buy back, recognize and credit yield, claim, withdraw.
- Guard: a swap is blocked when the oracle is far from the pool price.