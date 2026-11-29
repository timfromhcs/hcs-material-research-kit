/**
 * Minimal, honest RO-Crate 1.3 export for an HCS project.
 *
 * The crate is assembled in memory: `metadata` is the ro-crate-metadata.json
 * JSON-LD document and `files` maps relative POSIX paths to their exact text.
 * Nothing here touches the filesystem, the network or a DOM API.
 *
 * Profile (verified against the official 1.3 specification on 2026-11-29):
 * - context: https://w3id.org/ro/crate/1.3/context
 * - descriptor: @id "ro-crate-metadata.json", @type CreativeWork,
 *   about {"@id":"./"}, conformsTo {"@id":"https://w3id.org/ro/crate/1.3"}
 * - root data entity: @id "./", @type Dataset, with name, description,
 *   datePublished and license, plus hasPart links to the payload files.
 *
 * `sha256` on File entities is an HCS-specific extension term. It is NOT part
 * of the core RO-Crate 1.3 vocabulary; see docs/tutorials/ro-crate.md.
 */

import type { ProjectMeta } from "./project.js";
import { isSafeArchivePath } from "./project.js";
import type {
  JobRecord,
  ProvenanceRecord,
  ResultBundle,
  SimulationSpec,
  Structure,
} from "./types.js";
import { canonicalJson, sha256Hex } from "./hash.js";

export const RO_CRATE_VERSION = "1.3" as const;
export const RO_CRATE_CONTEXT = "https://w3id.org/ro/crate/1.3/context";
export const RO_CRATE_PROFILE = "https://w3id.org/ro/crate/1.3";

const DESCRIPTOR_ID = "ro-crate-metadata.json";
const ROOT_ID = "./";
const MIT_LICENSE_ID = "https://opensource.org/licenses/MIT";
const SHA256_EXTENSION_ID = "#hcs-sha256-extension";

type Entity = Record<string, unknown>;

export interface RoCrateInput {
  project: ProjectMeta;
  structures: Structure[];
  jobs: Array<{
    spec: SimulationSpec;
    job: JobRecord;
    result?: ResultBundle;
    provenance?: ProvenanceRecord;
  }>;
  /** Relative POSIX paths (below reports/) to plain text. */
  reports?: Record<string, string>;
  /** Injected clock for deterministic exports. */
  now?: Date;
}

export interface RoCrateOutput {
  /** The ro-crate-metadata.json JSON-LD document. */
  metadata: Record<string, unknown>;
  /** Relative POSIX path -> exact text content; includes ro-crate-metadata.json. */
  files: Record<string, string>;
  warnings: string[];
}

