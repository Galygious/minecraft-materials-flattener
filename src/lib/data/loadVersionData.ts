import type {
  GeneratedItemRecord,
  NormalizedRecipe,
  RawRulesConfig,
  VersionData,
  VersionManifestEntry,
} from "../types";

const versionCache = new Map<string, Promise<VersionData>>();

function groupRecipesByOutput(recipes: NormalizedRecipe[]) {
  return recipes.reduce<Record<string, NormalizedRecipe[]>>((accumulator, recipe) => {
    accumulator[recipe.output.id] ??= [];
    accumulator[recipe.output.id].push(recipe);
    return accumulator;
  }, {});
}

function dataPath(relativePath: string) {
  return `${import.meta.env.BASE_URL}data/${relativePath}`.replace(/\/{2,}/g, "/");
}

async function readJson<T>(relativePath: string): Promise<T> {
  const response = await fetch(dataPath(relativePath));
  if (!response.ok) {
    throw new Error(`Failed to load ${relativePath}: ${response.status}`);
  }
  return (await response.json()) as T;
}

export async function loadVersionManifest() {
  return readJson<VersionManifestEntry[]>("index.json");
}

export async function loadVersionData(version: string): Promise<VersionData> {
  if (versionCache.has(version)) {
    return versionCache.get(version)!;
  }

  const loader = Promise.all([
    readJson<Record<string, GeneratedItemRecord>>(`versions/${version}/items.json`),
    readJson<NormalizedRecipe[]>(`versions/${version}/recipes.json`),
    readJson<Record<string, number>>(`versions/${version}/stackSizes.json`),
    readJson<Record<string, string[]>>(`versions/${version}/tags.json`),
    readJson<Record<string, string>>(`versions/${version}/names.json`),
    readJson<Record<string, string>>(`versions/${version}/textures.json`),
    readJson<RawRulesConfig>(`versions/${version}/rawRulesDefaults.json`),
  ]).then(([items, recipes, stackSizes, tags, names, textureManifest, rawRules]) => {
    return {
      version,
      items,
      recipes,
      recipesByOutput: groupRecipesByOutput(recipes),
      stackSizes,
      tags,
      names,
      textureManifest,
      rawRules,
    };
  });

  versionCache.set(version, loader);
  return loader;
}
