# Current Status

**Date:** 2026-11-29
**Branch:** `main` — release commit `b8e8186`, fast-forwarded from `kilo/focused-port-yj3` (based on `ceaa09a`) and pushed to `origin/main`.
**Repository:** https://github.com/timfromhcs/hcs-material-research-kit
**Version:** 0.4.0 "Geometry & FAIR" — closes the two items v0.3.0 explicitly deferred.

## What changed in 0.4.0

- **Miller-index slabs** (`makeSlab`): ideal, unreconstructed slabs for orthogonal cells and
  low-index planes, with explicit vacuum, `pbc = [true, true, false]`, deterministic sites and a
  20 000-atom guard. Hexagonal cells and unsupported indices are refused.
- **Cubic elastic constants** (`computeCubicElasticConstants`): C11/C12/C44 and the bulk modulus
  from central finite differences of the named classical potential, with a documented tensorial
  shear convention, a symmetry cross-check and Born-stability flags.
- **Lattice-metric symmetry** (`analyzeLatticeSymmetry`): crystal-system label, P/I/F/C centering
  candidates and primitive-cell reduction. Explicitly metric-only: no space-group symbol,
  number or Wyckoff positions.
- **RO-Crate 1.3 export** (`createRoCrate`) plus `hcs-sim rocrate --archive <file> --out <dir>`:
  descriptor, root `Dataset`, `hasPart` file entities, SHA-256 digests (an HCS extension term),
  provenance/model/OPTIMADE dataset entities and warnings for every omission.
- **CLI**: `slab`, `symmetry`, `elastic`, `rocrate`, each with `--json` and non-zero exit on refusal.
- **Research and boundary docs**: uMLIP families and a native-only adapter design with mandatory
  model cards and an honest unavailable state. No ML potential is implemented.
- **Metadata fix**: `CITATION.cff` now cites 0.4.0 and the real release date instead of 0.2.0.

## Working product surfaces

- **Browser studio** (`apps/web`): Dashboard, Structure Studio, Simulation Workbench, Jobs,
  Data & Provenance, Settings. Static Vite build, HashRouter, EN/DE/FR, dark/light, command
  palette (Ctrl/Cmd-K), responsive to 390 px. The footer and Settings show `CORE_VERSION`.
- **Structure Studio**: nine prototypes, CIF/POSCAR/XYZ/extXYZ/HCS import, supercells,
  substitution, vacancies, atom editing, distance/angle measurement, a WebGL2 viewer, powder XRD
  with CSV export, and in 0.4.0 slab/symmetry/elastic panels backed by the real kernels.
- **Simulation Workbench**: engine/model selection, single point, FIRE relaxation, NVE and Langevin
  NVT MD, trajectory, RDF, MSD, Web Worker execution, progress, hard cancel and reports.
- **Desktop app** (`apps/desktop`): Tauri 2.12, the same studio, one read-only `app_info` command,
  explicit CSP, unsigned NSIS + MSI (built and launched for v0.3.0 on Windows; not rebuilt here).
- **Node CLI** (`hcs-sim`): inspect, engines, run (CPU/WASM), status/result/provenance/report/log,
  trajectory and `checkpoint.json` with `--resume`; new slab/symmetry/elastic/rocrate commands.
- **Python CLI** (`hcs-materials`): doctor, hardware, engines, structure/project operations,
  reports, OPTIMADE providers/info/search/fetch.
- **MCP server** (`hcs-materials-mcp`): stdio and loopback Streamable HTTP, 10 tools, 2 resources,
  2 prompts, approval-gated and budgeted simulation runs.
- **Rust crate / WASM / WebGPU**: parity-tested CPU reference kernel, WASM kernel with a buffer
  arena, WGSL single-point LJ kernel with a mandatory f64 CPU cross-check.
- **Automated E2E suite** (`tests/e2e`): ten Playwright tests against the production bundle.

## Completed capabilities

