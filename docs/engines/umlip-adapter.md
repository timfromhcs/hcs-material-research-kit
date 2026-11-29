# uMLIP adapter boundary — design only

**Status: NOT IMPLEMENTED.** As of v0.3.0 and the planned v0.4.0, no uMLIP adapter, checkpoint,
model card plugin, native bridge or validation suite exists in this repository. No uMLIP energy,
forces, stress, relaxation or MD result can be produced. This document is a **boundary design**
for a future _native-only_ plugin (desktop/CLI/Python edition); it is not an implemented API and
it does not request a code change. Research evidence is in `docs/research/umlip-2026.md`.

The v0.3.0 release deliberately ships no ML potential. `docs/plan/2026-11-04-v0.3.0-frontier.md`
§5 lists uMLIP inference as out of scope; §1 Q2 says not to advertise ML potentials in the
browser; `STATUS.md` §"Next concrete tasks (v0.4.0)" calls for an adapter boundary with a model
card and an honest unavailable state. `docs/engines/engine-registry.md` defines the "definition
of done" that any future engine must satisfy.

## 1. Where this sits today

`packages/core/src/engines.ts` currently contains:

```ts
export interface PlannedEngine {
  engine_id: string;
  name: string;
  provider: string;
  planned_tasks: string[];
  status: "not_implemented";
  note: string;
}
```

with one relevant entry, `engine_id: "mace"` (provider "ACE developers", tasks
`energy.evaluate`, `structure.relax`, `md.run`). `requireEngine()` throws
`Engine '<id>' is planned but not implemented in this build. Reason: <note>` for any id in
`PLANNED_ENGINES`. The registry page also mentions MatterSim and MatGL v3 as planned, but those
are **not** entries in `PLANNED_ENGINES` at this revision.

Mapping for a future implementation (no code changes here):

- A uMLIP plugin would first appear as additional `PlannedEngine` records with the same six
  fields and `status: "not_implemented"`. `note` must name the actual missing artefact, e.g. the
  pinned checkpoint, its hash, the element matrix or the validation suite.
- Promotion to an `EngineRecord` in `BUILTIN_ENGINES` is a code change by the coordinator, and
  only after the tests in §6 pass. It would need `schema_version`, `supported_tasks`, an explicit
  `supported_elements` matrix, `platforms` **without** `"browser"`, `execution_backends`,
  `precision_modes`, `model_ids`, `known_limits`, `validation_cases` with statuses/tolerances,
  `installation_state`, `installation_notes` and `docs_url`.
- `getEngine()`/`engineSupports()` only see `BUILTIN_ENGINES`; an unavailable adapter must never
  make a planned engine selectable in the UI or callable through MCP.
- `requireEngine()` accepts `installation_state` `"builtin"` or `"installed"` and rejects other
  states. A future adapter should therefore only register as `installed` after the checkpoint is
  present, hashed and validated; `"validated"` is an adapter-internal stronger state (§4), not a
  new value invented in `EngineRecord` here.

## 2. Interface sketch (TypeScript-like pseudocode)

Calculator-like, because both MACE and MatterSim expose ASE calculators and ASE's contract is
`implemented_properties` + `calculate()` writing a `results` dict. This is a _shape proposal_;
names are illustrative and no files implement it.

```ts
type UmlipState = "not_installed" | "installed" | "validated" | "unavailable";

type UmlipReason =
  | "no_native_runtime" // browser/no Python/no sidecar
  | "model_card_missing"
  | "checkpoint_missing"
  | "checksum_mismatch"
  | "license_not_accepted"
  | "unsupported_element"
  | "outside_training_domain"
  | "validation_incomplete"
  | "runtime_error";

interface Availability {
  state: UmlipState;
  reason?: UmlipReason;
  detail?: string; // names the missing component; never a silent fallback
}

interface UmlipCapabilities {
  engineId: string; // e.g. "umlip.mace-mp-0"
  modelId: string; // pinned checkpoint identity, not a floating "latest"
  tasks: readonly "energy.evaluate"[]; // relax/md only after separate validation
  outputs: readonly ("energy" | "forces" | "stress")[];
  elements: readonly string[]; // explicit symbols/Z from the model card
  platforms: readonly ("linux" | "macos" | "windows")[]; // native only
  precision: "float32" | "float64";
}

interface StructureLike {
  lattice: number[][]; // 3x3, rows are vectors
  fractional: number[][]; // or cartesian, documented once
  numbers: number[]; // atomic numbers
  pbc: [boolean, boolean, boolean];
}

interface EvaluationResult {
  energyEv: number;
  forcesEvPerAng: number[][];
  stressGpa?: number[][]; // only if declared in capabilities().outputs
  modelId: string;
  checkpointSha256: string;
  provenance: {
    engineId: string;
    modelCardVersion: string;
    backend: "native-python"; // actual backend, never an assumed one
    precision: "float32" | "float64";
    timestamp: string;
  };
}

class UmlipUnavailableError extends Error {
  reason: UmlipReason; // typed refusal consumed by jobs/UI/MCP
}

interface UmlipAdapter {
  readonly capabilities: UmlipCapabilities;
  availability(): Availability; // synchronous, no I/O, no network
  validate(card: ModelCard): Promise<Availability>; // explicit user action only
  evaluate(structure: StructureLike): Promise<EvaluationResult>;
  dispose(): void; // release sidecar/model memory
}

// Guard every entry point:
async function evaluate(adapter: UmlipAdapter, structure: StructureLike) {
  const state = adapter.availability();
  if (state.state !== "validated") {
    throw new UmlipUnavailableError(state.reason ?? "validation_incomplete", state.detail);
  }
  assertElementsCovered(structure.numbers, adapter.capabilities.elements);
  return adapter.evaluate(structure);
}
```

