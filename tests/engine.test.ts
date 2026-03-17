import { describe, expect, it } from "vitest";
import { expandMaterials } from "../src/lib/engine/expander";
import {
  formatCollatedQuantity,
  summarizeAggregatePacking,
  summarizeEntryPacking,
} from "../src/lib/engine/packing";
import type {
  GeneratedItemRecord,
  NormalizedRecipe,
  RawRulesConfig,
  VersionData,
} from "../src/lib/types";

function groupRecipesByOutput(recipesToGroup: NormalizedRecipe[]) {
  return recipesToGroup.reduce<Record<string, NormalizedRecipe[]>>(
    (accumulator, recipe) => {
      accumulator[recipe.output.id] ??= [];
      accumulator[recipe.output.id].push(recipe);
      return accumulator;
    },
    {},
  );
}

function makeItems(ids: string[]): Record<string, GeneratedItemRecord> {
  return Object.fromEntries(
    ids.map((id) => [
      id,
      {
        id,
        displayName: id.replace("minecraft:", "").replace(/_/g, " "),
        stackSize: 64,
      },
    ]),
  );
}

const recipes: NormalizedRecipe[] = [
  {
    id: "oak_planks",
    output: { id: "minecraft:oak_planks", count: 4 },
    ingredients: [{ kind: "item", id: "minecraft:oak_log", count: 1 }],
    recipeType: "minecraft:crafting_shapeless",
    station: "crafting",
    sourcePath: "data/minecraft/recipe/oak_planks.json",
  },
  {
    id: "spruce_planks",
    output: { id: "minecraft:spruce_planks", count: 4 },
    ingredients: [{ kind: "item", id: "minecraft:spruce_log", count: 1 }],
    recipeType: "minecraft:crafting_shapeless",
    station: "crafting",
    sourcePath: "data/minecraft/recipe/spruce_planks.json",
  },
  {
    id: "crimson_planks",
    output: { id: "minecraft:crimson_planks", count: 4 },
    ingredients: [{ kind: "tag", id: "minecraft:crimson_stems", count: 1 }],
    recipeType: "minecraft:crafting_shapeless",
    station: "crafting",
    sourcePath: "data/minecraft/recipe/crimson_planks.json",
  },
  {
    id: "warped_planks",
    output: { id: "minecraft:warped_planks", count: 4 },
    ingredients: [{ kind: "tag", id: "minecraft:warped_stems", count: 1 }],
    recipeType: "minecraft:crafting_shapeless",
    station: "crafting",
    sourcePath: "data/minecraft/recipe/warped_planks.json",
  },
  {
    id: "bamboo_planks",
    output: { id: "minecraft:bamboo_planks", count: 2 },
    ingredients: [{ kind: "tag", id: "minecraft:bamboo_blocks", count: 1 }],
    recipeType: "minecraft:crafting_shapeless",
    station: "crafting",
    sourcePath: "data/minecraft/recipe/bamboo_planks.json",
  },
  {
    id: "chest",
    output: { id: "minecraft:chest", count: 1 },
    ingredients: [{ kind: "tag", id: "minecraft:planks", count: 8 }],
    recipeType: "minecraft:crafting_shaped",
    station: "crafting",
    sourcePath: "data/minecraft/recipe/chest.json",
  },
  {
    id: "piston",
    output: { id: "minecraft:piston", count: 1 },
    ingredients: [
      { kind: "tag", id: "minecraft:planks", count: 3 },
      { kind: "item", id: "minecraft:cobblestone", count: 4 },
      { kind: "item", id: "minecraft:iron_ingot", count: 1 },
      { kind: "item", id: "minecraft:redstone", count: 1 },
    ],
    recipeType: "minecraft:crafting_shaped",
    station: "crafting",
    sourcePath: "data/minecraft/recipe/piston.json",
  },
  {
    id: "hopper",
    output: { id: "minecraft:hopper", count: 1 },
    ingredients: [
      { kind: "item", id: "minecraft:iron_ingot", count: 5 },
      { kind: "item", id: "minecraft:chest", count: 1 },
    ],
    recipeType: "minecraft:crafting_shaped",
    station: "crafting",
    sourcePath: "data/minecraft/recipe/hopper.json",
  },
  {
    id: "stone_bricks",
    output: { id: "minecraft:stone_bricks", count: 4 },
    ingredients: [{ kind: "item", id: "minecraft:stone", count: 4 }],
    recipeType: "minecraft:crafting_shaped",
    station: "crafting",
    sourcePath: "data/minecraft/recipe/stone_bricks.json",
  },
  {
    id: "copper_ingot_smelting",
    output: { id: "minecraft:copper_ingot", count: 1 },
    ingredients: [{ kind: "item", id: "minecraft:raw_copper", count: 1 }],
    recipeType: "minecraft:smelting",
    station: "smelting",
    sourcePath: "data/minecraft/recipe/copper_ingot_from_smelting_raw_copper.json",
  },
  {
    id: "stone_slab_crafting",
    output: { id: "minecraft:stone_slab", count: 6 },
    ingredients: [{ kind: "item", id: "minecraft:stone", count: 3 }],
    recipeType: "minecraft:crafting_shaped",
    station: "crafting",
    sourcePath: "data/minecraft/recipe/stone_slab.json",
  },
  {
    id: "stone_slab_stonecutting",
    output: { id: "minecraft:stone_slab", count: 2 },
    ingredients: [{ kind: "item", id: "minecraft:stone", count: 1 }],
    recipeType: "minecraft:stonecutting",
    station: "stonecutting",
    sourcePath: "data/minecraft/recipe/stone_slab_from_stone_stonecutting.json",
  },
];