- Canonical JSON Schema contracts (7 schemas) with TypeScript and Python validation.
- Structure identity hashing stable across TypeScript, Rust and Python.
- Periodic cell mathematics, minimum-image distances and validation checks.
- Switched Lennard-Jones and Stillinger–Weber silicon kernels with analytic forces.
- BAOAB Langevin NVT with bit-identical checkpoint/resume; NPT is refused (no barostat).
- Reusable WASM buffer arena; WebGPU buffer lifecycle with explicit destruction.
- Job state machine, structured events, provenance records, fidelity labels and typed refusals.
- `.hcsproj` archives with checksums, size limits and path-traversal rejection.
- OPTIMADE 1.3 client with allow-list, cache, rate limiting and per-record provenance.
- Geometry-only slab builder, labeled lattice-metric report, classical cubic elastic tensor.
- RO-Crate 1.3 metadata export with explicit integrity extension and omission warnings.
- `npm audit`: 0 vulnerabilities at the last release gate.

## Known limitations

- Only classical Stillinger–Weber silicon and Lennard-Jones noble gases; no DFT, ML potential,
  LAMMPS, CALPHAD, uMLIP inference or space-group detection.
- Slabs are restricted to orthogonal cells and low-index planes `(100)/(010)/(001)/(110)/(101)/(011)/(111)`
  and negatives. No hexagonal slabs, reconstruction, passivation, surface energy or relaxation.
- Elastic constants are finite-difference results for a cubic reference cell with a classical
  model; no stress tensor, relaxation, thermal terms, non-cubic tensor or experimental claim.
- Symmetry is lattice-metric only. Trigonal/hexagonal metrics are ambiguous; full space-group
  detection needs spglib. Centering candidates are not a Bravais-lattice determination.
- RO-Crate output has not been checked by an external validator; `sha256` is an HCS extension,
  not a core RO-Crate 1.3 term; no DOI or dataset licence is invented.
- O(N²) pair loops (O(N·z²) for SW triplets); UI limits 20 000 atoms for supercells, 5 000 for MD.
- NVE and Langevin NVT only; no barostat.
- WebGPU handles single-point energy/force jobs only; MD and relaxation stay on WASM/CPU.
- Desktop binaries are unsigned; Linux/macOS bundles are produced by CI, not on this machine.
- Browser storage can be evicted; there is no automatic backup.
- MCP HTTP is loopback-only with a shared bearer token, not OAuth or a remote service.
- OPTIMADE is not callable from the browser (providers send no CORS headers).
- E2E coverage is Chromium only; Firefox and Safari remain untested.

## Scientific validation evidence

| Check                                      | Result                                                                            | Where                                  |
| ------------------------------------------ | --------------------------------------------------------------------------------- | -------------------------------------- |
| LJ forces = −∇E                            | rel. deviation < 1e-5                                                             | `packages/core/test/lj.test.ts`        |
| SW forces = −∇E                            | max deviation < 1e-5 eV/Å                                                         | `packages/core/test/sw.test.ts`        |
| SW ideal diamond energy                    | −4.3365 eV/atom                                                                   | `packages/core/test/sw.test.ts`        |
| SW NVE conservation, 64 atoms              | < 1e-3 eV/atom over 200 steps                                                     | `packages/core/test/sw.test.ts`        |
| Langevin NVT target/equipartition          | within 10 % / ½k_BT                                                               | `packages/core/test/md.test.ts`        |
| NVT checkpoint/resume                      | bit-identical                                                                     | `packages/core/test/md.test.ts`        |
| WebGPU vs CPU (108 atoms)                  | ΔE 2.83e-6 eV, ΔF 1.93e-7 eV/Å                                                    | `docs/plan/evidence/webgpu-parity.txt` |
| Si XRD 111/220/311                         | 28.44° / 47.30° / 56.12° ±0.05                                                    | `packages/core/test/xrd.test.ts`       |
| TS ↔ Rust / WASM / Python                  | 1e-10 eV / 1e-10 eV / exact hash                                                  | parity tests                           |
| Si(100) slab                               | 8 atoms at 1 layer, 16 at 2; normal length = d·layers + vacuum                    | `packages/core/test/slab.test.ts`      |
| Si(111) slab                               | a·√2 surface edges, minimum pair distance 2.35 Å                                  | `packages/core/test/slab.test.ts`      |
| Slab refusals                              | hexagonal, bad indices, >20 000 atoms all typed                                   | `packages/core/test/slab.test.ts`      |
| Cubic elastic constants (fcc Ar, 32 atoms) | C11 3.0156 GPa, C12 1.5078, C44 1.5078, K 2.0104; symmetry true, Born stable true | `packages/core/test/elastic.test.ts`   |
| Elastic shear convention                   | ε23=ε32=δ/2 → V·C44·δ²; wrong amplitude gives 4×                                  | `packages/core/test/elastic.test.ts`   |
| Diamond Si metric symmetry                 | cubic, F candidate, 2-site primitive cell at V/4                                  | `packages/core/test/symmetry.test.ts`  |
| Rocksalt species check                     | Na↔Cl swap removes F candidate                                                    | `packages/core/test/symmetry.test.ts`  |
| RO-Crate 1.3 metadata                      | descriptor/root MUST fields, sha256 over exact file text, unique ids              | `packages/core/test/rocrate.test.ts`   |
| Full acceptance workflow                   | 10 Playwright tests (last verified at v0.3.0)                                     | `tests/e2e/workflow.spec.ts`           |

