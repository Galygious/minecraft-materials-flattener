import type { FlatResultEntry, PackSummary, VersionData } from "../types";
import { getStackSizeForKey } from "./rawRules";

export interface PackingRow extends PackSummary {
  id: string;
  displayName: string;
  quantity: number;
}

export interface AggregatePackingSummary {
  totalStacks: number;
  totalShulkers: number;
  totalChestSlots: number;
  totalChests: number;
  totalDoubleChests: number;
  inventorySlots: number;
  inventoriesNeeded: number;
}

export function summarizeEntryPacking(
  entry: FlatResultEntry,
  data: VersionData,
): PackingRow {
  const stackSize = getStackSizeForKey(entry.id, data);
  const stacks = Math.ceil(entry.quantity / stackSize);

  return {
    id: entry.id,
    displayName: entry.displayName,
    quantity: entry.quantity,
    stackSize,
    stacks,
    shulkers: Math.ceil(stacks / 27),
    chests: Math.ceil(stacks / 27),
    doubleChests: Math.ceil(stacks / 54),
  };
}

export function summarizeAggregatePacking(
  entries: FlatResultEntry[],
  data: VersionData,
  inventorySlots: number,
): AggregatePackingSummary {
  const totalStacks = entries.reduce(
    (sum, entry) => sum + Math.ceil(entry.quantity / getStackSizeForKey(entry.id, data)),
    0,
  );

  return {
    totalStacks,
    totalShulkers: entries.reduce(
      (sum, entry) => sum + summarizeEntryPacking(entry, data).shulkers,
      0,
    ),
    totalChestSlots: totalStacks,
    totalChests: Math.ceil(totalStacks / 27),
    totalDoubleChests: Math.ceil(totalStacks / 54),
    inventorySlots,
    inventoriesNeeded: Math.ceil(totalStacks / inventorySlots),
  };
}
