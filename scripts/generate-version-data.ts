import AdmZip from "adm-zip";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import minecraftData from "minecraft-data";
import rawRulesDefaults from "../config/raw-rules.defaults.json" with { type: "json" };
import type {
  GeneratedItemRecord,
  MaterialRef,
  NormalizedRecipe,
  RawRulesConfig,
  VersionManifestEntry,
} from "../src/lib/types";

const VERSION_MANIFEST_URL =
  "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

interface GeneratorOptions {
  version: string;
  clientJar?: string;
  serverJar?: string;
  outputDir: string;
}

interface RecipeContext {
  syntheticTags: Map<string, string[]>;
}

function parseArgs(argv: string[]): GeneratorOptions {
  const options: Partial<GeneratorOptions> = {};

  for (let index = 0; index < argv.length; index += 1) {
    const current = argv[index];
    const next = argv[index + 1];
    switch (current) {
      case "--version":
        options.version = next;
        index += 1;
        break;
      case "--client-jar":
        options.clientJar = next;
        index += 1;
        break;
      case "--server-jar":
        options.serverJar = next;
        index += 1;
        break;
      case "--output":
        options.outputDir = next;
        index += 1;
        break;
      default:
        break;
    }
  }

  if (!options.version) {
    throw new Error("--version is required.");
  }

  return {
    version: options.version,
    clientJar: options.clientJar,
    serverJar: options.serverJar,
    outputDir:
      options.outputDir ??
      path.join("public", "data", "versions", options.version),
  };
}

async function pathExists(targetPath: string) {
  try {
    await stat(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function ensureDirectory(targetPath: string) {
  await mkdir(targetPath, { recursive: true });
}

async function downloadJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }
  return (await response.json()) as T;
}

async function downloadFile(url: string, targetPath: string) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  await ensureDirectory(path.dirname(targetPath));
  await writeFile(targetPath, Buffer.from(arrayBuffer));
}

async function resolveOfficialJarPaths(version: string) {
  const cacheDir = path.join(process.cwd(), ".cache", "minecraft", version);
  const inspectDir = path.join(process.cwd(), ".cache", "inspect");
  const directClient = path.join(inspectDir, `client-${version}.jar`);
  const directServer = path.join(inspectDir, `server-${version}.jar`);

  if ((await pathExists(directClient)) && (await pathExists(directServer))) {
    return {
      clientJar: directClient,
      serverJar: directServer,
    };
  }

  const cachedClient = path.join(cacheDir, "client.jar");
  const cachedServer = path.join(cacheDir, "server.jar");

  if ((await pathExists(cachedClient)) && (await pathExists(cachedServer))) {
    return {
      clientJar: cachedClient,
      serverJar: cachedServer,
    };
  }

  const manifest = await downloadJson<{
    versions: Array<{ id: string; url: string }>;
  }>(VERSION_MANIFEST_URL);
  const versionEntry = manifest.versions.find((entry) => entry.id === version);
  if (!versionEntry) {
    throw new Error(`Version ${version} was not found in Mojang's version manifest.`);
  }

  const versionDetails = await downloadJson<{
    downloads: {
      client: { url: string };
      server: { url: string };
    };
  }>(versionEntry.url);

  await downloadFile(versionDetails.downloads.client.url, cachedClient);
  await downloadFile(versionDetails.downloads.server.url, cachedServer);

  return {
    clientJar: cachedClient,
    serverJar: cachedServer,
  };
}

async function ensureInnerServerJar(serverJarPath: string, version: string) {
  const zip = new AdmZip(serverJarPath);
  const innerEntry = zip.getEntry(`META-INF/versions/${version}/server-${version}.jar`);
  if (!innerEntry) {
    return serverJarPath;
  }

  const cacheDir = path.join(process.cwd(), ".cache", "minecraft", version);
  const innerPath = path.join(cacheDir, `server-inner-${version}.jar`);
  if (!(await pathExists(innerPath))) {
    await ensureDirectory(cacheDir);
    await writeFile(innerPath, innerEntry.getData());
  }
  return innerPath;
}

function getJsonEntries(zip: AdmZip, prefix: string) {
  return zip
    .getEntries()
    .filter((entry) => !entry.isDirectory && entry.entryName.startsWith(prefix))
    .sort((left, right) => left.entryName.localeCompare(right.entryName));
}

function readJsonEntry<T>(zip: AdmZip, entryName: string): T | undefined {
  const entry = zip.getEntry(entryName);
  if (!entry) {
    return undefined;
  }
  return JSON.parse(entry.getData().toString("utf8")) as T;
}

