import "dotenv/config";
import { getCarryHealth } from "../hyperliquid/hl.js";
import { getRealPositions } from "../hyperliquid/positions.js";
import { currentUser } from "../agent/state.js";
import { getFundSplit } from "../chain/robinhood.js";
import { hubDeployPct } from "../config.js";
import {
  getCarryPlan,
  hubInvestRoomUsd,
  minCarryOpenUsd,
} from "../agent/capacity.js";

// Read-only: prints the inputs and the result of the carry plan the agent receives.
const user = currentUser() as `0x${string}`;
const split = await getFundSplit(user);
const investablePct = (split.hubSharePct * hubDeployPct()) / 100;
const positions = await getRealPositions();
const roomUsd = await hubInvestRoomUsd(
  split.totalUsd,
  investablePct,
  positions.investedUsd,
);
const health = await getCarryHealth();
const minOpenUsd = await minCarryOpenUsd(health).catch((e) => String(e));
const plan = await getCarryPlan(roomUsd, split.totalUsd, positions.carryUsd);

console.log(
  JSON.stringify(
    {
      totalUsd: split.totalUsd,
      investablePct,
      investedUsd: positions.investedUsd,
      carryUsd: positions.carryUsd,
      roomUsd,
      health,
      minOpenUsd,
      plan,
    },
    null,
    2,
  ),
);