import {
  ChangeEvent,
  DragEvent,
  startTransition,
  useDeferredValue,
  useEffect,
  useState,
} from "react";
import { loadVersionData, loadVersionManifest } from "./lib/data/loadVersionData";
import { expandMaterials } from "./lib/engine/expander";
import {
  type CollationMode,
  summarizeAggregatePacking,
  summarizeEntryPacking,
} from "./lib/engine/packing";
import {
  getRepresentativeItemForKey,
  getStackSizeForKey,
} from "./lib/engine/rawRules";
import {
  exportResultsAsCsv,
  exportResultsAsJson,
  exportResultsAsText,
} from "./lib/exporters";
import { parseMaterialInput } from "./lib/importer/materialImporter";
import type {
  ExpansionResult,
  ExpansionTraceNode,
  FlatResultEntry,
  ParsedInput,
  VersionData,
  VersionManifestEntry,
} from "./lib/types";

const numberFormat = new Intl.NumberFormat("en-US");

const emptyParsed: ParsedInput = {
  items: [],
  issues: [],
  schemaLabel: "empty",
  normalizedPreview: "[]\n",
};

const collationLabels: Record<CollationMode, string> = {
  stacks: "Stacks",
  shulkers: "Shulkers",
  chests: "Chests",
  doubleChests: "Double Chests",
};

function assetUrl(version: string, relativePath: string) {
  return `${import.meta.env.BASE_URL}data/versions/${version}/${relativePath}`.replace(
    /\/{2,}/g,
    "/",
  );
}

