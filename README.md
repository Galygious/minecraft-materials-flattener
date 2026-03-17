# Minecraft Raw-Material Planner

Fully static Minecraft material planner for GitHub Pages. It ingests a JSON material list, recursively decomposes crafted and processed items into raw materials, and exports the result as JSON, CSV, or plain text.

## Supported version

- `1.21.11`

The generated sample data for `1.21.11` lives under `public/data/versions/1.21.11`.

## What it does

- Uses generated version data instead of hardcoded recipe or stack-size tables
- Excludes stonecutter routes
- Resolves crafted items through vanilla recipes with whole-craft rounding
- Preserves tag ambiguity instead of silently picking oak or another specific wood type
- Collates results into stacks, shulkers, chests, double chests, and carrying-inventory counts
- Supports drag-and-drop upload, file input, and pasted JSON
- Loads the workspace sample input automatically from `public/samples/workspace-input.json`
- Works as a static site with no backend and no runtime API dependency

## Data sources

The generator uses official Minecraft jars whenever possible:

- Recipes: official server jar
- Item tags: official server jar
- Display names: official client jar `en_us.json`
- Textures: official client jar item/model/texture assets
- Stack sizes: generated automatically from the `minecraft-data` package as a tooling fallback

Why the stack-size fallback exists: modern official jars expose recipes/tags/assets directly, but not a straightforward static stack-size report without a more involved runtime extraction step. The fallback is isolated in the generator and still produces deterministic `stackSizes.json`.

## Project layout

- `src/`: React frontend
- `src/lib/engine/`: expansion and packing logic
- `src/lib/importer/`: JSON schema inference and normalization
- `scripts/generate-version-data.ts`: versioned data generator
- `scripts/sync-sample-input.ts`: copies the workspace input JSON into `public/samples/`
- `config/raw-rules.defaults.json`: editable raw-classification policy
- `tests/engine.test.ts`: unit tests for required expansion cases
- `public/data/versions/1.21.11/`: generated static assets

## Input support

The importer supports:

- the workspace schema: array entries with `RawItem` and `TotalEstimate`
- generic arrays of `{ id|item|itemId, quantity|count|amount }`
- `items` / `materials` arrays
- plain object maps of `minecraft:item_id -> quantity`

Malformed rows are reported in the UI instead of silently ignored.

## Local development

1. Install dependencies:

```bash
npm ci
```

2. Sync the workspace sample and generate static data:

```bash
npm run prepare:static-data
```

3. Start the dev server:

```bash
npm run dev
```

## Tests

```bash
npm test
```

Covered cases:

- piston decomposition
- hopper decomposition
- plank rounding
- stone bricks to stone
- copper ingot to raw copper
- no stonecutter usage
- generic tag handling
- no mixed shulkers

## Build for GitHub Pages

```bash
npm run build:pages
```

If you want to verify the Pages base path locally:

```bash
$env:GITHUB_REPOSITORY='your-user/your-repo'; npm run build
```

## Generate another Minecraft version

Automatic path:

```bash
npm run generate:version -- --version 1.21.11 --output public/data/versions/1.21.11
```

The generator will:

- reuse `.cache/inspect/client-<version>.jar` and `.cache/inspect/server-<version>.jar` if present
- otherwise reuse `.cache/minecraft/<version>/client.jar` and `server.jar` if present
- otherwise download the official jars from Mojang's version manifest

Local jar fallback path:

```bash
npm run generate:version -- --version 1.21.11 --client-jar path/to/client.jar --server-jar path/to/server.jar --output public/data/versions/1.21.11
```

After generating a new version, `public/data/index.json` is updated automatically.

## Raw-material rules

The rawness policy is intentionally isolated in `config/raw-rules.defaults.json`.

That file controls:

- explicit raw overrides like `minecraft:stone` and `minecraft:iron_ingot`
- explicit non-raw overrides like `minecraft:copper_ingot`
- generic raw buckets for ambiguous tag-based ingredients
- display labels for generic tag groups

## Deployment

GitHub Pages deployment is configured in:

- `.github/workflows/deploy.yml`

The workflow:

- installs dependencies
- runs `npm run build:pages`
- uploads `dist/`
- deploys via the official Pages actions

## Current limitations

- Some special-case vanilla recipes are intentionally skipped when they cannot be normalized into deterministic ingredient lists.
- Stack sizes currently use a tooling fallback rather than a direct official runtime report.
- Tag preferences for forcing a specific wood type are planned in the engine interface but not exposed in the UI yet.
