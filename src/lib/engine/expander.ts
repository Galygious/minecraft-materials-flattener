import type {
  ExpansionIssue,
  ExpansionOptions,
  ExpansionResult,
  ExpansionTraceNode,
  FlatResultEntry,
  NormalizedInputItem,
  NormalizedRecipe,
  RecipeCandidateSummary,
  VersionData,
} from "../types";
import {
  getDisplayNameForKey,
  getKeyKind,
  getRawBucketKeyForItem,
  getRepresentativeItemForKey,
  isRawItem,
  isRawTagBucket,
  toTagKey,
} from "./rawRules";

interface InternalExpansion {
  flat: Map<string, FlatResultEntry>;
  issues: ExpansionIssue[];
  trace: ExpansionTraceNode;
  totalRawUnits: number;
  unresolvedCount: number;
}

interface ExpandState {
  memo: Map<string, InternalExpansion>;
  active: Set<string>;
  options: ExpansionOptions;
}

interface CandidateEvaluation extends InternalExpansion {
  recipeId: string;
  station: NormalizedRecipe["station"];
}

const stationRank: Record<NormalizedRecipe["station"], number> = {
  crafting: 0,
  smelting: 1,
  blasting: 1,
  smoking: 1,
  campfire: 1,
  other: 2,
  special: 3,
  stonecutting: 99,
};

function emptyFlat() {
  return new Map<string, FlatResultEntry>();
}

function cloneTraceNode(node: ExpansionTraceNode): ExpansionTraceNode {
  return {
    ...node,
    warnings: [...node.warnings],
    alternatives: node.alternatives.map((alternative) => ({ ...alternative })),
    children: node.children.map((child) => ({
      ...child,
      node: cloneTraceNode(child.node),
    })),
  };
}

function cloneInternalExpansion(value: InternalExpansion): InternalExpansion {
  return {
    flat: new Map(
      [...value.flat.entries()].map(([key, entry]) => [key, { ...entry }]),
    ),
    issues: value.issues.map((issue) => ({ ...issue })),
    trace: cloneTraceNode(value.trace),
    totalRawUnits: value.totalRawUnits,
    unresolvedCount: value.unresolvedCount,
  };
}

function createFlatEntry(
  key: string,
  quantity: number,
  data: VersionData,
  sourceTagId?: string,
): FlatResultEntry {
  return {
    id: key,
    quantity,
    displayName: getDisplayNameForKey(key, data),
    kind: getKeyKind(key),
    sourceTagId,
    representativeItemId: getRepresentativeItemForKey(key, data),
  };
}

function mergeFlatEntries(
  target: Map<string, FlatResultEntry>,
  source: Map<string, FlatResultEntry>,
) {
  for (const [key, entry] of source.entries()) {
    const existing = target.get(key);
    if (existing) {
      existing.quantity += entry.quantity;
      continue;
    }
    target.set(key, { ...entry });
  }
}

function mergeIssues(target: ExpansionIssue[], source: ExpansionIssue[]) {
  for (const issue of source) {
    if (
      !target.some(
        (candidate) => candidate.key === issue.key && candidate.message === issue.message,
      )
    ) {
      target.push({ ...issue });
    }
  }
}

function totalRawUnits(flat: Map<string, FlatResultEntry>) {
  return [...flat.values()].reduce((sum, entry) => sum + entry.quantity, 0);
}

function flatSignature(flat: Map<string, FlatResultEntry>) {
  return [...flat.values()]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((entry) => `${entry.id}:${entry.quantity}`)
    .join("|");
}

function compareCandidates(left: CandidateEvaluation, right: CandidateEvaluation) {
  if (left.unresolvedCount !== right.unresolvedCount) {
    return left.unresolvedCount - right.unresolvedCount;
  }

  if (stationRank[left.station] !== stationRank[right.station]) {
    return stationRank[left.station] - stationRank[right.station];
  }

  if (left.totalRawUnits !== right.totalRawUnits) {
    return left.totalRawUnits - right.totalRawUnits;
  }

  return left.recipeId.localeCompare(right.recipeId);
}

function summarizeCandidate(
  candidate: CandidateEvaluation,
  selected: boolean,
): RecipeCandidateSummary {
  return {
    recipeId: candidate.recipeId,
    station: candidate.station,
    unresolvedCount: candidate.unresolvedCount,
    totalRawUnits: candidate.totalRawUnits,
    selected,
  };
}

