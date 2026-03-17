export type MaterialRefKind = "item" | "tag";

export interface MaterialRef {
  kind: MaterialRefKind;
  id: string;
  count: number;
}

export interface NormalizedRecipe {
  id: string;
  output: {
    id: string;
    count: number;
  };
  ingredients: MaterialRef[];
  recipeType: string;
  station:
    | "crafting"
    | "smelting"
    | "blasting"
    | "smoking"
    | "campfire"
    | "special"
    | "stonecutting"
    | "other";
  sourcePath: string;
  group?: string;
  category?: string;
}

export interface GeneratedItemRecord {
  id: string;
  displayName: string;
  stackSize: number;
  texturePath?: string;
}

export interface TagDisplayOverride {
  displayName: string;
  representativeItem?: string;
}

export interface RawTagBucketRule extends TagDisplayOverride {
  tagId: string;
  groupKey: string;
}

export interface RawRulesConfig {
  rawOverrides: string[];
  nonRawOverrides: string[];
  rawTagBuckets: RawTagBucketRule[];
  tagDisplayOverrides: Record<string, TagDisplayOverride>;
}

export interface VersionManifestEntry {
  id: string;
  label: string;
}

export interface VersionData {
  version: string;
  items: Record<string, GeneratedItemRecord>;
  recipes: NormalizedRecipe[];
  recipesByOutput: Record<string, NormalizedRecipe[]>;
  stackSizes: Record<string, number>;
  tags: Record<string, string[]>;
  names: Record<string, string>;
  textureManifest: Record<string, string>;
  rawRules: RawRulesConfig;
}

export interface NormalizedInputItem {
  id: string;
  quantity: number;
  sourceLabel?: string;
}

export interface ImportIssue {
  message: string;
  path?: string;
}

export interface ParsedInput {
  items: NormalizedInputItem[];
  issues: ImportIssue[];
  schemaLabel: string;
  normalizedPreview: string;
}

export interface FlatResultEntry {
  id: string;
  quantity: number;
  displayName: string;
  kind: "item" | "tag" | "group";
  sourceTagId?: string;
  representativeItemId?: string;
}

export interface RecipeCandidateSummary {
  recipeId: string;
  station: NormalizedRecipe["station"];
  unresolvedCount: number;
  totalRawUnits: number;
  selected: boolean;
}

export interface ExpansionTraceNode {
  key: string;
  displayName: string;
  requested: number;
  raw: boolean;
  kind: "item" | "tag" | "group";
  chosenRecipeId?: string;
  chosenStation?: NormalizedRecipe["station"];
  warnings: string[];
  alternatives: RecipeCandidateSummary[];
  children: Array<{
    ingredientKey: string;
    ingredientDisplayName: string;
    required: number;
    node: ExpansionTraceNode;
  }>;
}

export interface ExpansionIssue {
  key: string;
  message: string;
}

export interface ExpansionResult {
  flat: FlatResultEntry[];
  issues: ExpansionIssue[];
  trace: ExpansionTraceNode;
}

export interface ExpansionOptions {
  tagPreferences?: Record<string, string>;
}

export interface PackSummary {
  stackSize: number;
  stacks: number;
  shulkers: number;
  chests: number;
  doubleChests: number;
}

export interface ExportRow {
  id: string;
  displayName: string;
  quantity: number;
  stackSize: number;
  stacks: number;
  shulkers: number;
}
