import type { ExportRow, FlatResultEntry, VersionData } from "./types";
import { summarizeEntryPacking } from "./engine/packing";

function csvEscape(value: string | number) {
  const text = String(value);
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, "\"\"")}"`;
  }
  return text;
}

export function buildExportRows(
  entries: FlatResultEntry[],
  data: VersionData,
): ExportRow[] {
  return entries.map((entry) => {
    const packing = summarizeEntryPacking(entry, data);
    return {
      id: entry.id,
      displayName: entry.displayName,
      quantity: entry.quantity,
      stackSize: packing.stackSize,
      stacks: packing.stacks,
      shulkers: packing.shulkers,
    };
  });
}

export function exportResultsAsJson(entries: FlatResultEntry[], data: VersionData) {
  return `${JSON.stringify(buildExportRows(entries, data), null, 2)}\n`;
}

export function exportResultsAsCsv(entries: FlatResultEntry[], data: VersionData) {
  const rows = buildExportRows(entries, data);
  const header = ["displayName", "id", "quantity", "stackSize", "stacks", "shulkers"];
  const lines = [
    header.join(","),
    ...rows.map((row) =>
      [
        csvEscape(row.displayName),
        csvEscape(row.id),
        row.quantity,
        row.stackSize,
        row.stacks,
        row.shulkers,
      ].join(","),
    ),
  ];
  return `${lines.join("\n")}\n`;
}

export function exportResultsAsText(entries: FlatResultEntry[], data: VersionData) {
  return `${buildExportRows(entries, data)
    .map(
      (row) =>
        `${row.displayName} (${row.id}): ${row.quantity} ` +
        `[${row.stacks} stack(s), ${row.shulkers} shulker(s)]`,
    )
    .join("\n")}\n`;
}
