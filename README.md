# HCS Material Research Kit

**A local-first virtual materials research studio.** Build and validate atomic structures, run
documented classical calculations — in the browser, on the desktop, or from a CLI — and export a
reproducible research record with provenance.

> Made with love by **hcsmedia** and **timfromhcs**.

**Repository:** https://github.com/timfromhcs/hcs-material-research-kit
**Release:** https://github.com/timfromhcs/hcs-material-research-kit/releases/tag/v0.4.0 (`b8e8186`)
**Live studio:** https://hcs-material-research-kit.vercel.app — serves the **v0.3.0** build; v0.4.0 is not deployed yet.

| Gate           | Evidence             | Scope                                         |
| -------------- | -------------------- | --------------------------------------------- |
| TypeScript     | 208 tests / 21 files | local, v0.4.0                                 |
| Rust           | 8 tests              | local, Rust 1.96, v0.4.0                      |
| Python/MCP     | 53 tests             | local, Python 3.13, v0.4.0                    |
| Playwright E2E | 10 tests             | last verified on the v0.3.0 production bundle |
| CI             | see `STATUS.md`      | last executed runs are labelled v0.3.0        |

---

## What this is (v0.4.0 "Geometry & FAIR")

A working local-first workbench, not a mock-up and not a cloud service. Every number carries its
model, units, assumptions, limitations and backend. Unsupported functionality is refused with a
typed reason rather than faked.

| Capability                                                             | State                        | Evidence                                                    |
| ---------------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------- |
| **Stillinger–Weber silicon** — two- and three-body classical potential | Implemented                  | analytic forces vs numerical gradient, lattice scan, NVE    |
| **Lennard-Jones noble gases** — energy, FIRE relaxation, MD, RDF       | Implemented                  | force-vs-gradient, energy conservation, RDF coordination 12 |
| **NVE and Langevin NVT** — BAOAB, bit-reproducible thermostat          | Implemented                  | target temperature, equipartition, bit-exact resume         |
| **Miller-index slabs** — orthogonal cells, low-index planes            | Implemented (subset)         | Si(100)/Si(111) geometry suite; no surface energy claimed   |
| **Cubic elastic constants** — C11/C12/C44 from energy curvature        | Implemented (classical)      | strain-factor checks, symmetry and Born flags               |
| **Lattice-metric symmetry** — system, centering, primitive cell        | Implemented (labeled)        | species-preserving centering tests; no space-group claim    |
| **RO-Crate 1.3 export** — project → JSON-LD crate                      | Implemented                  | descriptor/root tests, SHA-256 over exact files             |
| **Powder XRD** — structure factor, 99 form factors, multiplicity       | Implemented                  | Si 111/220/311 at 28.44°/47.30°/56.12°, ZnO 002 at 34.42°   |
| **WebGPU kernel** — WGSL Lennard-Jones single-point energy/forces      | Implemented                  | ΔE 2.83e-6 eV, ΔF 1.93e-7 eV/Å vs f64 CPU                   |
| **MD checkpoint and restart** — `hcs-sim --resume`                     | Implemented                  | resumed run is bit-identical to a continuous run            |
| **`.hcsproj` archive** with checksums and path safety                  | Implemented                  | tamper/traversal tests in TS and Python                     |
| **Desktop app** — Tauri 2, NSIS + MSI                                  | Implemented (unsigned)       | built and launched for v0.3.0 on Windows                    |
| **Python CLI** (`hcs-materials`), **Node CLI** (`hcs-sim`)             | Implemented                  | 53 Python tests, 12 CLI tests                               |
| **MCP server** — stdio + loopback Streamable HTTP                      | Implemented                  | 10 tools, official-client round-trip                        |
| **OPTIMADE 1.3 import** — cached, rate-limited, provenance             | Implemented (Python/desktop) | live COD query, 10 tests                                    |
| DFT, LAMMPS, ML potentials, uMLIP inference, NPT, full space groups    | **Not implemented**          | adapter boundary documented; never faked                    |

The browser, desktop, CLI and Python editions share schemas, file formats, workflows and
provenance. They do **not** share every solver: the browser has no Python engines, the Python
package does not embed the TypeScript kernels, and OPTIMADE needs a local connector because
providers send no CORS headers.

## Install and run

### Browser

Open the live studio. Nothing is uploaded; computation runs in a Web Worker and results stay in
your browser. Browser storage can be evicted — export an archive for long-term work.

### From source

```bash
# npm 11 is required (npm 10 cannot resolve the Vitest 5 peer graph)
npm install
npm run build
npm run dev            # studio at http://localhost:5173

npm run verify         # format + typecheck + unit + Rust + build + E2E
npm run verify:full    # the above plus Python
```

Individual gates: `npm test`, `npm run test:rust`, `npm run test:python`, `npm run test:e2e`.

Python package:

```bash
python -m venv python/hcs_materials/.venv
python/hcs_materials/.venv/bin/pip install -e "python/hcs_materials[dev]"
python/hcs_materials/.venv/bin/python -m pytest python/hcs_materials/tests
```

### Desktop

