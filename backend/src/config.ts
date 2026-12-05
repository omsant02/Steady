// Settings read lazily, so .env is already loaded when they are used.

// Share of the hub's USDC principal that may be moved to HyperCore.
// The rest stays in the hub so users can always exit.
export function hubDeployPct(): number {
  const n = Number(process.env.HUB_DEPLOY_PCT ?? 70);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 70;
}