function unknownItemExpansion(
  itemId: string,
  quantity: number,
  data: VersionData,
): InternalExpansion {
  const issue = {
    key: itemId,
    message: `Unknown item id: ${itemId}`,
  };

  return {
    flat: emptyFlat(),
    issues: [issue],
    trace: {
      key: itemId,
      displayName: getDisplayNameForKey(itemId, data),
      requested: quantity,
      raw: false,
      kind: "item",
      warnings: [issue.message],
      alternatives: [],
      children: [],
    },
    totalRawUnits: 0,
    unresolvedCount: 1,
  };
}

function cycleExpansion(
  itemId: string,
  quantity: number,
  data: VersionData,
): InternalExpansion {
  const issue = {
    key: itemId,
    message: `Cycle detected while expanding ${getDisplayNameForKey(itemId, data)}.`,
  };

  return {
    flat: emptyFlat(),
    issues: [issue],
    trace: {
      key: itemId,
      displayName: getDisplayNameForKey(itemId, data),
      requested: quantity,
      raw: false,
      kind: "item",
      warnings: [issue.message],
      alternatives: [],
      children: [],
    },
    totalRawUnits: 0,
    unresolvedCount: 1,
  };
}

function expandItem(
  itemId: string,
  quantity: number,
  data: VersionData,
  state: ExpandState,
  ambiguous = false,
): InternalExpansion {
  const memoKey = `item:${itemId}:${quantity}:${ambiguous ? 1 : 0}`;
  const cached = state.memo.get(memoKey);
  if (cached) {
    return cloneInternalExpansion(cached);
  }

  const activeKey = `item:${itemId}`;
  if (state.active.has(activeKey)) {
    const result = cycleExpansion(itemId, quantity, data);
    state.memo.set(memoKey, cloneInternalExpansion(result));
    return result;
  }

  if (!data.items[itemId] && !data.names[itemId] && !(itemId in data.recipesByOutput)) {
    const result = unknownItemExpansion(itemId, quantity, data);
    state.memo.set(memoKey, cloneInternalExpansion(result));
    return result;
  }

  if (isRawItem(itemId, data)) {
    const rawKey = ambiguous ? getRawBucketKeyForItem(itemId, data) ?? itemId : itemId;
    const flat = new Map<string, FlatResultEntry>();
    flat.set(rawKey, createFlatEntry(rawKey, quantity, data));
    const result: InternalExpansion = {
      flat,
      issues: [],
      trace: {
        key: itemId,
        displayName: getDisplayNameForKey(itemId, data),
        requested: quantity,
        raw: true,
        kind: "item",
        warnings: [],
        alternatives: [],
        children: [],
      },
      totalRawUnits: quantity,
      unresolvedCount: 0,
    };
    state.memo.set(memoKey, cloneInternalExpansion(result));
    return result;
  }

  const candidateRecipes = (data.recipesByOutput[itemId] ?? []).filter(
    (recipe) => recipe.station !== "stonecutting" && recipe.station !== "special",
  );

  if (candidateRecipes.length === 0) {
    const issue = {
      key: itemId,
      message: `No supported non-stonecutter recipe was found for ${getDisplayNameForKey(itemId, data)}.`,
    };
    const result: InternalExpansion = {
      flat: emptyFlat(),
      issues: [issue],
      trace: {
        key: itemId,
        displayName: getDisplayNameForKey(itemId, data),
        requested: quantity,
        raw: false,
        kind: "item",
        warnings: [issue.message],
        alternatives: [],
        children: [],
      },
      totalRawUnits: 0,
      unresolvedCount: 1,
    };
    state.memo.set(memoKey, cloneInternalExpansion(result));
    return result;
  }

  state.active.add(activeKey);
  const evaluations: CandidateEvaluation[] = [];

  for (const recipe of candidateRecipes) {
    const craftsRequired = Math.ceil(quantity / recipe.output.count);
    const flat = emptyFlat();
    const issues: ExpansionIssue[] = [];
    const children: ExpansionTraceNode["children"] = [];
    let unresolvedCount = 0;

    for (const ingredient of recipe.ingredients) {
      const ingredientQuantity = ingredient.count * craftsRequired;
      const childExpansion =
        ingredient.kind === "item"
          ? expandItem(ingredient.id, ingredientQuantity, data, state, false)
          : expandTag(ingredient.id, ingredientQuantity, data, state);

      mergeFlatEntries(flat, childExpansion.flat);
      mergeIssues(issues, childExpansion.issues);
      unresolvedCount += childExpansion.unresolvedCount;
      children.push({
        ingredientKey:
          ingredient.kind === "tag" ? toTagKey(ingredient.id) : ingredient.id,
        ingredientDisplayName:
          ingredient.kind === "tag"
            ? getDisplayNameForKey(toTagKey(ingredient.id), data)
            : getDisplayNameForKey(ingredient.id, data),
        required: ingredientQuantity,
        node: childExpansion.trace,
      });
    }

    evaluations.push({
      flat,
      issues,
      totalRawUnits: totalRawUnits(flat),
      unresolvedCount,
      recipeId: recipe.id,
      station: recipe.station,
      trace: {
        key: itemId,
        displayName: getDisplayNameForKey(itemId, data),
        requested: quantity,
        raw: unresolvedCount === 0,
        kind: "item",
        chosenRecipeId: recipe.id,
        chosenStation: recipe.station,
        warnings: [],
        alternatives: [],
        children,
      },
    });
  }

  state.active.delete(activeKey);
  evaluations.sort(compareCandidates);
  const best = evaluations[0];

  const result: InternalExpansion = {
    flat: best.flat,
    issues: best.issues,
    totalRawUnits: best.totalRawUnits,
    unresolvedCount: best.unresolvedCount,
    trace: {
      ...best.trace,
      alternatives: evaluations.map((candidate) =>
        summarizeCandidate(candidate, candidate.recipeId === best.recipeId),
      ),
      warnings:
        best.unresolvedCount > 0
          ? [
              `Best route for ${getDisplayNameForKey(itemId, data)} still leaves ${best.unresolvedCount} unresolved segment(s).`,
            ]
          : [],
    },
  };

  state.memo.set(memoKey, cloneInternalExpansion(result));
  return cloneInternalExpansion(result);
}