function downloadFile(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function MaterialIcon({
  entry,
  version,
  versionData,
}: {
  entry: FlatResultEntry;
  version: string;
  versionData: VersionData;
}) {
  const representativeItem =
    entry.representativeItemId ?? getRepresentativeItemForKey(entry.id, versionData);
  const texturePath = representativeItem
    ? versionData.textureManifest[representativeItem]
    : undefined;

  if (texturePath) {
    return (
      <img
        className="material-icon"
        src={assetUrl(version, texturePath)}
        alt=""
        loading="lazy"
      />
    );
  }

  return <span className="material-icon material-icon-fallback">{entry.displayName[0]}</span>;
}

function TraceTree({
  node,
  depth = 0,
}: {
  node: ExpansionTraceNode;
  depth?: number;
}) {
  return (
    <details className="trace-node" open={depth < 2}>
      <summary>
        <span className="trace-title">{node.displayName}</span>
        <span className="trace-meta">
          {numberFormat.format(node.requested)} required
          {node.chosenRecipeId ? ` - ${node.chosenRecipeId}` : ""}
        </span>
      </summary>
      {node.warnings.length > 0 ? (
        <div className="trace-warning-list">
          {node.warnings.map((warning) => (
            <p key={warning} className="trace-warning">
              {warning}
            </p>
          ))}
        </div>
      ) : null}
      {node.alternatives.length > 0 ? (
        <div className="trace-alternatives">
          {node.alternatives.map((alternative) => (
            <span
              key={`${node.key}-${alternative.recipeId}`}
              className={alternative.selected ? "trace-chip selected" : "trace-chip"}
            >
              {alternative.recipeId} - {alternative.station} - raw {alternative.totalRawUnits}
            </span>
          ))}
        </div>
      ) : null}
      {node.children.length > 0 ? (
        <div className="trace-children">
          {node.children.map((child) => (
            <div
              key={`${node.key}-${child.ingredientKey}-${child.required}`}
              className="trace-child"
            >
              <div className="trace-child-label">
                {child.ingredientDisplayName} x {numberFormat.format(child.required)}
              </div>
              <TraceTree node={child.node} depth={depth + 1} />
            </div>
          ))}
        </div>
      ) : null}
    </details>
  );
}

export default function App() {
  const [versions, setVersions] = useState<VersionManifestEntry[]>([]);
  const [selectedVersion, setSelectedVersion] = useState("");
  const [versionData, setVersionData] = useState<VersionData | null>(null);
  const [loadingVersionData, setLoadingVersionData] = useState(false);
  const [globalError, setGlobalError] = useState("");
  const [inputText, setInputText] = useState("");
  const [parsedInput, setParsedInput] = useState<ParsedInput>(emptyParsed);
  const [expansion, setExpansion] = useState<ExpansionResult | null>(null);
  const [inventorySlots, setInventorySlots] = useState(36);
  const [collationMode, setCollationMode] = useState<CollationMode>("shulkers");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("quantity");
  const [showBreakdown, setShowBreakdown] = useState(true);
  const [showNormalizedInput, setShowNormalizedInput] = useState(false);

  const deferredInput = useDeferredValue(inputText);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const [manifestResponse, sampleResponse] = await Promise.all([
          loadVersionManifest(),
          fetch(`${import.meta.env.BASE_URL}samples/workspace-input.json`),
        ]);

        if (cancelled) {
          return;
        }

        startTransition(() => {
          setVersions(manifestResponse);
          setSelectedVersion(manifestResponse[0]?.id ?? "");
        });

        if (sampleResponse.ok) {
          const sampleText = await sampleResponse.text();
          if (!cancelled) {
            startTransition(() => {
              setInputText(sampleText);
            });
          }
        }
      } catch (error) {
        if (!cancelled) {
          setGlobalError(error instanceof Error ? error.message : String(error));
        }
      }
    }

    bootstrap();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedVersion) {
      return;
    }

    let cancelled = false;
    setLoadingVersionData(true);
    setGlobalError("");

    loadVersionData(selectedVersion)
      .then((data) => {
        if (cancelled) {
          return;
        }
        startTransition(() => {
          setVersionData(data);
          setLoadingVersionData(false);
        });
      })
      .catch((error) => {
        if (!cancelled) {
          setGlobalError(error instanceof Error ? error.message : String(error));
          setLoadingVersionData(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedVersion]);

  useEffect(() => {
    const nextParsed = parseMaterialInput(deferredInput);
    const nextExpansion = versionData
      ? expandMaterials(nextParsed.items, versionData)
      : null;

    startTransition(() => {
      setParsedInput(nextParsed);
      setExpansion(nextExpansion);
    });
  }, [deferredInput, versionData]);

  async function handleFile(file: File) {
    const text = await file.text();
    setInputText(text);
  }

  function onFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    void handleFile(file);
    event.target.value = "";
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (!file) {
      return;
    }
    void handleFile(file);
  }

  const rows =
    versionData && expansion
      ? expansion.flat.map((entry) => ({
          entry,
          packing: summarizeEntryPacking(entry, versionData),
          stackSize: getStackSizeForKey(entry.id, versionData),
        }))
      : [];

  const filteredRows = rows
    .filter(({ entry }) => {
      const query = search.trim().toLowerCase();
      if (!query) {
        return true;
      }
      return (
        entry.displayName.toLowerCase().includes(query) ||
        entry.id.toLowerCase().includes(query)
      );
    })
    .sort((left, right) => {
      if (sortBy === "name") {
        return left.entry.displayName.localeCompare(right.entry.displayName);
      }
      if (sortBy === "stacks") {
        return right.packing.stacks - left.packing.stacks;
      }
      return right.entry.quantity - left.entry.quantity;
    });

  const aggregatePacking =
    versionData && expansion
      ? summarizeAggregatePacking(expansion.flat, versionData, inventorySlots)
      : null;

  const totalRequestedQuantity = parsedInput.items.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );
  const selectedCollationLabel = collationLabels[collationMode];

  return (
    <div className="app-shell">
      <header className="hero">
        <div>
          <p className="eyebrow">Static Vanilla Planner</p>
          <h1>Minecraft Raw-Material Planner</h1>
          <p className="hero-copy">
            Flatten crafted and processed materials into raw collection targets using
            generated version data, with stack and container summaries ready for
            GitHub Pages.
          </p>
        </div>
        <div className="hero-controls">
          <label className="field">
            <span>Version</span>
            <select
              value={selectedVersion}
              onChange={(event) => setSelectedVersion(event.target.value)}
            >
              {versions.map((version) => (
                <option key={version.id} value={version.id}>
                  {version.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Inventory Slots</span>
            <input
              type="number"
              min={1}
              value={inventorySlots}
              onChange={(event) => setInventorySlots(Number(event.target.value) || 36)}
            />
          </label>
          <label className="field">
            <span>Collate By</span>
            <select
              value={collationMode}
              onChange={(event) => setCollationMode(event.target.value as CollationMode)}
            >
              {Object.entries(collationLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="status-grid">
            <div className="status-card">
              <span>Items</span>
              <strong>{numberFormat.format(parsedInput.items.length)}</strong>
            </div>
            <div className="status-card">
              <span>Total Requested</span>
              <strong>{numberFormat.format(totalRequestedQuantity)}</strong>
            </div>
            <div className="status-card">
              <span>Flattened Rows</span>
              <strong>{numberFormat.format(expansion?.flat.length ?? 0)}</strong>
            </div>
          </div>
        </div>
      </header>

      {globalError ? <div className="callout error">{globalError}</div> : null}
      {loadingVersionData ? (
        <div className="callout info">Loading {selectedVersion} data...</div>
      ) : null}

      <main className="layout">
        <section className="panel input-panel">
          <div className="section-heading">
            <h2>Input</h2>
            <div className="button-row">
              <button
                type="button"
                onClick={() =>
                  downloadFile(
                    "normalized-input.json",
                    parsedInput.normalizedPreview,
                    "application/json",
                  )
                }
              >
                Export Normalized
              </button>
              <button
                type="button"
                onClick={() => setShowNormalizedInput((value) => !value)}
              >
                {showNormalizedInput ? "Hide Normalized" : "Show Normalized"}
              </button>
            </div>
          </div>

          <div
            className="dropzone"
            onDragOver={(event) => event.preventDefault()}
            onDrop={onDrop}
          >
            <p>Drop a JSON file here, or use the file picker.</p>
            <label className="file-button">
              <input type="file" accept=".json,application/json" onChange={onFileInputChange} />
              Choose JSON
            </label>
          </div>

          <textarea
            className="input-textarea"
            value={inputText}
            onChange={(event) => setInputText(event.target.value)}
            spellCheck={false}
          />

          <div className="input-summary">
            <span>Detected schema: {parsedInput.schemaLabel}</span>
            <span>Validation issues: {parsedInput.issues.length}</span>
          </div>

          {parsedInput.issues.length > 0 ? (
            <div className="issue-list">
              {parsedInput.issues.map((issue) => (
                <p key={`${issue.path ?? "root"}-${issue.message}`} className="callout warning">
                  {issue.path ? `${issue.path}: ` : ""}
                  {issue.message}
                </p>
              ))}
            </div>
          ) : null}

          {showNormalizedInput ? (
            <pre className="normalized-preview">{parsedInput.normalizedPreview}</pre>
          ) : null}
        </section>

        <section className="panel results-panel">
          <div className="section-heading">
            <h2>Flattened Raw Results</h2>
            <div className="button-row">
              <button
                type="button"
                disabled={!versionData || !expansion}
                onClick={() =>
                  versionData &&
                  expansion &&
                  downloadFile(
                    "flattened-results.json",
                    exportResultsAsJson(expansion.flat, versionData),
                    "application/json",
                  )
                }
              >
                JSON
              </button>
              <button
                type="button"
                disabled={!versionData || !expansion}
                onClick={() =>
                  versionData &&
                  expansion &&
                  downloadFile(
                    "flattened-results.csv",
                    exportResultsAsCsv(expansion.flat, versionData),
                    "text/csv",
                  )
                }
              >
                CSV
              </button>
              <button
                type="button"
                disabled={!versionData || !expansion}
                onClick={() =>
                  versionData &&
                  expansion &&
                  downloadFile(
                    "flattened-results.txt",
                    exportResultsAsText(expansion.flat, versionData),
                    "text/plain",
                  )
                }
              >
                Text
              </button>
            </div>
          </div>

          <div className="toolbar">
            <label className="field grow">
              <span>Search</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Filter by item name or id"
              />
            </label>
            <label className="field">
              <span>Sort</span>
              <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                <option value="quantity">Quantity</option>
                <option value="stacks">Stacks</option>
                <option value="name">Name</option>
              </select>
            </label>
          </div>

          {aggregatePacking ? (
            <div className="summary-grid">
              <div className="summary-card">
                <span>Total stacks</span>
                <strong>{numberFormat.format(aggregatePacking.totalStacks)}</strong>
              </div>
              <div className="summary-card">
                <span>Collation mode</span>
                <strong>{selectedCollationLabel}</strong>
              </div>
              <div className="summary-card">
                <span>Dedicated shulkers</span>
                <strong>{numberFormat.format(aggregatePacking.totalShulkers)}</strong>
              </div>
              <div className="summary-card">
                <span>Chest slots</span>
                <strong>{numberFormat.format(aggregatePacking.totalChestSlots)}</strong>
              </div>
              <div className="summary-card">
                <span>Chests / Double chests</span>
                <strong>
                  {numberFormat.format(aggregatePacking.totalChests)} /{" "}
                  {numberFormat.format(aggregatePacking.totalDoubleChests)}
                </strong>
              </div>
              <div className="summary-card">
                <span>Inventories</span>
                <strong>{numberFormat.format(aggregatePacking.inventoriesNeeded)}</strong>
              </div>
            </div>
          ) : null}

          {expansion?.issues.length ? (
            <div className="issue-list">
              {expansion.issues.map((issue) => (
                <p key={`${issue.key}-${issue.message}`} className="callout warning">
                  {issue.message}
                </p>
              ))}
            </div>
          ) : null}

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th />
                  <th>Material</th>
                  <th>Items</th>
                  <th>Packed</th>
                  <th>Stack Size</th>
                  <th>Occupied Stacks</th>
                  <th>Shulkers</th>
                  <th>Chests</th>
                  <th>Double Chests</th>
                </tr>
              </thead>
              <tbody>
                {versionData && filteredRows.length > 0 ? (
                  filteredRows.map(({ entry, packing, stackSize }) => (
                    <tr key={entry.id}>
                      <td>
                        <MaterialIcon
                          entry={entry}
                          version={selectedVersion}
                          versionData={versionData}
                        />
                      </td>
                      <td>
                        <div className="item-name">{entry.displayName}</div>
                        <div className="item-id">{entry.id}</div>
                      </td>
                      <td>{numberFormat.format(entry.quantity)}</td>
                      <td>{packing.collations[collationMode].display}</td>
                      <td>{numberFormat.format(stackSize)}</td>
                      <td>{numberFormat.format(packing.stacks)}</td>
                      <td>{numberFormat.format(packing.shulkers)}</td>
                      <td>{numberFormat.format(packing.chests)}</td>
                      <td>{numberFormat.format(packing.doubleChests)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={9} className="empty-state">
                      Paste or load JSON to see raw-material results.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <section className="panel breakdown-panel">
        <div className="section-heading">
          <h2>Breakdown Tree</h2>
          <button type="button" onClick={() => setShowBreakdown((value) => !value)}>
            {showBreakdown ? "Collapse" : "Expand"}
          </button>
        </div>
        {showBreakdown && expansion ? (
          <TraceTree node={expansion.trace} />
        ) : (
          <p className="empty-state">Breakdown view is hidden.</p>
        )}
      </section>
    </div>
  );
}