const rawRules: RawRulesConfig = {
  rawOverrides: [
    "minecraft:cobblestone",
    "minecraft:stone",
    "minecraft:iron_ingot",
    "minecraft:redstone",
    "minecraft:raw_copper",
  ],
  nonRawOverrides: ["minecraft:copper_ingot"],
  rawTagBuckets: [
    {
      tagId: "minecraft:logs",
      groupKey: "group:any_wood_source",
      displayName: "Any Wood Source",
      representativeItem: "minecraft:oak_log",
    },
    {
      tagId: "minecraft:crimson_stems",
      groupKey: "group:any_wood_source",
      displayName: "Any Wood Source",
      representativeItem: "minecraft:crimson_stem",
    },
    {
      tagId: "minecraft:warped_stems",
      groupKey: "group:any_wood_source",
      displayName: "Any Wood Source",
      representativeItem: "minecraft:warped_stem",
    },
  ],
  tagDisplayOverrides: {
    "minecraft:planks": {
      displayName: "Any Planks",
      representativeItem: "minecraft:oak_planks",
    },
  },
};

const allIds = [
  "minecraft:oak_log",
  "minecraft:spruce_log",
  "minecraft:crimson_stem",
  "minecraft:warped_stem",
  "minecraft:bamboo_block",
  "minecraft:oak_planks",
  "minecraft:spruce_planks",
  "minecraft:crimson_planks",
  "minecraft:warped_planks",
  "minecraft:bamboo_planks",
  "minecraft:cobblestone",
  "minecraft:iron_ingot",
  "minecraft:redstone",
  "minecraft:piston",
  "minecraft:chest",
  "minecraft:hopper",
  "minecraft:stone",
  "minecraft:stone_bricks",
  "minecraft:raw_copper",
  "minecraft:copper_ingot",
  "minecraft:stone_slab",
];

const baseData: VersionData = {
  version: "test",
  items: makeItems(allIds),
  recipes,
  recipesByOutput: groupRecipesByOutput(recipes),
  stackSizes: Object.fromEntries(allIds.map((id) => [id, 64])),
  tags: {
    "minecraft:planks": [
      "minecraft:oak_planks",
      "minecraft:spruce_planks",
      "minecraft:crimson_planks",
      "minecraft:warped_planks",
      "minecraft:bamboo_planks",
    ],
    "minecraft:logs": ["minecraft:oak_log", "minecraft:spruce_log"],
    "minecraft:crimson_stems": ["minecraft:crimson_stem"],
    "minecraft:warped_stems": ["minecraft:warped_stem"],
    "minecraft:bamboo_blocks": ["minecraft:bamboo_block"],
  },
  names: Object.fromEntries(allIds.map((id) => [id, id])),
  textureManifest: {},
  rawRules,
};

