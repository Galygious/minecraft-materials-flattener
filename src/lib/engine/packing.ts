import type { FlatResultEntry, PackSummary, VersionData } from "../types";
import { getStackSizeForKey } from "./rawRules";

export type CollationMode = "stacks" | "shulkers" | "chests" | "doubleChests";

export interface CollatedQuantity {
  mode: CollationMode;
  fullContainers: number;
  remainderStacks: number;
  remainderItems: number;
  display: string;
}

export interface PackingRow extends PackSummary {
  id: string;
  displayName: string;
  quantity: number;
  fullStacks: number;
  remainderItems: number;
  collations: Record<CollationMode, CollatedQuantity>;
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

const slotsPerCollation: Record<CollationMode, number> = {
  stacks: 1,
  shulkers: 27,
  chests: 27,
  doubleChests: 54,
};

const collationLabels: Record<CollationMode, string> = {
  stacks: "stack",
  shulkers: "shulker",
  chests: "chest",
  doubleChests: "double chest",
};

function pluralize(count: number, singular: string) {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

function compactParts(parts: string[]) {
  return parts.filter((part) => part.length > 0).join(" + ");
}

export function formatCollatedQuantity(
  quantity: number,
  stackSize: number,
  mode: CollationMode,
): CollatedQuantity {
  const fullStacks = Math.floor(quantity / stackSize);
  const remainderItems = quantity % stackSize;
  const slots = slotsPerCollation[mode];
  const fullContainers = Math.floor(fullStacks / slots);
  const remainderStacks = fullStacks % slots;

  if (mode === "stacks") {
    return {
      mode,
      fullContainers: fullStacks,
      remainderStacks: 0,
      remainderItems,
      display:
        compactParts([
          fullStacks > 0 ? pluralize(fullStacks, "stack") : "",
          remainderItems > 0 ? `${remainderItems}` : "",
        ]) || "0",
    };
  }

  return {
    mode,
    fullContainers,
    remainderStacks,
    remainderItems,
    display:
      compactParts([
        fullContainers > 0 ? pluralize(fullContainers, collationLabels[mode]) : "",
        remainderStacks > 0 ? pluralize(remainderStacks, "stack") : "",
        remainderItems > 0 ? `${remainderItems}` : "",
      ]) || "0",
  };
}

export function summarizeEntryPacking(
  entry: FlatResultEntry,
  data: VersionData,
): PackingRow {
  const stackSize = getStackSizeForKey(entry.id, data);
  const fullStacks = Math.floor(entry.quantity / stackSize);
  const remainderItems = entry.quantity % stackSize;
  const stacks = Math.ceil(entry.quantity / stackSize);

  return {
    id: entry.id,
    displayName: entry.displayName,
    quantity: entry.quantity,
    stackSize,
    stacks,
    fullStacks,
    remainderItems,
    shulkers: Math.ceil(stacks / 27),
    chests: Math.ceil(stacks / 27),
    doubleChests: Math.ceil(stacks / 54),
    collations: {
      stacks: formatCollatedQuantity(entry.quantity, stackSize, "stacks"),
      shulkers: formatCollatedQuantity(entry.quantity, stackSize, "shulkers"),
      chests: formatCollatedQuantity(entry.quantity, stackSize, "chests"),
      doubleChests: formatCollatedQuantity(entry.quantity, stackSize, "doubleChests"),
    },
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
