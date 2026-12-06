import { parseAbi } from "viem";

// HyperEVM testnet (998)
export const HUB_VAULT = "0x85Bae011d90B1563B3627Cfb6Aa090075DC4D827" as const;
export const USDC = "0x2B3370eE501B4a559b57D449569354196457D8Ab" as const;
export const USDC_DECIMALS = 6;

// Robinhood Chain testnet (46630)
export const RH_VAULT = "0x34E38c7Fb5900D63Ac45b1C662f17F1813944425" as const;
export const STOCK_DECIMALS = 18;

export const STOCK_TOKENS = {
  TSLA: "0xC9f9c86933092BbbfFF3CCb4b105A4A94bf3Bd4E",
  AMZN: "0x5884aD2f920c162CFBbACc88C9C51AA75eC09E02",
  AMD: "0x71178BAc73cBeb415514eB542a8995b82669778d",
  NFLX: "0x3b8262A63d25f0477c4DDE23F83cfe22Cb768C93",
  PLTR: "0x1FBE1a0e43594b3455993B5dE5Fd0A7A266298d0",
} as const;

export type StockSymbol = keyof typeof STOCK_TOKENS;

// The monthly auto-invest runs once every 30 days.
export const SIP_INTERVAL_SEC = 30 * 24 * 60 * 60;

export const erc20Abi = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

export const hubAbi = parseAbi([
  "function deposit(uint256 amount, uint8 tier)",
  "function withdraw(uint256 amount)",
  "function exitAll()",
  "function claimYield()",
  "function setGoal(uint64 date)",
  "function setSip(uint256 amount, uint32 interval, uint8 tier)",
  "function cancelSip()",
  "function updateRiskTier(uint8 tier)",
  "error ZeroAmount()",
  "error InsufficientPrincipal()",
  "error FundsDeployed()",
  "error GoalInPast()",
  "error GoalCannotMoveEarlier()",
  "error SipIntervalTooShort()",
  "error NothingToClaim()",
]);

export const stockVaultAbi = parseAbi([
  "function deposit(address token, uint256 amount, uint8 tier)",
  "function withdraw(address token, uint256 amount)",
  "function claimYield(address token)",
]);

// matches RiskTier { Conservative=0, Balanced=1, Aggressive=2 }
export const TIER_INDEX = {
  conservative: 0,
  balanced: 1,
  aggressive: 2,
} as const;