function asMinecraftId(raw: string) {
  return raw.includes(":") ? raw : `minecraft:${raw}`;
}

function normalizeIngredient(
  raw: unknown,
  recipeId: string,
  position: number,
  context: RecipeContext,
): MaterialRef | null {
  if (typeof raw === "string") {
    if (raw.startsWith("#")) {
      return {
        kind: "tag",
        id: asMinecraftId(raw.slice(1)),
        count: 1,
      };
    }

    return {
      kind: "item",
      id: asMinecraftId(raw),
      count: 1,
    };
  }

  if (Array.isArray(raw)) {
    const values = raw
      .map((entry) => normalizeIngredient(entry, recipeId, position, context))
      .filter((entry): entry is MaterialRef => entry !== null)
      .map((entry) => entry.id)
      .sort();

    if (values.length === 0) {
      return null;
    }

    const syntheticTagId = `synthetic:${recipeId}:${position}`;
    context.syntheticTags.set(syntheticTagId, values);
    return {
      kind: "tag",
      id: syntheticTagId,
      count: 1,
    };
  }

  if (!raw || typeof raw !== "object") {
    return null;
  }

  if ("item" in raw && typeof raw.item === "string") {
    return {
      kind: "item",
      id: asMinecraftId(raw.item),
      count: 1,
    };
  }

  if ("tag" in raw && typeof raw.tag === "string") {
    return {
      kind: "tag",
      id: asMinecraftId(raw.tag),
      count: 1,
    };
  }

  return null;
}

function materialKey(ref: MaterialRef) {
  return `${ref.kind}:${ref.id}`;
}

function aggregateIngredients(ingredients: MaterialRef[]) {
  const counts = new Map<string, MaterialRef>();

  for (const ingredient of ingredients) {
    const key = materialKey(ingredient);
    const existing = counts.get(key);
    if (existing) {
      existing.count += ingredient.count;
      continue;
    }
    counts.set(key, { ...ingredient });
  }

  return [...counts.values()].sort((left, right) =>
    materialKey(left).localeCompare(materialKey(right)),
  );
}

function normalizeResult(rawRecipe: Record<string, unknown>) {
  const rawResult = rawRecipe.result;

  if (typeof rawResult === "string") {
    return {
      id: asMinecraftId(rawResult),
      count: 1,
    };
  }

  if (rawResult && typeof rawResult === "object") {
    if ("id" in rawResult && typeof rawResult.id === "string") {
      return {
        id: asMinecraftId(rawResult.id),
        count:
          "count" in rawResult && typeof rawResult.count === "number"
            ? rawResult.count
            : 1,
      };
    }
    if ("item" in rawResult && typeof rawResult.item === "string") {
      return {
        id: asMinecraftId(rawResult.item),
        count:
          "count" in rawResult && typeof rawResult.count === "number"
            ? rawResult.count
            : 1,
      };
    }
  }

  return null;
}

function stationForRecipeType(recipeType: string): NormalizedRecipe["station"] {
  if (recipeType.includes("crafting_")) {
    return "crafting";
  }
  if (recipeType.endsWith("smelting")) {
    return "smelting";
  }
  if (recipeType.endsWith("blasting")) {
    return "blasting";
  }
  if (recipeType.endsWith("smoking")) {
    return "smoking";
  }
  if (recipeType.endsWith("campfire_cooking")) {
    return "campfire";
  }
  if (recipeType.endsWith("stonecutting")) {
    return "stonecutting";
  }
  if (recipeType.includes("special")) {
    return "special";
  }
  return "other";
}

