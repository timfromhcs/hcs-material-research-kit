# Exporting an HCS project as an RO-Crate

## What an RO-Crate is

[RO-Crate](https://www.researchobject.org/ro-crate/) is a way to package a research object so
that it can be understood without the application that created it. A crate is a directory with:

- a JSON-LD metadata file named `ro-crate-metadata.json`;
- payload files next to it, referenced by relative URIs;
- a **root data entity** (`./`) describing the whole object, with `hasPart` links to the files.

The entities in the JSON-LD `@graph` describe files, people, organisations, licences, methods and
datasets. RO-Crate does not prescribe an application-specific vocabulary: it gives a common shape
for describing what is in the package.

## Exact profile used

This exporter targets **RO-Crate 1.3**, the current specification at the time of writing
(verified against
[the official 1.3 root data entity page](https://www.researchobject.org/ro-crate/specification/1.3/root-data-entity.html)
on 2026-11-29). Older 1.1-era examples are not the target.

| Element                 | Value emitted                                                |
| ----------------------- | ------------------------------------------------------------ |
| `@context`              | `https://w3id.org/ro/crate/1.3/context`                      |
| descriptor `@id`        | `ro-crate-metadata.json`                                     |
| descriptor `@type`      | `CreativeWork`                                               |
| descriptor `about`      | `{"@id": "./"}`                                              |
| descriptor `conformsTo` | `{"@id": "https://w3id.org/ro/crate/1.3"}`                   |
| root `@id` / `@type`    | `./` / `Dataset`                                             |
| root MUST properties    | `name`, `description`, `datePublished` (ISO 8601), `license` |
| payload references      | `hasPart: [{"@id": "<relative path>"}, ...]`                 |

`datePublished` comes from the injected `now` parameter. With no `now`, the exporter uses the
current clock, so a fully deterministic export must inject it.

## Exporting from HCS

The builder lives in `@hcs-materials/core` and is pure TypeScript: no DOM, no Node `fs`, no
network. It returns text, not a ZIP; the caller decides where to write it.

```ts
import { createRoCrate } from "@hcs-materials/core";

const { metadata, files, warnings } = createRoCrate({
  project, // ProjectMeta from createProjectMeta()
  structures, // Structure[]
  jobs: [{ spec, job, result, provenance }],
  reports: { "notes.txt": "hello\n" },
  now: new Date("2026-11-29T12:34:56.000Z"), // deterministic
});

// files is a relative POSIX path -> exact text map. Write each entry below a
// single crate root directory; ro-crate-metadata.json is already included.
for (const [path, text] of Object.entries(files)) {
  // writeFile(join(crateRoot, path), text) — done by your host application
}
if (warnings.length) console.warn(warnings.join("\n"));
```

Inline the `metadata` object verbatim as `files["ro-crate-metadata.json"]` if you need to inspect
it; do not regenerate the file text separately, because each File entity's checksum is taken over
the exact text in `files`.

## How the mapping works

| HCS input                             | Crate output                                                                            |
| ------------------------------------- | --------------------------------------------------------------------------------------- |
| `project.name`                        | root `name`                                                                             |
| `project.description`                 | root `description`; if absent, neutral generated text describing the export             |
| `input.now` (or current time)         | root `datePublished`                                                                    |
| `structures/<id>.json`                | JSON payload + `File` entity (`application/json`)                                       |
| `simulations/<job>/input.json`        | `SimulationSpec`, JSON payload + `File` entity                                          |
| `simulations/<job>/status.json`       | `JobRecord`, JSON payload + `File` entity                                               |
| `simulations/<job>/result.json`       | `ResultBundle`, only when present, + `File` entity                                      |
| `simulations/<job>/provenance.json`   | `ProvenanceRecord`, only when present, + `File` entity                                  |
| `reports/<key>`                       | raw text payload + `File` entity (`text/plain`); keys are sorted                        |
| `provenance.method.model_id`          | local `CreativeWork` entity `#model/<id>`, described as a model id, not a citation      |
| `provenance.inputs.dataset_refs[]`    | `Dataset` entity with `name` (record id), `provider`, and `url` when a URI exists       |
| `result.quantities` / `result.series` | one `Dataset` summary with `variableMeasured` `PropertyValue` entries and a series note |
| MIT licence                           | root `license` link + a `CreativeWork` licence entity                                   |
| each payload file                     | `sha256` on its `File` entity (HCS extension term)                                      |

Details worth knowing:

- **JSON bytes are canonical.** `canonicalJson` sorts object keys recursively, and the `sha256`
  is computed with `sha256Hex` over the exact text stored in `files`. Re-exporting the same input
  with the same `now` gives byte-identical `metadata`.
- **The descriptor is not a payload.** `ro-crate-metadata.json` is in `files`, but it is not a
  `File` entity and not in `hasPart`: hashing it would be self-referential.
- **Paths are guarded.** Every path uses `isSafeArchivePath` from the `.hcsproj` writer. An
  unsafe report key (`../evil`, `C:\x`, `/etc/passwd`, an empty or `.`/`..` segment) throws an
  `Unsafe archive path rejected` error instead of writing outside the crate.
- **No silent omissions.** Missing results, missing provenance, missing descriptions, duplicate
  ids, malformed dataset refs and duplicate file paths are reported in `warnings`. Missing
  provenance/result entities are never left as dangling references.
- **`hasPart` only lists files actually present.** A job without a result has no `result.json`
  and no result-summary entity.

## What this does _not_ claim

- **No external validation.** The builder emits a document that follows the 1.3 shape above, but
  it has not been checked by an external RO-Crate validator. Do not describe an export as
  "validated RO-Crate" unless you actually ran such a validator.
- **No DOI, DataCite deposit or fabricated citation.** Dataset refs keep only the provider and
  record id the provenance already contains, plus its URI when present. No DOI is invented, and
  a model id is not presented as a literature citation.
- **`sha256` is an HCS extension.** It is not a core RO-Crate 1.3 term. The crate includes a
  local note entity (`#hcs-sha256-extension`) saying so; consumers should treat it as an HCS
  integrity digest, not a standard RO-Crate property.
- **No experimental provenance.** Result summaries explicitly say the quantities are model
  outputs, not experimental measurements. OPTIMADE records are described as computed inputs.
- **No licence transfer.** The MIT statement covers the HCS software and this crate's metadata;
  it does not assert the licence of an embedded dataset, model or third-party record.
- **No network calls.** The exporter never contacts an OPTIMADE provider or any other service.

## Worked example

Input: one synthetic structure, no jobs, one report, injected time. Output (abridged only where
indicated):

```json
{
  "@context": "https://w3id.org/ro/crate/1.3/context",
  "@graph": [
    {
      "@id": "ro-crate-metadata.json",
      "@type": "CreativeWork",
      "about": { "@id": "./" },
      "conformsTo": { "@id": "https://w3id.org/ro/crate/1.3" }
    },
    {
      "@id": "./",
      "@type": "Dataset",
      "name": "Argon demo",
      "description": "Argon RO-Crate demo",
      "datePublished": "2026-11-29T12:34:56.000Z",
      "license": { "@id": "https://opensource.org/licenses/MIT" },
      "hasPart": [{ "@id": "structures/struct_a.json" }, { "@id": "reports/notes.txt" }]
    },
    {
      "@id": "https://opensource.org/licenses/MIT",
      "@type": "CreativeWork",
      "name": "MIT License",
      "description": "The HCS software and this crate's metadata are distributed under the MIT License. This does not assert the licence of any embedded dataset, model or third-party record."
    },
    {
      "@id": "#hcs-sha256-extension",
      "@type": "CreativeWork",
      "name": "HCS sha256 extension term",
      "description": "The 'sha256' property on File entities is an HCS-specific extension term. It is not part of the core RO-Crate 1.3 vocabulary; it is an integrity digest of the exact file bytes in this crate."
    },
    {
      "@id": "structures/struct_a.json",
      "@type": "File",
      "name": "Structure struct_a",
      "encodingFormat": "application/json",
      "sha256": "0da7e2270989e2525b9bb7b64ca0a791a21f908017df16acef26eed1db695760"
    },
    {
      "@id": "reports/notes.txt",
      "@type": "File",
      "name": "Report notes.txt",
      "encodingFormat": "text/plain",
      "sha256": "5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03"
    }
  ]
}
```

The corresponding `files` entries include:

```text
structures/struct_a.json =
  {"lattice":{"vectors":[[4,0,0],[0,4,0],[0,0,4]]},"length_unit":"angstrom","pbc":[true,true,true],"schema_version":"1.0.0","sites":[],"structure_id":"struct_a"}
reports/notes.txt = "hello\n"
ro-crate-metadata.json = the JSON document above
```

For `reports/notes.txt` the hash is `sha256Hex("hello\n")`, i.e. the digest of the exact bytes
written to disk. That is the invariant checked by the test suite.

## Scope of this builder

It exports the object model that HCS already has; it does not infer facts that are not in that
model. In particular it does not turn a `classical_model` or `continuum_model` result into an
experimental observation, does not add authors, affiliations or funding, and does not claim a
space group, a validated potential or a published dataset that the input does not provide.