`capabilities()` and `availability()` must be cheap, side-effect-free and callable before any
model is loaded. `availability()` is the single source of truth used by the UI badge, the CLI
`engines` command and MCP; it must report the _adapter_ state, not merely whether a Python
executable exists. `evaluate()` returns typed amounts with units in the field names, plus enough
provenance to identify the exact checkpoint that produced the number.

## 3. Required model card fields

A model card is a checked-in, versioned file per checkpoint. It is not fetched at runtime.
Every field is mandatory; an empty value means the model cannot reach `installed`.

| Field                                         | Required content                                                                                                                               | Why                                                                                                                                                                |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`, `version`                             | Exact family/checkpoint name and version, e.g. `MatterSim-v1.0.0-5M`; no floating aliases when reporting results                               | MatterSim's README explicitly asks users to name the exact checkpoint.                                                                                             |
| `engineId`, `modelId`                         | Stable HCS plugin id and pinned model id                                                                                                       | Registry/provenance identity.                                                                                                                                      |
| `checkpointUrl`, `checkpointSha256`           | Source URL for documentation only, plus SHA-256 of the exact bytes; size in bytes                                                              | Enables verification and reproducibility; the URL is **not** used for automatic download.                                                                          |
| `codeLicense`, `weightLicense`, `dataLicense` | SPDX-style identifiers and URLs for code **and** weights; training-data terms or an explicit "not verified"                                    | MACE-MP is MIT/MIT, MACE-OFF23 is ASL weights, Prophet/TECE are MIT code + CC-BY-4.0 weights, PET is BSD-3-Clause. Licences differ per artefact.                   |
| `trainingDomain`                              | Datasets, level of theory, temperature/pressure range, phase scope, citation                                                                   | MatterSim's card states 0–5000 K, ≤1000 GPa and PBE-derived training; MACE warns its MPTrj raw energies are not comparable to compatibility-corrected MP energies. |
| `supportedElements`                           | Explicit list or Z-range, with any exceptions; refusal behaviour for other elements                                                            | No implicit "periodic table" claim from a README phrase.                                                                                                           |
| `validationSet`, `tolerance`                  | Named fixtures with reference values and per-property tolerances (energy eV/atom, forces eV/Å, stress GPa), plus failure status if unavailable | Mirrors the `validation_cases` shape in `EngineRecord`; the benchmark's own F1/κ metrics are not HCS validation.                                                   |
| `hardwareRequirements`                        | OS/arch, Python and PyTorch versions, RAM, GPU requirement or "CPU-capable", expected wall time                                                | MACE needs Python ≥3.11 + PyTorch ≥2.5; MatterSim ≥3.12; Prophet's registered benchmark environment is Python 3.14.                                                |
| `failureModes`                                | Out-of-domain elements/phases, surfaces/interfaces, long-range interactions, charge/spin, numerical instability on specific devices            | MatterSim says surfaces/interfaces are qualitative without fine-tuning and warns about Apple Silicon MPS; MACE documents compatibility caveats.                    |
| `acceptance`                                  | Explicit user acknowledgement of weight licence and out-of-scope uses                                                                          | Gate for the `not_installed → installed` transition.                                                                                                               |

## 4. Lifecycle

```text
not_installed ──(user supplies checkpoint + accepts card)──> installed
installed     ──(validation cases pass with recorded tolerances)──> validated
any state     ──(missing file / bad hash / unsupported runtime / bad fixture)──> unavailable (reason)
```

| State           | Meaning                                                                                | `capabilities()`         | `validate()`                                         | `evaluate()`                     |
| --------------- | -------------------------------------------------------------------------------------- | ------------------------ | ---------------------------------------------------- | -------------------------------- |
| `not_installed` | No local checkpoint or no accepted model card                                          | allowed (informational)  | refused: `checkpoint_missing` / `model_card_missing` | refused: `not_installed`         |
| `installed`     | Local checkpoint present, SHA-256 matches card, licence accepted                       | allowed                  | allowed                                              | refused: `validation_incomplete` |
| `validated`     | Required fixtures passed; tolerances recorded                                          | allowed                  | allowed (re-run)                                     | allowed                          |
| `unavailable`   | Explicit reason recorded (hash mismatch, no native runtime, unsupported element, etc.) | allowed (reports reason) | refused with reason                                  | refused with reason              |

Rules:

- Transitions are caused only by explicit local actions. **No silent download**, no auto-update,
  no "latest" checkpoint resolution, no background fetch of weights or model cards.
- A refusal is typed and names the missing component. The UI shows "not implemented / requires
  native plugin" rather than a disabled-but-mysterious control or an invented energy.
- Failure of one checkpoint does not fall back to another model, to a classical potential, or to
  a stub result. Cross-fallback would change the physics behind a recorded number.
- `installed` is not a scientific claim: only `validated` permits `evaluate()`.

## 5. Security and deployment constraints

- **Native-only.** No browser build, worker bundle or WASM/WebGPU path for uMLIP. The browser
  edition shows the unavailable state with the reason "requires native plugin"; it never tries to
  run a Python model or stream multi-hundred-megabyte weights.
- **No shell interpolation.** Invoke the user-configured Python/sidecar via an argv array with a
  fixed executable path from an allow-list; no `sh -c`, no string concatenation into a command,
  no environment inheritance beyond a fixed allow-list, and confined working directories.
- **Checksum verification.** Verify SHA-256 against the checked-in card before the file is loaded
  or handed to Python; reject `checksum_mismatch` with no fallback. Treat `.pth`/`.ckpt` as
  trusted-only artefacts after verification; do not unpickle anything obtained implicitly.
- **Offline-first.** All operations work with a locally supplied checkpoint and no network. Card
  URLs are documentation provenance, not runtime dependencies. No proxy, no telemetry, no
  crash report containing structures or results, no model-usage beacon.
- **Bounded resources.** File-size and memory ceilings, per-call timeout, hard cancellation and
  bounded output parsing (energy/forces arrays with shape checks), matching the job-layer budgets
  already used for classical engines.
- **No cross-engine silent substitution.** An unsupported element or domain is a typed refusal,
  not a fallback to Lennard-Jones or Stillinger–Weber.

## 6. Tests required before any claim of support

These are the gates a future implementation must pass; **none of them exists or has been run**.

1. Registry: planned engine is listed as `not_implemented`; `requireEngine()` throws with the
   model-card reason until the coordinator registers a validated `EngineRecord`.
2. Availability: `capabilities()`/`availability()` work without a checkpoint and perform no I/O;
   every state/reason is covered by a test, including `no_native_runtime` in the browser build.
3. No download: with networking stubbed/fail-closed, no test may fetch weights or cards; asserted
   by the adapter and by the CLI `engines` path.
4. Checksum: a corrupted checkpoint yields `checksum_mismatch` and never loads.
5. Licence: a card missing or not accepting the weight licence cannot leave `not_installed`.
6. Elements: an unsupported species is refused with the element named; no silent element mapping.
7. Domain: structures outside the declared phase/T/P scope are refused or labelled, never silently
   scored.
8. Numerical: energy, forces and stress match a published/reference fixture within the card's
   tolerances; forces equal −∇E by central differences; rigid translation leaves energy invariant.
9. Dynamics (only if `md.run` is claimed): NVE conservation on a documented cell and timestep;
   cancellation, checkpoint/restart and provenance identity across resumed runs.
10. Provenance: result records engine id, pinned `modelId`, checkpoint SHA-256, backend actually
    used, precision and limits; CSV/JSON export round-trips them.
11. Security: static assertion that no shell string is built; no network calls; bounded output on
    malformed sidecar output; workspace path confinement.
12. UI/MCP: no selectable uMLIP control until registration; the unavailable state renders the
    typed reason; no uMLIP tool is callable through MCP while planned.

Only after all gates pass, plus the registry's eight-step "definition of done", may documentation
say the engine is supported. Until then `STATUS.md` and the engine registry remain the truth:
**v0.3.0/v0.4.0 implement no uMLIP; no uMLIP result can be produced.**
