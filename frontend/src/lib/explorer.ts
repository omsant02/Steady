import { robinhoodTestnet } from "@/lib/chains";

type WithExplorer = { blockExplorers?: { default?: { url?: string } } };

function base(): string | null {
  const url = (robinhoodTestnet as unknown as WithExplorer).blockExplorers?.default?.url;
  return url ? url.replace(/\/$/, "") : null;
}

export function rhTxUrl(hash: string): string | null {
  const b = base();
  return b ? `${b}/tx/${hash}` : null;
}

export function rhAddressUrl(address: string): string | null {
  const b = base();
  return b ? `${b}/address/${address}` : null;
}