function toQuantityMap(result: ReturnType<typeof expandMaterials>) {
  return Object.fromEntries(result.flat.map((entry) => [entry.id, entry.quantity]));
}

describe("expansion engine", () => {
  it("decomposes pistons into raw materials without leaving planks", () => {
    const result = expandMaterials([{ id: "minecraft:piston", quantity: 1 }], baseData);
    const flat = toQuantityMap(result);

    expect(flat["minecraft:cobblestone"]).toBe(4);
    expect(flat["minecraft:iron_ingot"]).toBe(1);
    expect(flat["minecraft:redstone"]).toBe(1);
    expect(flat["group:any_wood_source"]).toBe(1);
    expect(flat["minecraft:oak_planks"]).toBeUndefined();
    expect(flat["minecraft:chest"]).toBeUndefined();
  });

  it("decomposes hoppers through chest to raw wood with whole-craft rounding", () => {
    const result = expandMaterials([{ id: "minecraft:hopper", quantity: 1 }], baseData);
    const flat = toQuantityMap(result);

    expect(flat["minecraft:iron_ingot"]).toBe(5);
    expect(flat["group:any_wood_source"]).toBe(2);
    expect(flat["minecraft:chest"]).toBeUndefined();
  });

  it("rounds 13 planks up to 4 logs", () => {
    const result = expandMaterials(
      [{ id: "minecraft:oak_planks", quantity: 13 }],
      baseData,
    );
    const flat = toQuantityMap(result);

    expect(flat["minecraft:oak_log"]).toBe(4);
  });

  it("reduces stone bricks to stone", () => {
    const result = expandMaterials(
      [{ id: "minecraft:stone_bricks", quantity: 1 }],
      baseData,
    );
    const flat = toQuantityMap(result);

    expect(flat["minecraft:stone"]).toBe(4);
    expect(flat["minecraft:stone_bricks"]).toBeUndefined();
  });

  it("reduces copper ingots to raw copper", () => {
    const result = expandMaterials(
      [{ id: "minecraft:copper_ingot", quantity: 1 }],
      baseData,
    );
    const flat = toQuantityMap(result);

    expect(flat["minecraft:raw_copper"]).toBe(1);
    expect(flat["minecraft:copper_ingot"]).toBeUndefined();
  });

  it("never uses stonecutter recipes", () => {
    const result = expandMaterials(
      [{ id: "minecraft:stone_slab", quantity: 1 }],
      baseData,
    );
    const flat = toQuantityMap(result);

    expect(flat["minecraft:stone"]).toBe(3);
  });

  it("keeps tag-based wood resolution generic without choosing oak", () => {
    const result = expandMaterials([{ id: "minecraft:chest", quantity: 1 }], baseData);
    const flat = toQuantityMap(result);

    expect(flat["group:any_wood_source"]).toBe(2);
    expect(flat["minecraft:oak_log"]).toBeUndefined();
    expect(flat["minecraft:spruce_log"]).toBeUndefined();
  });

  it("uses per-item shulker counts instead of mixed shulkers", () => {
    const entries = [
      { id: "minecraft:cobblestone", displayName: "cobble", quantity: 2000, kind: "item" as const },
      { id: "minecraft:iron_ingot", displayName: "iron", quantity: 100, kind: "item" as const },
    ];

    const cobblePacking = summarizeEntryPacking(entries[0], baseData);
    const ironPacking = summarizeEntryPacking(entries[1], baseData);
    const aggregate = summarizeAggregatePacking(entries, baseData, 36);

    expect(cobblePacking.shulkers).toBe(2);
    expect(ironPacking.shulkers).toBe(1);
    expect(aggregate.totalShulkers).toBe(3);
  });

  it("formats collated quantities with stack and item remainders", () => {
    expect(formatCollatedQuantity(140, 64, "shulkers").display).toBe("2 stacks + 12");
    expect(formatCollatedQuantity(1800, 64, "shulkers").display).toBe(
      "1 shulker + 1 stack + 8",
    );
    expect(formatCollatedQuantity(140, 64, "doubleChests").display).toBe(
      "2 stacks + 12",
    );
  });
});