function normalizeRecipe(
  sourcePath: string,
  rawRecipe: Record<string, unknown>,
  context: RecipeContext,
): NormalizedRecipe | null {
  const recipeType =
    typeof rawRecipe.type === "string" ? asMinecraftId(rawRecipe.type) : undefined;
  if (!recipeType) {
    return null;
  }

  const output = normalizeResult(rawRecipe);
  if (!output) {
    return null;
  }

  let ingredients: MaterialRef[] = [];

  if (recipeType.endsWith("crafting_shaped")) {
    const pattern = Array.isArray(rawRecipe.pattern)
      ? rawRecipe.pattern.filter((entry): entry is string => typeof entry === "string")
      : [];
    const key =
      rawRecipe.key && typeof rawRecipe.key === "object" ? rawRecipe.key : undefined;
    const collected: MaterialRef[] = [];

    for (const row of pattern) {
      for (const symbol of row.split("")) {
        if (symbol === " " || !key || !(symbol in key)) {
          continue;
        }
        const ingredient = normalizeIngredient(
          (key as Record<string, unknown>)[symbol],
          sourcePath,
          collected.length,
          context,
        );
        if (ingredient) {
          collected.push(ingredient);
        }
      }
    }

    ingredients = aggregateIngredients(collected);
  } else if (recipeType.endsWith("crafting_shapeless")) {
    const rawIngredients = Array.isArray(rawRecipe.ingredients)
      ? rawRecipe.ingredients
      : [];
    ingredients = aggregateIngredients(
      rawIngredients
        .map((ingredient, index) =>
          normalizeIngredient(ingredient, sourcePath, index, context),
        )
        .filter((ingredient): ingredient is MaterialRef => ingredient !== null),
    );
  } else if (
    recipeType.endsWith("smelting") ||
    recipeType.endsWith("blasting") ||
    recipeType.endsWith("smoking") ||
    recipeType.endsWith("campfire_cooking") ||
    recipeType.endsWith("stonecutting")
  ) {
    const ingredient = normalizeIngredient(rawRecipe.ingredient, sourcePath, 0, context);
    ingredients = ingredient ? [ingredient] : [];
  } else {
    const candidateIngredients = [
      rawRecipe.base,
      rawRecipe.addition,
      rawRecipe.template,
      rawRecipe.ingredient,
    ]
      .map((ingredient, index) =>
        normalizeIngredient(ingredient, sourcePath, index, context),
      )
      .filter((ingredient): ingredient is MaterialRef => ingredient !== null);

    ingredients = aggregateIngredients(candidateIngredients);
  }

  if (ingredients.length === 0) {
    return null;
  }

  return {
    id: sourcePath
      .replace(/^data\/minecraft\/recipe\//, "")
      .replace(/\.json$/, ""),
    output,
    ingredients,
    recipeType,
    station: stationForRecipeType(recipeType),
    sourcePath,
    group: typeof rawRecipe.group === "string" ? rawRecipe.group : undefined,
    category:
      typeof rawRecipe.category === "string" ? rawRecipe.category : undefined,
  };
}

function resolveFlattenedTags(rawTags: Record<string, string[]>) {
  const memo = new Map<string, string[]>();

  function resolveTag(tagId: string, active = new Set<string>()): string[] {
    const existing = memo.get(tagId);
    if (existing) {
      return existing;
    }

    if (active.has(tagId)) {
      return [];
    }
    active.add(tagId);

    const resolved = new Set<string>();
    const values = rawTags[tagId] ?? [];

    for (const value of values) {
      if (value.startsWith("#")) {
        for (const member of resolveTag(value.slice(1), active)) {
          resolved.add(member);
        }
      } else {
        resolved.add(asMinecraftId(value));
      }
    }

    active.delete(tagId);
    const result = [...resolved].sort();
    memo.set(tagId, result);
    return result;
  }

  return Object.fromEntries(
    Object.keys(rawTags)
      .sort()
      .map((tagId) => [tagId, resolveTag(tagId)]),
  );
}

function deriveItemNames(clientZip: AdmZip) {
  const language = readJsonEntry<Record<string, string>>(
    clientZip,
    "assets/minecraft/lang/en_us.json",
  );
  if (!language) {
    throw new Error("assets/minecraft/lang/en_us.json was not found in the client jar.");
  }

  const names: Record<string, string> = {};

  for (const [key, value] of Object.entries(language)) {
    if (key.startsWith("item.minecraft.")) {
      names[`minecraft:${key.replace("item.minecraft.", "")}`] = value;
    } else if (key.startsWith("block.minecraft.")) {
      names[`minecraft:${key.replace("block.minecraft.", "")}`] = value;
    }
  }

  return Object.fromEntries(
    Object.entries(names).sort(([left], [right]) => left.localeCompare(right)),
  );
}

function pickModelPath(input: unknown): string | undefined {
  if (!input) {
    return undefined;
  }

  if (typeof input === "string" && input.includes(":")) {
    return input;
  }

  if (Array.isArray(input)) {
    for (const value of input) {
      const path = pickModelPath(value);
      if (path) {
        return path;
      }
    }
    return undefined;
  }

  if (typeof input === "object") {
    const record = input as Record<string, unknown>;
    if (typeof record.model === "string") {
      return record.model;
    }
    for (const value of Object.values(record)) {
      const path = pickModelPath(value);
      if (path) {
        return path;
      }
    }
  }

  return undefined;
}

function normalizeNamespacedPath(rawPath: string) {
  if (rawPath.includes(":")) {
    return rawPath;
  }
  return `minecraft:${rawPath}`;
}

function chooseTextureReference(textures: Record<string, string>) {
  const preferredKeys = ["layer0", "layer1", "all", "side", "top", "end", "particle"];
  for (const key of preferredKeys) {
    if (textures[key]) {
      return textures[key];
    }
  }
  return Object.values(textures)[0];
}

function resolveTexturePath(
  modelPath: string,
  clientZip: AdmZip,
  memo = new Map<string, string | undefined>(),
): string | undefined {
  const normalizedModelPath = normalizeNamespacedPath(modelPath);
  const cached = memo.get(normalizedModelPath);
  if (cached !== undefined) {
    return cached;
  }

  const [namespace, relativePath] = normalizedModelPath.split(":");
  const modelJson = readJsonEntry<Record<string, unknown>>(
    clientZip,
    `assets/${namespace}/models/${relativePath}.json`,
  );

  if (!modelJson) {
    memo.set(normalizedModelPath, undefined);
    return undefined;
  }

  const inheritedTexturePath =
    typeof modelJson.parent === "string"
      ? resolveTexturePath(modelJson.parent, clientZip, memo)
      : undefined;
  const rawTextures =
    modelJson.textures && typeof modelJson.textures === "object"
      ? (modelJson.textures as Record<string, string>)
      : {};

  const resolvedTextures: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawTextures)) {
    if (!value.startsWith("#")) {
      resolvedTextures[key] = normalizeNamespacedPath(value);
      continue;
    }

    const referencedKey = value.slice(1);
    if (resolvedTextures[referencedKey]) {
      resolvedTextures[key] = resolvedTextures[referencedKey];
    } else if (rawTextures[referencedKey] && !rawTextures[referencedKey].startsWith("#")) {
      resolvedTextures[key] = normalizeNamespacedPath(rawTextures[referencedKey]);
    }
  }

  const directTexture = chooseTextureReference(resolvedTextures);
  const result = directTexture ?? inheritedTexturePath;
  memo.set(normalizedModelPath, result);
  return result;
}