function expandTag(
  tagId: string,
  quantity: number,
  data: VersionData,
  state: ExpandState,
): InternalExpansion {
  const memoKey = `tag:${tagId}:${quantity}`;
  const cached = state.memo.get(memoKey);
  if (cached) {
    return cloneInternalExpansion(cached);
  }

  const tagKey = toTagKey(tagId);
  const displayName = getDisplayNameForKey(tagKey, data);

  if (isRawTagBucket(tagId, data)) {
    const matchingBucket = data.rawRules.rawTagBuckets.find((bucket) => bucket.tagId === tagId);
    const bucketKey = matchingBucket?.groupKey ?? tagKey;
    const flat = new Map<string, FlatResultEntry>();
    flat.set(bucketKey, createFlatEntry(bucketKey, quantity, data, tagId));
    const result: InternalExpansion = {
      flat,
      issues: [],
      trace: {
        key: bucketKey,
        displayName: getDisplayNameForKey(bucketKey, data),
        requested: quantity,
        raw: true,
        kind: getKeyKind(bucketKey),
        warnings: [],
        alternatives: [],
        children: [],
      },
      totalRawUnits: quantity,
      unresolvedCount: 0,
    };
    state.memo.set(memoKey, cloneInternalExpansion(result));
    return result;
  }

  const tagMembers = [...(data.tags[tagId] ?? [])].sort();
  if (tagMembers.length === 0) {
    const issue = {
      key: tagKey,
      message: `Unknown or empty item tag: ${tagId}`,
    };
    const result: InternalExpansion = {
      flat: emptyFlat(),
      issues: [issue],
      trace: {
        key: tagKey,
        displayName,
        requested: quantity,
        raw: false,
        kind: "tag",
        warnings: [issue.message],
        alternatives: [],
        children: [],
      },
      totalRawUnits: 0,
      unresolvedCount: 1,
    };
    state.memo.set(memoKey, cloneInternalExpansion(result));
    return result;
  }

  const preferredMember = state.options.tagPreferences?.[tagId];
  if (preferredMember && tagMembers.includes(preferredMember)) {
    const preferred = expandItem(preferredMember, quantity, data, state, false);
    const result: InternalExpansion = {
      ...preferred,
      trace: {
        key: tagKey,
        displayName,
        requested: quantity,
        raw: preferred.unresolvedCount === 0,
        kind: "tag",
        warnings: [`Resolved with preferred item ${getDisplayNameForKey(preferredMember, data)}.`],
        alternatives: [],
        children: [
          {
            ingredientKey: preferredMember,
            ingredientDisplayName: getDisplayNameForKey(preferredMember, data),
            required: quantity,
            node: preferred.trace,
          },
        ],
      },
    };
    state.memo.set(memoKey, cloneInternalExpansion(result));
    return result;
  }

  const expansions = tagMembers.map((member) => ({
    member,
    expansion: expandItem(member, quantity, data, state, true),
  }));

  const ranked = [...expansions].sort((left, right) => {
    const leftCandidate: CandidateEvaluation = {
      ...left.expansion,
      recipeId: left.member,
      station: left.expansion.trace.chosenStation ?? "other",
    };
    const rightCandidate: CandidateEvaluation = {
      ...right.expansion,
      recipeId: right.member,
      station: right.expansion.trace.chosenStation ?? "other",
    };
    return compareCandidates(leftCandidate, rightCandidate);
  });

  const best = ranked[0];
  const bestCandidate: CandidateEvaluation = {
    ...best.expansion,
    recipeId: best.member,
    station: best.expansion.trace.chosenStation ?? "other",
  };

  const topTier = ranked.filter((entry) => {
    const candidate: CandidateEvaluation = {
      ...entry.expansion,
      recipeId: entry.member,
      station: entry.expansion.trace.chosenStation ?? "other",
    };
    return compareCandidates(candidate, bestCandidate) === 0;
  });

  const signatures = new Set(topTier.map((entry) => flatSignature(entry.expansion.flat)));

  if (signatures.size === 1) {
    const result: InternalExpansion = {
      flat: best.expansion.flat,
      issues: best.expansion.issues,
      totalRawUnits: best.expansion.totalRawUnits,
      unresolvedCount: best.expansion.unresolvedCount,
      trace: {
        key: tagKey,
        displayName,
        requested: quantity,
        raw: best.expansion.unresolvedCount === 0,
        kind: "tag",
        warnings:
          topTier.length > 1
            ? [`Resolved ${displayName} generically across ${topTier.length} equivalent options.`]
            : [],
        alternatives: topTier.map((entry) => ({
          recipeId: entry.member,
          station: entry.expansion.trace.chosenStation ?? "other",
          unresolvedCount: entry.expansion.unresolvedCount,
          totalRawUnits: entry.expansion.totalRawUnits,
          selected: entry.member === best.member,
        })),
        children: [
          {
            ingredientKey: best.member,
            ingredientDisplayName: getDisplayNameForKey(best.member, data),
            required: quantity,
            node: best.expansion.trace,
          },
        ],
      },
    };
    state.memo.set(memoKey, cloneInternalExpansion(result));
    return result;
  }

  const ambiguousIssue = {
    key: tagKey,
    message:
      `${displayName} has multiple equally good raw resolutions. ` +
      "Set a tag preference to choose a concrete item.",
  };
  const ambiguousFlat = new Map<string, FlatResultEntry>();
  ambiguousFlat.set(tagKey, createFlatEntry(tagKey, quantity, data, tagId));

  const result: InternalExpansion = {
    flat: ambiguousFlat,
    issues: [ambiguousIssue],
    totalRawUnits: quantity,
    unresolvedCount: 1,
    trace: {
      key: tagKey,
      displayName,
      requested: quantity,
      raw: false,
      kind: "tag",
      warnings: [ambiguousIssue.message],
      alternatives: topTier.map((entry) => ({
        recipeId: entry.member,
        station: entry.expansion.trace.chosenStation ?? "other",
        unresolvedCount: entry.expansion.unresolvedCount,
        totalRawUnits: entry.expansion.totalRawUnits,
        selected: entry.member === best.member,
      })),
      children: topTier.map((entry) => ({
        ingredientKey: entry.member,
        ingredientDisplayName: getDisplayNameForKey(entry.member, data),
        required: quantity,
        node: entry.expansion.trace,
      })),
    },
  };

  state.memo.set(memoKey, cloneInternalExpansion(result));
  return result;
}

