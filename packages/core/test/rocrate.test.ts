import { describe, expect, it } from "vitest";
import {
  createCrystal,
  createProjectMeta,
  makeSupercell,
  runJob,
  sha256Hex,
  structureHash,
  type ProvenanceRecord,
  type SimulationSpec,
} from "@hcs-materials/core";
// The new module is not in the prebuilt dist yet; import it from source so the
// test is runnable before the coordinator's central integration/rebuild.
import { createRoCrate } from "../src/rocrate.js";

type GraphEntity = Record<string, any>;

const NOW = new Date("2026-11-29T12:34:56.000Z");

function setup() {
  const structure = makeSupercell(createCrystal({ prototype: "fcc", a: 5.3, species: ["Ar"] }), {
    na: 2,
    nb: 2,
    nc: 2,
  });
  const spec: SimulationSpec = {
    schema_version: "1.0.0",
    task_id: "task_a",
    task_type: "energy.evaluate",
    structure_ref: {
      structure_id: structure.structure_id,
      structure_hash: structureHash(structure),
    },
    engine_id: "hcs.lj-reference",
    model_id: "lj.noble-gases.v1",
    fidelity_level: "classical_model",
    parameters: {},
  };
  const outcome = runJob({ spec, structure, projectId: "project_demo" });
  const project = createProjectMeta({
    name: "Argon demo",
    description: "Argon RO-Crate demo",
    projectId: "project_demo",
    now: NOW,
  });
  const provenance: ProvenanceRecord = {
    ...outcome.provenance!,
    method: { ...outcome.provenance!.method, name: "Lennard-Jones pair potential" },
    inputs: {
      ...outcome.provenance!.inputs,
      dataset_refs: [
        {
          provider: "https://example.org/optimade",
          record_id: "mp-1234",
          uri: "https://example.org/optimade/v1/structures/mp-1234",
          retrieved_at: "2026-11-01T00:00:00.000Z",
        },
      ],
    },
  };
  return { structure, spec, outcome, project, provenance };
}

function baseInput() {
  const { structure, spec, outcome, project, provenance } = setup();
  return {
    project,
    structures: [structure],
    jobs: [{ spec, job: outcome.job, result: outcome.result, provenance }],
    reports: { "notes.txt": "hello\n" },
    now: NOW,
  };
}

function graphOf(metadata: Record<string, unknown>): GraphEntity[] {
  return metadata["@graph"] as GraphEntity[];
}