export function createRoCrate(input: RoCrateInput): RoCrateOutput {
  const warnings: string[] = [];
  const files: Record<string, string> = {};
  const payload: Array<{ path: string; name: string; encodingFormat: string }> = [];
  const contextual: Entity[] = [];
  const ids = new Set<string>();

  /** Register an entity with a unique @id; report any collision instead of overwriting. */
  const register = (entity: Entity, source: string, target: Entity[]): void => {
    const id = entity["@id"];
    if (typeof id !== "string" || id.length === 0) {
      warnings.push(`Skipped an entity from ${source}: missing @id.`);
      return;
    }
    if (ids.has(id)) {
      warnings.push(`Skipped duplicate @graph entity '${id}' from ${source}.`);
      return;
    }
    ids.add(id);
    target.push(entity);
  };

  const putFile = (
    path: string,
    text: string,
    name: string,
    encodingFormat: "application/json" | "text/plain",
  ): void => {
    // The same path guard used by the .hcsproj archive: no absolute paths,
    // drive letters, backslashes, ".", ".." or empty segments.
    if (!isSafeArchivePath(path)) {
      throw new Error(`Unsafe archive path rejected: '${path}'`);
    }
    if (Object.prototype.hasOwnProperty.call(files, path)) {
      warnings.push(`Skipped duplicate crate file '${path}'.`);
      return;
    }
    files[path] = text;
    payload.push({ path, name, encodingFormat });
  };

  const putJson = (path: string, value: unknown, name: string): void => {
    // canonicalJson gives stable key order; the sha256 is taken over the exact
    // bytes that are written into `files`.
    putFile(path, canonicalJson(value), name, "application/json");
  };

  const addProvenanceEntities = (entry: RoCrateInput["jobs"][number], jobId: string): void => {
    const provenance = entry.provenance;
    if (!provenance) {
      warnings.push(
        `Job '${jobId}' has no provenance record; no model or dataset entity was emitted.`,
      );
      return;
    }

    const modelId = provenance.method?.model_id;
    if (modelId) {
      register(
        {
          "@id": `#model/${encodeURIComponent(modelId)}`,
          "@type": "CreativeWork",
          name: provenance.method?.name ?? modelId,
          description:
            `Computational model '${modelId}' used by HCS job '${jobId}'. ` +
            "This is a model identifier recorded in provenance, not a citation or DOI.",
        },
        `job '${jobId}' provenance method`,
        contextual,
      );
    }

    const refs = provenance.inputs?.dataset_refs ?? [];
    for (const [index, ref] of refs.entries()) {
      if (!ref || typeof ref.provider !== "string" || typeof ref.record_id !== "string") {
        warnings.push(`Job '${jobId}' dataset_ref #${index} is malformed and was skipped.`);
        continue;
      }
      const entity: Entity = {
        // When the provider supplies a URI it is the entity's @id and url.
        // Without one we only make a local fragment reference; no DOI or
        // external identifier is invented.
        "@id":
          typeof ref.uri === "string" && ref.uri
            ? ref.uri
            : `#optimade/${encodeURIComponent(ref.provider)}/${encodeURIComponent(ref.record_id)}`,
        "@type": "Dataset",
        name: ref.record_id,
        provider: ref.provider,
        description:
          `OPTIMADE record '${ref.record_id}' from provider '${ref.provider}', used as a ` +
          "computed simulation input. No experimental provenance is claimed.",
      };
      if (typeof ref.uri === "string" && ref.uri) entity["url"] = ref.uri;
      register(entity, `job '${jobId}' dataset_ref #${index}`, contextual);
    }
  };

  const addResultEntity = (result: ResultBundle | undefined, jobId: string): void => {
    if (!result) {
      warnings.push(`Job '${jobId}' has no result bundle; no result summary entity was emitted.`);
      return;
    }
    const quantities = Array.isArray(result.quantities) ? result.quantities : [];
    const series = Array.isArray(result.series) ? result.series : [];
    const variableMeasured = quantities.map((quantity) => {
      const property: Entity = {
        "@type": "PropertyValue",
        name: quantity.name,
        value: quantity.value,
        unitText: quantity.unit,
      };
      if (quantity.description) property["description"] = quantity.description;
      return property;
    });
    const seriesSummary = series
      .map((item) => `${item.name} (${item.x.length} points, ${item.y_unit} vs ${item.x_unit})`)
      .join("; ");

    register(
      {
        "@id": `#result/${encodeURIComponent(jobId)}`,
        "@type": "Dataset",
        name: `Computed result summary for job ${jobId}`,
        description:
          `Computed quantities from HCS simulation job '${jobId}'. ` +
          "These are model outputs, not experimental measurements." +
          (seriesSummary ? ` Series: ${seriesSummary}.` : ""),
        variableMeasured,
      },
      `job '${jobId}' result`,
      contextual,
    );
  };

  for (const [index, structure] of input.structures.entries()) {
    if (!structure || typeof structure.structure_id !== "string" || !structure.structure_id) {
      warnings.push(`Skipped structure #${index}: missing structure_id.`);
      continue;
    }
    putJson(
      `structures/${structure.structure_id}.json`,
      structure,
      `Structure ${structure.structure_id}`,
    );
  }

  for (const [index, entry] of input.jobs.entries()) {
    const jobId = entry?.job?.job_id;
    if (typeof jobId !== "string" || !jobId) {
      warnings.push(`Skipped job #${index}: missing job_id.`);
      continue;
    }
    const base = `simulations/${jobId}`;
    if (entry.spec) putJson(`${base}/input.json`, entry.spec, `Simulation input for job ${jobId}`);
    else warnings.push(`Job '${jobId}' has no simulation spec; no input.json was emitted.`);
    putJson(`${base}/status.json`, entry.job, `Job record for job ${jobId}`);

    if (entry.result) putJson(`${base}/result.json`, entry.result, `Result for job ${jobId}`);
    else warnings.push(`Job '${jobId}' has no result; no result.json was emitted.`);
    if (entry.provenance) {
      putJson(`${base}/provenance.json`, entry.provenance, `Provenance for job ${jobId}`);
    } else {
      warnings.push(`Job '${jobId}' has no provenance; no provenance.json was emitted.`);
    }

    addProvenanceEntities(entry, jobId);
    addResultEntity(entry.result, jobId);
  }

  const reportKeys = Object.keys(input.reports ?? {}).sort();
  for (const key of reportKeys) {
    const text = input.reports![key];
    if (typeof text !== "string") {
      warnings.push(`Skipped report '${key}': content is not text.`);
      continue;
    }
    // Throws on "../evil", "C:\\x", absolute paths, etc.
    putFile(`reports/${key}`, text, `Report ${key}`, "text/plain");
  }

  const description = input.project.description?.trim()
    ? input.project.description
    : `HCS project '${input.project.name}' (${input.project.project_id}) exported as an RO-Crate. ` +
      "It contains simulation inputs, job records and computed outputs; no experimental " +
      "measurements are claimed.";
  if (!input.project.description?.trim()) {
    warnings.push("Project has no description; a neutral generated description was used.");
  }

  const graph: Entity[] = [];
  register(
    {
      "@id": DESCRIPTOR_ID,
      "@type": "CreativeWork",
      about: { "@id": ROOT_ID },
      conformsTo: { "@id": RO_CRATE_PROFILE },
    },
    "RO-Crate descriptor",
    graph,
  );
  register(
    {
      "@id": ROOT_ID,
      "@type": "Dataset",
      name: input.project.name,
      description,
      datePublished: (input.now ?? new Date()).toISOString(),
      license: { "@id": MIT_LICENSE_ID },
      hasPart: payload.map((entry) => ({ "@id": entry.path })),
    },
    "root data entity",
    graph,
  );
  register(
    {
      "@id": MIT_LICENSE_ID,
      "@type": "CreativeWork",
      name: "MIT License",
      description:
        "The HCS software and this crate's metadata are distributed under the MIT License. " +
        "This does not assert the licence of any embedded dataset, model or third-party record.",
    },
    "license entity",
    graph,
  );
  register(
    {
      "@id": SHA256_EXTENSION_ID,
      "@type": "CreativeWork",
      name: "HCS sha256 extension term",
      description:
        "The 'sha256' property on File entities is an HCS-specific extension term. " +
        "It is not part of the core RO-Crate 1.3 vocabulary; it is an integrity digest " +
        "of the exact file bytes in this crate.",
    },
    "sha256 extension note",
    graph,
  );
  for (const entity of contextual) graph.push(entity);
  for (const entry of payload) {
    register(
      {
        "@id": entry.path,
        "@type": "File",
        name: entry.name,
        encodingFormat: entry.encodingFormat,
        sha256: sha256Hex(files[entry.path]!),
      },
      `file '${entry.path}'`,
      graph,
    );
  }

  const metadata: Record<string, unknown> = {
    "@context": RO_CRATE_CONTEXT,
    "@graph": graph,
  };
  // The descriptor is not itself a File entity and is not in hasPart: doing so
  // would make its sha256 self-referential.
  files[DESCRIPTOR_ID] = `${JSON.stringify(metadata, null, 2)}\n`;
  return { metadata, files, warnings };
}
