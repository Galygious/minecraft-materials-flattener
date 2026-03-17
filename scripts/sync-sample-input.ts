import { copyFile, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const rootDir = process.cwd();
const publicSamplesDir = path.join(rootDir, "public", "samples");

const ignoredFiles = new Set([
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "tsconfig.node.json",
]);

async function findWorkspaceInput(): Promise<string> {
  const entries = await readdir(rootDir);
  const candidates: string[] = [];

  for (const entry of entries) {
    if (!entry.endsWith(".json")) {
      continue;
    }
    if (ignoredFiles.has(entry)) {
      continue;
    }

    const absolutePath = path.join(rootDir, entry);
    const fileStats = await stat(absolutePath);
    if (!fileStats.isFile()) {
      continue;
    }
    candidates.push(entry);
  }

  if (candidates.length === 0) {
    throw new Error("No root-level input JSON file was found.");
  }

  if (candidates.length === 1) {
    return path.join(rootDir, candidates[0]);
  }

  const prioritized = candidates.find((candidate) =>
    candidate.toLowerCase().includes("material"),
  );

  if (prioritized) {
    return path.join(rootDir, prioritized);
  }

  throw new Error(
    `Multiple root-level JSON files found: ${candidates.join(", ")}. ` +
      "Rename or remove extras, or update scripts/sync-sample-input.ts.",
  );
}

async function main() {
  const sourcePath = await findWorkspaceInput();
  const sourceFileName = path.basename(sourcePath);
  const targetPath = path.join(publicSamplesDir, "workspace-input.json");
  const metaPath = path.join(publicSamplesDir, "workspace-input.meta.json");

  await mkdir(publicSamplesDir, { recursive: true });
  await copyFile(sourcePath, targetPath);
  await writeFile(
    metaPath,
    JSON.stringify(
      {
        sourceFileName,
        copiedTo: "public/samples/workspace-input.json",
      },
      null,
      2,
    ),
    "utf8",
  );

  process.stdout.write(
    `Sample input synced from ${sourceFileName} to public/samples/workspace-input.json\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