describe("RO-Crate 1.3 export", () => {
  it("emits the exact 1.3 descriptor, root entity and MUST properties", () => {
    const { metadata } = createRoCrate(baseInput());
    const graph = graphOf(metadata);
    const descriptor = graph.find((entity) => entity["@id"] === "ro-crate-metadata.json")!;
    const root = graph.find((entity) => entity["@id"] === "./")!;

    expect(metadata["@context"]).toBe("https://w3id.org/ro/crate/1.3/context");
    expect(descriptor["@type"]).toBe("CreativeWork");
    expect(descriptor.about).toEqual({ "@id": "./" });
    expect(descriptor.conformsTo).toEqual({ "@id": "https://w3id.org/ro/crate/1.3" });

    expect(root["@type"]).toBe("Dataset");
    expect(root.name).toBe("Argon demo");
    expect(root.description).toBe("Argon RO-Crate demo");
    expect(root.datePublished).toBe("2026-11-29T12:34:56.000Z");
    expect(root.license).toEqual({ "@id": "https://opensource.org/licenses/MIT" });
    expect(
      graph.some(
        (entity) =>
          entity["@id"] === "https://opensource.org/licenses/MIT" &&
          entity["@type"] === "CreativeWork" &&
          typeof entity.name === "string",
      ),
    ).toBe(true);
  });

  it("lists only present files in hasPart and hashes the exact file text", () => {
    const { metadata, files } = createRoCrate(baseInput());
    const graph = graphOf(metadata);
    const root = graph.find((entity) => entity["@id"] === "./")!;
    const partIds = (root.hasPart as Array<{ "@id": string }>).map((part) => part["@id"]);

    expect(partIds.length).toBeGreaterThan(0);
    for (const id of partIds) expect(typeof files[id]).toBe("string");

    const fileEntities = graph.filter((entity) => entity["@type"] === "File");
    expect(fileEntities).toHaveLength(partIds.length);
    for (const entity of fileEntities) {
      expect(entity.sha256).toBe(sha256Hex(files[entity["@id"]]!));
      expect(entity.encodingFormat).toBe(
        entity["@id"].endsWith(".json") ? "application/json" : "text/plain",
      );
    }
    expect(typeof files["ro-crate-metadata.json"]).toBe("string");
    // The descriptor is deliberately not a payload File and not in hasPart.
    expect(partIds).not.toContain("ro-crate-metadata.json");
    expect(JSON.parse(files["ro-crate-metadata.json"]!)).toEqual(metadata);
  });

  it("maps provenance model ids and OPTIMADE dataset refs without inventing a DOI", () => {
    const { metadata } = createRoCrate(baseInput());
    const graph = graphOf(metadata);
    const dataset = graph.find((entity) => entity.provider === "https://example.org/optimade")!;

    expect(dataset).toBeDefined();
    expect(dataset["@type"]).toBe("Dataset");
    expect(dataset.name).toBe("mp-1234");
    expect(dataset.url).toBe("https://example.org/optimade/v1/structures/mp-1234");
    expect(graph.some((entity) => entity["@id"] === "#model/lj.noble-gases.v1")).toBe(true);
    const serialized = JSON.stringify(graph);
    expect(serialized).not.toMatch(/10\.\d{4,9}\//);
  });

  it("warns about missing provenance and results and emits no dangling entities", () => {
    const input = baseInput();
    const { metadata, warnings } = createRoCrate({
      ...input,
      jobs: [{ spec: input.jobs[0]!.spec, job: input.jobs[0]!.job }],
    });
    const text = warnings.join(" ");
    expect(text).toMatch(/no provenance/);
    expect(text).toMatch(/no result/);
    const ids = graphOf(metadata).map((entity) => entity["@id"] as string);
    expect(ids.some((id) => id.startsWith("#result/"))).toBe(false);
    expect(ids.some((id) => id.startsWith("#model/"))).toBe(false);
    expect(ids.some((id) => id.startsWith("#optimade/"))).toBe(false);
  });

  it("is byte-identical for the same input and injected now", () => {
    const input = baseInput();
    const a = createRoCrate(input);
    const b = createRoCrate({ ...input, now: new Date(NOW.getTime()) });
    expect(a.files).toEqual(b.files);
    expect(a.warnings).toEqual(b.warnings);
    expect(JSON.stringify(a.metadata)).toBe(JSON.stringify(b.metadata));
    expect(a.files["ro-crate-metadata.json"]).toBe(b.files["ro-crate-metadata.json"]);
  });

  it("rejects unsafe report keys", () => {
    const input = baseInput();
    expect(() => createRoCrate({ ...input, reports: { "../evil": "x" } })).toThrow(/Unsafe/);
    expect(() => createRoCrate({ ...input, reports: { "C:\\x": "x" } })).toThrow(/Unsafe/);
    expect(() => createRoCrate({ ...input, reports: { "/etc/passwd": "x" } })).toThrow(/Unsafe/);
  });

  it("produces parseable JSON with unique @graph ids", () => {
    const { files } = createRoCrate(baseInput());
    const doc = JSON.parse(files["ro-crate-metadata.json"]!);
    expect(doc["@context"]).toBe("https://w3id.org/ro/crate/1.3/context");
    const ids = doc["@graph"].map((entity: GraphEntity) => entity["@id"]);
    expect(ids.length).toBeGreaterThan(3);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entity of doc["@graph"]) expect(typeof entity["@id"]).toBe("string");
  });
});