function titleCaseFromId(identifier: string) {
  return identifier
    .replace(/^minecraft:/, "")
    .replace(/^synthetic:/, "")
    .replace(/[_/:-]+/g, " ")
    .replace(/\b\w/g, (match) => match.toUpperCase());
}

async function writeSortedJson(targetPath: string, value: unknown) {
  await ensureDirectory(path.dirname(targetPath));
  await writeFile(targetPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const officialJarPaths =
    options.clientJar && options.serverJar
      ? { clientJar: options.clientJar, serverJar: options.serverJar }
      : await resolveOfficialJarPaths(options.version);

  const clientJarPath = officialJarPaths.clientJar;
  const serverJarPath = officialJarPaths.serverJar;
  const innerServerJarPath = await ensureInnerServerJar(serverJarPath, options.version);
  const clientZip = new AdmZip(clientJarPath);
  const serverZip = new AdmZip(innerServerJarPath);

  const recipeContext: RecipeContext = {
    syntheticTags: new Map(),
  };

  const recipes = getJsonEntries(serverZip, "data/minecraft/recipe/")
    .map((entry) =>
      normalizeRecipe(
        entry.entryName,
        JSON.parse(entry.getData().toString("utf8")) as Record<string, unknown>,
        recipeContext,
      ),
    )
    .filter((recipe): recipe is NormalizedRecipe => recipe !== null)
    .sort((left, right) => left.id.localeCompare(right.id));

  const rawTagValues = Object.fromEntries(
    getJsonEntries(serverZip, "data/minecraft/tags/item/")
      .map((entry) => {
        const tagId = asMinecraftId(
          entry.entryName
            .replace(/^data\/minecraft\/tags\/item\//, "")
            .replace(/\.json$/, ""),
        );
        const parsed = JSON.parse(entry.getData().toString("utf8")) as {
          values?: string[];
        };
        return [tagId, parsed.values ?? []];
      })
      .concat(
        [...recipeContext.syntheticTags.entries()].map(([tagId, values]) => [
          tagId,
          values,
        ]),
      ),
  );

  const flattenedTags = resolveFlattenedTags(rawTagValues);
  const names = deriveItemNames(clientZip);
  const mcData = minecraftData(options.version);
  const stackSizes: Record<string, number> = Object.fromEntries(
    Object.values(mcData.itemsByName)
      .map((item) => [`minecraft:${item.name}`, item.stackSize])
      .sort(([left], [right]) => left.localeCompare(right)),
  );

  const textureResolverMemo = new Map<string, string | undefined>();
  const textureManifest: Record<string, string> = {};
  const copiedTextures = new Set<string>();
  const outputTextureDir = path.join(options.outputDir, "textures");
  await ensureDirectory(outputTextureDir);

  for (const entry of getJsonEntries(clientZip, "assets/minecraft/items/")) {
    const itemId = asMinecraftId(
      entry.entryName.replace(/^assets\/minecraft\/items\//, "").replace(/\.json$/, ""),
    );
    const itemDefinition = JSON.parse(entry.getData().toString("utf8")) as Record<
      string,
      unknown
    >;
    const modelPath = pickModelPath(itemDefinition);
    if (!modelPath) {
      continue;
    }

    const texturePath = resolveTexturePath(modelPath, clientZip, textureResolverMemo);
    if (!texturePath) {
      continue;
    }

    const [namespace, relativeTexturePath] = texturePath.split(":");
    const textureEntryName = `assets/${namespace}/textures/${relativeTexturePath}.png`;
    const textureEntry = clientZip.getEntry(textureEntryName);
    if (!textureEntry) {
      continue;
    }

    const targetTexturePath = path.join(outputTextureDir, `${relativeTexturePath}.png`);
    const relativeOutputPath = path
      .relative(options.outputDir, targetTexturePath)
      .replace(/\\/g, "/");

    textureManifest[itemId] = relativeOutputPath;
    if (copiedTextures.has(textureEntryName)) {
      continue;
    }

    await ensureDirectory(path.dirname(targetTexturePath));
    await writeFile(targetTexturePath, textureEntry.getData());
    copiedTextures.add(textureEntryName);
  }

  const itemIds = new Set<string>();

  for (const recipe of recipes) {
    itemIds.add(recipe.output.id);
    for (const ingredient of recipe.ingredients) {
      if (ingredient.kind === "item") {
        itemIds.add(ingredient.id);
      }
    }
  }

  for (const itemId of Object.keys(names)) {
    itemIds.add(itemId);
  }
  for (const itemId of Object.keys(stackSizes)) {
    itemIds.add(itemId);
  }
  for (const members of Object.values(flattenedTags)) {
    for (const itemId of members) {
      itemIds.add(itemId);
    }
  }
  for (const itemId of Object.keys(textureManifest)) {
    itemIds.add(itemId);
  }

  const items: Record<string, GeneratedItemRecord> = Object.fromEntries(
    [...itemIds]
      .filter((itemId) => itemId !== "minecraft:air")
      .sort()
      .map((itemId) => [
        itemId,
        {
          id: itemId,
          displayName: names[itemId] ?? titleCaseFromId(itemId),
          stackSize: stackSizes[itemId] ?? 64,
          texturePath: textureManifest[itemId],
        },
      ]),
  );

  const versionManifestEntry: VersionManifestEntry = {
    id: options.version,
    label: options.version,
  };

  const dataIndexPath = path.join(process.cwd(), "public", "data", "index.json");
  let existingIndex: VersionManifestEntry[] = [];
  if (await pathExists(dataIndexPath)) {
    existingIndex = JSON.parse(await readFile(dataIndexPath, "utf8")) as VersionManifestEntry[];
  }

  const nextIndex = [
    ...existingIndex.filter((entry) => entry.id !== versionManifestEntry.id),
    versionManifestEntry,
  ].sort((left, right) => left.id.localeCompare(right.id));

  const outputDir = path.resolve(process.cwd(), options.outputDir);
  await ensureDirectory(outputDir);

  await writeSortedJson(path.join(outputDir, "items.json"), items);
  await writeSortedJson(path.join(outputDir, "recipes.json"), recipes);
  await writeSortedJson(path.join(outputDir, "stackSizes.json"), stackSizes);
  await writeSortedJson(path.join(outputDir, "tags.json"), flattenedTags);
  await writeSortedJson(path.join(outputDir, "names.json"), names);
  await writeSortedJson(path.join(outputDir, "textures.json"), textureManifest);
  await writeSortedJson(
    path.join(outputDir, "rawRulesDefaults.json"),
    rawRulesDefaults as RawRulesConfig,
  );
  await writeSortedJson(
    path.join(outputDir, "version.json"),
    {
      version: options.version,
      sources: {
        clientJar: path.relative(process.cwd(), clientJarPath).replace(/\\/g, "/"),
        serverJar: path.relative(process.cwd(), innerServerJarPath).replace(/\\/g, "/"),
        stackSizes: "minecraft-data npm package",
      },
    },
  );
  await writeSortedJson(dataIndexPath, nextIndex);

  process.stdout.write(
    `Generated ${options.version} data in ${path.relative(process.cwd(), outputDir)}\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});