## Native hardware tested

- v0.3.0: Windows 11 x64, AMD Ryzen 7 7735HS, 24 GB RAM, Radeon 680M; NSIS and MSI installers
  built, launched and smoke-tested; WebGPU ran in Chrome 144.
- v0.4.0: this workspace is a Linux container. TypeScript (208 tests), Python (53) and Rust (8)
  gates were executed here; no Windows installer, GPU adapter or Tauri binary was built here.

## Browser/device matrix tested

- v0.3.0 production bundle: 10/10 Playwright tests on Chromium, including a 390 px viewport with
  zero horizontal overflow; Firefox/Safari not tested.
- v0.4.0: the E2E suite was re-run in this workspace after the new UI panels were wired; the exact
  result is recorded in `docs/plan/evidence/v0.4.0-gates.txt`. No manual device review was performed
  here.

## CI state

- Last executed CI runs are for **v0.3.0** and are labelled as such:
  - unit/build/parity: https://github.com/timfromhcs/hcs-material-research-kit/actions/runs/41818225953
  - desktop matrix: https://github.com/timfromhcs/hcs-material-research-kit/actions/runs/41818226014
- No CI run has been triggered for the v0.4.0 commit from this workspace. These links are **not**
  evidence for the new commit.

## Security/license state

- `npm audit`: 0 vulnerabilities at the last release gate; no secrets in the repository.
- MIT for HCS code; third-party notices per engine and dataset; model-weight licences are checked
  separately in `docs/research/umlip-2026.md` and never bundled blindly.
- Archive and file parsers are bounded and reject unsafe paths; RO-Crate export reuses the same
  path guard and refuses to write outside the chosen output directory.
- MCP simulation runs without a shell, with a fixed environment allow-list and workload budgets;
  HTTP binds loopback only and requires a bearer token.
- The uMLIP adapter design forbids silent downloads, shell interpolation and telemetry.

## Current blockers

1. No registry tokens: PyPI/npm publication remains a dry run plus tag-gated workflows.
2. Desktop code signing needs certificates unavailable here.
3. Vercel deployment depends on the account's 24 h deployment window; v0.4.0 is not deployed.
4. External scientific engines require licensed installations and isolated environments.
5. No external RO-Crate validator was run; no uMLIP model was evaluated.

## Next concrete tasks

1. Hexagonal and arbitrary high-index slabs with a dedicated geometry suite.
2. Full space-group detection through an spglib bridge, with a validation matrix.
3. Validate RO-Crate output with an external validator and add a profile if one exists.
4. Implement one real native uMLIP adapter only after model-card/license review and tests.
5. WebGPU MD/relax via an async job runner; NPT with a validated barostat.

## Release, merge and deployment evidence

- Release commit `b8e8186` was created on `kilo/focused-port-yj3` from `ceaa09a`, fast-forwarded
  into `main`, and pushed to `origin/main` (`ceaa09a..b8e8186`).
- Tag `v0.4.0` was created and pushed; the GitHub release is
  https://github.com/timfromhcs/hcs-material-research-kit/releases/tag/v0.4.0
  (published 2026-11-29T18:14:51Z). The tag points at the verified release commit; a
  documentation-only correction commit may follow on `main` without moving the tag.
- v0.3.0 production URL https://hcs-material-research-kit.vercel.app served the 2026-11-04 build
  and passed the 10-test Playwright smoke suite; its release is tagged `v0.3.0`.
- v0.4.0 has **no deployment evidence** in this workspace. Do not treat the v0.3.0 URL as a
  v0.4.0 preview.

## Handoff

- `docs/plan/2026-11-29-v0.4.0-continuation.md` is the working contract for the next agents:
  ownership, gates, explicit non-goals and a section to append as work closes.