Tauri 2 bundles are produced by `.github/workflows/desktop.yml`. The v0.3.0 Windows NSIS and MSI
installers were built and launched locally; they are **unsigned**, so SmartScreen will warn.
No desktop binary was built in the v0.4.0 workspace.

## Three real workflows

1. **Silicon with a many-body potential.** Create **Silicon (diamond)**, build a 2×2×2 supercell
   (64 atoms — the smallest cell that supports the SW cutoff), run a single-point energy:
   −4.3365 eV/atom, with the 1985 parameter source in the provenance. The 1×1×1 cell is refused.
2. **Liquid argon with a thermostat.** Create fcc argon (108 atoms), choose **NVT — Langevin**,
   target 300 K, friction 10/ps. The result reports realised temperature, ensemble, friction and
   the stochastic nature of one trajectory.
3. **Import, diffract, export.** `hcs-materials optimade search --provider cod --filter 'nelements=2' --limit 3 --out ./imported`
   writes validated HCS structures with provider, record id and licence. Open one in the studio:
   the Powder XRD panel shows peaks and exports CSV.

New in 0.4.0, from the CLI:

```bash
hcs-sim slab tests/fixtures/structures/silicon.cif --miller 1,1,1 --layers 2 --vacuum 10 --out si111.cif
hcs-sim symmetry tests/fixtures/structures/silicon.cif --json
hcs-sim elastic ar.json --model lj.noble-gases.v1 --json
hcs-sim rocrate --archive project.hcsproj --out crate
```

## Scientific honesty rules enforced in code

- Results carry fidelity, units, model id, parameters, convergence, limitations and the backend
  that produced them (`cpu`, `wasm`, `webgpu`); `ResultBundle` cannot omit limitations.
- Engines are selectable only when implemented. Planned engines are listed separately and cannot
  run; uMLIP adapters have a documented boundary, model card requirements and a typed refusal.
- Unknown elements, undeclared models, truncated many-body cutoffs, non-cubic elastic requests and
  unsupported slab planes are refused with a reason, never silently approximated.
- NPT is refused: there is a thermostat but no barostat. Symmetry is metric-only, never a
  space-group claim. Elastic tensors are finite differences of a classical model.
- WebGPU results are cross-checked against the f64 CPU kernel before display; provenance records
  `float32` for the GPU path. `.hcsproj` and RO-Crate files carry integrity digests and reject
  unsafe paths. No DOI, experimental provenance or laboratory proof is invented.

## Verification

**Executed in the v0.4.0 workspace (Linux container, Node 24.22.1, npm 11.19.1, Rust 1.96):**

```text
npm test              208 tests / 21 files pass
npm run test:rust       8 tests pass
npm run test:python    53 tests pass
npm run fmt:check      clean
```

Raw output and the E2E result are recorded in `docs/plan/evidence/v0.4.0-gates.txt`.

**Last independently verified at v0.3.0 (Windows 11, Node 22, Python 3.14, Chrome 144):** 10/10
Playwright tests on the production bundle, NSIS + MSI launched, WebGPU adapter present.
CI links and dates are in `STATUS.md`; they are labelled with the release they belong to.

Key scientific checks: forces equal −∇E (< 1e-5 relative), SW diamond −4.3365 eV/atom, NVE drift
< 1e-3 eV/atom, NVT within 10 % of target with bit-exact resume, TS↔Rust agreement 1e-10 eV,
WebGPU↔CPU 2.83e-6 eV, Si XRD ±0.05°, fcc Ar elastic constants C11 3.0156 / C12 1.5078 /
C44 1.5078 GPa with symmetry and Born checks passing.

## Repository layout

```text
apps/web                 React studio (static Vite) — local computation only
apps/desktop             Tauri 2 shell and bundle configuration
packages/contracts       Canonical JSON Schemas + Ajv validators
packages/core            Domain model, IO, kernels (LJ, SW, XRD, MD, elastic), symmetry, slabs,
                         RO-Crate export, jobs, archives
packages/ui              Design tokens + accessible primitives
packages/visualization   Three.js viewer, accessible SVG plots
packages/wasm            WASM loader + committed hcs_compute.wasm
packages/webgpu          WGSL LJ kernel and availability probe
packages/cli             hcs-sim: local simulation runner and analysis commands
crates/compute-core      Rust CPU kernel, parity-tested against TS
python/hcs_materials     CLI, OPTIMADE client, project archives, MCP server
schemas/                 Single source of truth for contracts
tests/fixtures           Structures and cross-language reference outputs
docs/                    Science, architecture, decisions, security, tutorials, plans
```

## Status and limits

Read `STATUS.md` for evidence and `ROADMAP.md` for gates. Read
`docs/plan/2026-11-29-v0.4.0-continuation.md` before continuing work. The main limits are:
classical potentials only, O(N²) kernels, no barostat, GPU limited to single-point jobs,
metric-only symmetry, unsigned desktop binaries, browser storage that can be evicted, loopback-only
MCP HTTP, and Chromium-only E2E coverage.

## License

MIT for the code. Model parameters, third-party engines, datasets and checkpoints carry their own
licences and are never bundled blindly. See `docs/engines/engine-registry.md`,
`docs/research/umlip-2026.md` and `CITATION.cff`.