export function expandMaterials(
  items: NormalizedInputItem[],
  data: VersionData,
  options: ExpansionOptions = {},
): ExpansionResult {
  const state: ExpandState = {
    memo: new Map(),
    active: new Set(),
    options,
  };

  const flat = emptyFlat();
  const issues: ExpansionIssue[] = [];
  const rootChildren: ExpansionTraceNode["children"] = [];

  for (const item of items) {
    const expanded = expandItem(item.id, item.quantity, data, state, false);
    mergeFlatEntries(flat, expanded.flat);
    mergeIssues(issues, expanded.issues);
    rootChildren.push({
      ingredientKey: item.id,
      ingredientDisplayName: getDisplayNameForKey(item.id, data),
      required: item.quantity,
      node: expanded.trace,
    });
  }

  return {
    flat: [...flat.values()].sort((left, right) => {
      if (right.quantity !== left.quantity) {
        return right.quantity - left.quantity;
      }
      return left.displayName.localeCompare(right.displayName);
    }),
    issues: issues.sort((left, right) => left.key.localeCompare(right.key)),
    trace: {
      key: "planner:root",
      displayName: "Requested Materials",
      requested: items.reduce((sum, item) => sum + item.quantity, 0),
      raw: issues.length === 0,
      kind: "group",
      warnings: [],
      alternatives: [],
      children: rootChildren,
    },
  };
}
