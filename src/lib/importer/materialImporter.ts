import type {
  ImportIssue,
  NormalizedInputItem,
  ParsedInput,
} from "../types";

function addQuantity(
  accumulator: Map<string, number>,
  itemId: string,
  quantity: number,
) {
  accumulator.set(itemId, (accumulator.get(itemId) ?? 0) + quantity);
}

function normalizeItemId(raw: unknown) {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return undefined;
  }
  return raw.includes(":") ? raw.trim() : `minecraft:${raw.trim()}`;
}

function normalizeQuantity(raw: unknown) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw;
  }

  if (typeof raw === "string") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return undefined;
}

function finalizeItems(accumulator: Map<string, number>): NormalizedInputItem[] {
  return [...accumulator.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([id, quantity]) => ({
      id,
      quantity,
    }));
}

function parseWorkspaceSchema(
  entries: unknown[],
  issues: ImportIssue[],
): NormalizedInputItem[] | null {
  const accumulator = new Map<string, number>();
  let matchedEntries = 0;

  entries.forEach((entry, index) => {
    if (!entry || typeof entry !== "object") {
      return;
    }

    const record = entry as Record<string, unknown>;
    if (!("RawItem" in record) && !("TotalEstimate" in record)) {
      return;
    }

    matchedEntries += 1;
    const itemId = normalizeItemId(record.RawItem);
    const quantity =
      normalizeQuantity(record.TotalEstimate) ??
      normalizeQuantity(
        Array.isArray(record.Results) &&
          record.Results.length > 0 &&
          record.Results[0] &&
          typeof record.Results[0] === "object"
          ? (record.Results[0] as Record<string, unknown>).ResultTotal
          : undefined,
      );

    if (!itemId || !quantity) {
      issues.push({
        path: `$[${index}]`,
        message: "Workspace entry must include a valid RawItem and TotalEstimate.",
      });
      return;
    }

    addQuantity(accumulator, itemId, quantity);
  });

  if (matchedEntries === 0) {
    return null;
  }

  return finalizeItems(accumulator);
}

function parseGenericArray(entries: unknown[], issues: ImportIssue[]) {
  const accumulator = new Map<string, number>();

  entries.forEach((entry, index) => {
    if (typeof entry === "string") {
      const itemId = normalizeItemId(entry);
      if (!itemId) {
        issues.push({
          path: `$[${index}]`,
          message: "String items must contain a Minecraft item id.",
        });
        return;
      }
      addQuantity(accumulator, itemId, 1);
      return;
    }

    if (!entry || typeof entry !== "object") {
      issues.push({
        path: `$[${index}]`,
        message: "Each array entry must be a string or object.",
      });
      return;
    }

    const record = entry as Record<string, unknown>;
    const itemId = normalizeItemId(
      record.id ??
        record.itemId ??
        record.item ??
        record.name ??
        record.ResultItem ??
        record.RawItem,
    );
    const quantity = normalizeQuantity(
      record.quantity ??
        record.count ??
        record.amount ??
        record.total ??
        record.TotalEstimate ??
        record.ResultTotal,
    );

    if (!itemId || !quantity) {
      issues.push({
        path: `$[${index}]`,
        message:
          "Object entries must include an item id field and a positive quantity field.",
      });
      return;
    }

    addQuantity(accumulator, itemId, quantity);
  });

  return finalizeItems(accumulator);
}

function parseItemMap(input: Record<string, unknown>, issues: ImportIssue[]) {
  const accumulator = new Map<string, number>();

  for (const [key, value] of Object.entries(input)) {
    if (key === "items" || key === "materials") {
      continue;
    }
    const itemId = normalizeItemId(key);
    const quantity = normalizeQuantity(value);
    if (!itemId || !quantity) {
      issues.push({
        path: `$.${key}`,
        message: "Object maps must use item ids as keys with positive numeric values.",
      });
      continue;
    }
    addQuantity(accumulator, itemId, quantity);
  }

  return finalizeItems(accumulator);
}

export function parseMaterialInput(rawText: string): ParsedInput {
  let parsed: unknown;
  const issues: ImportIssue[] = [];

  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    return {
      items: [],
      issues: [
        {
          message:
            error instanceof Error ? error.message : "The provided text is not valid JSON.",
        },
      ],
      schemaLabel: "invalid-json",
      normalizedPreview: "[]",
    };
  }

  let items: NormalizedInputItem[] = [];
  let schemaLabel = "generic-array";

  if (Array.isArray(parsed)) {
    const workspaceItems = parseWorkspaceSchema(parsed, issues);
    if (workspaceItems) {
      items = workspaceItems;
      schemaLabel = "workspace-raw-item-list";
    } else {
      items = parseGenericArray(parsed, issues);
      schemaLabel = "generic-array";
    }
  } else if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.items)) {
      items = parseGenericArray(record.items, issues);
      schemaLabel = "items-array";
    } else if (Array.isArray(record.materials)) {
      items = parseGenericArray(record.materials, issues);
      schemaLabel = "materials-array";
    } else {
      items = parseItemMap(record, issues);
      schemaLabel = "item-map";
    }
  } else {
    issues.push({
      message: "The input JSON must be an array or an object.",
    });
  }

  return {
    items,
    issues,
    schemaLabel,
    normalizedPreview: `${JSON.stringify(items, null, 2)}\n`,
  };
}
