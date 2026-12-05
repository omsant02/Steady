import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir =
  process.env.DATA_DIR ?? fileURLToPath(new URL("../../data", import.meta.url));
const file = path.join(dir, "settlement.json");

export type Settlement = {
  baselineUsd: number | null; // account value that does not belong to the hub
  lastSettleMs: number; // yield weights count from here
  totalSettledUsd: number;
  history: { time: string; usd: number }[];
};

const EMPTY: Settlement = {
  baselineUsd: null,
  lastSettleMs: 0,
  totalSettledUsd: 0,
  history: [],
};

export async function loadSettlement(): Promise<Settlement> {
  try {
    return { ...EMPTY, ...JSON.parse(await readFile(file, "utf8")) };
  } catch {
    return { ...EMPTY, history: [] };
  }
}

export async function saveSettlement(s: Settlement) {
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(s, null, 2));
}