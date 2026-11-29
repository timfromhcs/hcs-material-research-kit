# uMLIP landscape — research note (2026-11-29)

**Accessed:** 2026-11-29, 17:52–17:58 UTC.
**Method:** `curl -LsS -m 25 <url>`. WebSearch was blocked (403) per the task environment note,
so no search integration was used. HTTP status codes below are the codes returned by `curl -w %{http_code}`;
redirects were followed. One repository was fetched with a shallow `git clone` (no HTTP status).
**Scope:** primary sources only (upstream READMEs/model cards, the ASE package, the benchmark
site and its repository). This note records what was actually retrieved. It does **not** change
any code or register any engine.

## 1. Source log

### Retrieved (200)

| URL                                                                                        | Status      | Date       | What the response contained                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------ | ----------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `https://matbench-discovery.materialsproject.org/`                                         | 200         | 2026-11-29 | MatBench Discovery single-page leaderboard shell (~508 kB HTML). The fetched HTML contains navigation, methodology text and a citation, **but no model names or metric values** — those are injected client-side. |
| `https://github.com/janosh/matbench-discovery`                                             | 200         | 2026-11-29 | Confirms the canonical upstream repository is `janosh/matbench-discovery` (the site footer links here).                                                                                                           |
| `https://github.com/janosh/matbench-discovery.git` (shallow clone)                         | git success | 2026-11-29 | HEAD `098d8eb99049d0cbd8f3b669f344c6f4b976b315`, committed 2026-11-29T09:33:18Z. Contains `readme.md`, `models/*/*.yml` metadata and the site source. All benchmark facts below cite this commit.                 |
| `https://raw.githubusercontent.com/ACEsuit/mace/main/README.md`                            | 200         | 2026-11-29 | MACE reference implementation README: requirements, installation, foundation-model table, ASE examples, license.                                                                                                  |
| `https://mace-docs.readthedocs.io/en/latest/`                                              | 200         | 2026-11-29 | MACE documentation landing page.                                                                                                                                                                                  |
| `https://raw.githubusercontent.com/microsoft/mattersim/main/README.md`                     | 200         | 2026-11-29 | MatterSim README: two checkpoints, Python ≥3.12, ASE `MatterSimCalculator`, limitations.                                                                                                                          |
| `https://raw.githubusercontent.com/microsoft/mattersim/main/MODEL_CARD.md`                 | 200         | 2026-11-29 | MatterSim model card: parameter counts, training-data size, T/P domain, MIT license, MAE table, out-of-scope uses.                                                                                                |
| `https://raw.githubusercontent.com/microsoft/mattergen/main/README.md`                     | 200         | 2026-11-29 | MatterGen README; it calls MatterGen "a generative model for inorganic materials design". It is **not** an interatomic potential and is not evidence for an energy/force engine.                                  |
| `https://ase-lib.org/`                                                                     | 200         | 2026-11-29 | New ASE community homepage; links to `https://docs.ase-lib.org/`.                                                                                                                                                 |
| `https://docs.ase-lib.org/`                                                                | 200         | 2026-11-29 | ASE documentation index.                                                                                                                                                                                          |
| `https://docs.ase-lib.org/ase/calculators/calculators.html`                                | 200         | 2026-11-29 | ASE "Calculators" page: `atoms.get_potential_energy()`, list of in-package and external calculators.                                                                                                              |
| `https://pypi.org/pypi/ase/json`                                                           | 200         | 2026-11-29 | ASE 3.30.0, `requires_python >=3.11`, wheel/sdist URLs.                                                                                                                                                           |
| `https://files.pythonhosted.org/.../ase-3.30.0-py3-none-any.whl`                           | 200         | 2026-11-29 | Wheel downloaded; `ase/calculators/calculator.py` read directly for the `Calculator` contract (below).                                                                                                            |
| `https://pymatgen.org/`                                                                    | 200         | 2026-11-29 | pymatgen homepage. No uMLIP capability claim was taken from it.                                                                                                                                                   |
| `https://matbench-discovery.materialsproject.org/_app/immutable/entry/payload.DSmR2FwN.js` | 200         | 2026-11-29 | 65-byte SvelteKit payload stub; contains no leaderboard data.                                                                                                                                                     |
| HEAD: MACE-MP-0 medium checkpoint                                                          | 200         | 2026-11-29 | `https://github.com/ACEsuit/mace-foundations/releases/download/mace_mp_0/2023-12-03-mace-128-L1_epoch-199.model` → final 200, `Content-Length: 44,422,970`, `application/octet-stream`.                           |
| HEAD: MatterSim-v1.0.0-5M checkpoint                                                       | 200         | 2026-11-29 | `https://github.com/microsoft/mattersim/raw/refs/heads/main/pretrained_models/mattersim-v1.0.0-5M.pth` → final 200, `Content-Length: 91,176,875`, `application/octet-stream`.                                     |
| HEAD: PET-OAM-XL checkpoint                                                                | 200         | 2026-11-29 | `https://huggingface.co/lab-cosmo/upet/resolve/main/models/pet-oam-xl-v1.0.0.ckpt` → final 200, `Content-Length: 2,920,687,712`, `application/octet-stream`.                                                      |

### Could not be retrieved (recorded, not worked around with guesses)

| URL                                                                                                                                 | Status                                                                | Consequence                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `https://raw.githubusercontent.com/materialsproject/matbench-discovery/main/README.md` (and `/master/`)                             | 404                                                                   | Wrong owner; canonical repo is `janosh/matbench-discovery`.                                    |
| `https://raw.githubusercontent.com/janosh/matbench-discovery/main/README.md`                                                        | 404                                                                   | Actual filename in the repo is lowercase `readme.md`; read via clone instead.                  |
| `https://api.github.com/repos/materialsproject/matbench-discovery`, `.../matgl`                                                     | 403                                                                   | No GitHub API access; no claim based on these.                                                 |
| `https://github.com/materialsproject/matbench-discovery`, `https://github.com/materialsproject/matgl`, `https://github.com/ase/ase` | 404                                                                   | These paths do not resolve from this environment; do not cite them.                            |
| `https://raw.githubusercontent.com/materialsproject/matgl/main/README.md`, `/master/README.md`, `main/README.rst`                   | 404                                                                   | MatGL v3 claims are **unverified** here.                                                       |
| `https://matgl.readthedocs.io/en/latest/`                                                                                           | 404                                                                   | No MatGL documentation retrieved.                                                              |
| `https://raw.githubusercontent.com/ase/ase/master/ase/calculators/calculator.py`, `/main/...`                                       | 404                                                                   | Used the official PyPI wheel instead; that source is primary.                                  |
| `https://ase.readthedocs.io/en/latest/ase.calculators.calculator.html`                                                              | 404                                                                   | That host serves a "Welcome to Read the Docs" placeholder (its root returned 200 but no docs). |
| `https://wiki.fysik.dtu.dk/ase/ase/calculators/calculator.html`                                                                     | redirect → `https://ase-lib.org/ase/calculators/calculator.html`, 404 | Used `docs.ase-lib.org` instead.                                                               |

## 2. Verified facts

### 2.1 Model families and scale

Parameter counts below are from `models/*/*.yml` in MatBench Discovery at commit `098d8eb`
unless another source is named.

| Model               | Parameters                    | Training data / domain                                                                                                | Code license                                                                                                                                | Weight license                                                                                                       |
| ------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| MACE-MP-0 (medium)  | 4,688,656                     | MPtrj; MACE README states 89 elements and 1.6 M bulk crystals                                                         | MIT (MACE README `## License`: "The MACE code is published and distributed under the MIT License", with different licenses for some models) | MIT (MatBench metadata; MACE README table also marks MACE-MP-0a/0b3/MPA-0 as MIT, OMAT/OFF/POLAR/MH families as ASL) |
| MatterSim-v1.0.0-5M | 4,549,142 (model card: 4.5 M) | Closed training set of 6 M structures (model card); 89 elements (MatBench metadata); 0–5000 K, ≤1000 GPa (model card) | MIT                                                                                                                                         | MIT                                                                                                                  |
| Prophet-OAME-MBD    | 62,296,064                    | MPtrj + OMat24 + sAlex + ELEMENTA                                                                                     | MIT                                                                                                                                         | CC-BY-4.0                                                                                                            |
| TECE-OAM-RRA-1.0    | 221,853,358                   | MPtrj + OMat24 + sAlex                                                                                                | MIT                                                                                                                                         | CC-BY-4.0                                                                                                            |
| EquFlashV2          | 44,890,492                    | MPtrj + OMat24 + sAlex                                                                                                | MIT                                                                                                                                         | CC-BY-4.0                                                                                                            |
| PET-OAM-XL          | 730,000,000                   | MPtrj + OMat24 + sAlex                                                                                                | BSD-3-Clause                                                                                                                                | BSD-3-Clause                                                                                                         |

The benchmark metadata records these as `lifecycle: active`. This says nothing about which model
currently ranks first (see §4).

MatterSim also ships `MatterSim-v1.0.0-1M` (model card: 880 K parameters, 3 M training
structures). The README says both checkpoints use the **M3GNet** architecture and that more
advanced versions are only available in Azure Quantum Elements. MACE's README describes MACE as
"higher order equivariant message passing" and lists MACE-MP, MACE-OFF23 (10 elements, SPICE v1,
ASL), MACE-Polar, MACE-MATPES and MACE-MH families. The MatterGen README was fetched and is
explicitly a generative model, not a potential.

### 2.2 Deployment requirements

- **MACE:** Python ≥3.11 and PyTorch ≥2.5; `pip install mace-torch`. CUDA acceleration can use
  `cuequivariance`; Apple Silicon GPU uses `--device=mps`. Models auto-download into
  `~/.cache/mace` (or under `$XDG_CACHE_HOME`). Foundation-model loaders are opt-in network
  tests in upstream CI (`MACE_CI_ALLOW_NETWORK=1`).
- **MatterSim:** Python ≥3.12; `pip install mattersim`; recommended clean conda/mamba
  environment; CUDA if available, CPU otherwise, with an explicit warning about numerical
  instability on Apple Silicon MPS. `MatterSimCalculator(load_path=..., device=...)` is an ASE
  calculator.
- **Prophet** metadata (MatBench, not an install guide): submitted runs used Python 3.11 and
  PyTorch 2.7.1; the registered benchmark environment uses Python 3.14 and installs optional
  CUDA kernels on Linux.
- **Benchmark harness:** MatBench Discovery's README badge states Python 3.14+.
- No fetched MACE/MatterSim source documents a browser, WASM or WebGPU inference path. That is
  an absence in the sources surveyed, not proof that no experimental port exists anywhere.

### 2.3 ASE interface (primary source)

From ASE 3.30.0 `ase/calculators/calculator.py` in the official wheel:

- `BaseCalculator.implemented_properties: list[str]` declares what a calculator can return.
- `BaseCalculator.calculate(atoms, properties, system_changes)` is abstract; `Calculator.calculate(atoms=None, properties=None, system_changes=all_changes)` is the method subclasses override.
- Results are written into a `self.results` dictionary; the docstring shows `energy`, `forces`, `stress`, `dipole`, `charges`, `magmom`, `magmoms`.
- `get_property(name, atoms=None, allow_calculation=True)` raises `PropertyNotImplementedError` for undeclared properties, invalidates the cache on changed atoms, and calls `calculate`.
- Both MACE and MatterSim expose ASE calculators (`mace_mp()`, `mace_off()`, `MatterSimCalculator`), so an adapter can be shaped around the same evaluate/energy/forces/stress contract without reimplementing the models.

### 2.4 Failure modes stated upstream

- MatterSim model card: "relatively low accuracy for organic polymeric systems"; accuracy below
  the best more expensive methods; trained on PBE with its known limitations; no Born effective
  charges or applied electric field; surfaces, interfaces and long-range interactions are often
  only qualitatively correct without fine-tuning. README adds that v1 is designed for bulk
  materials.
- MACE README cautions that MACE-MP raw DFT energies are not directly comparable to MP energies
  or CHGNet energies that carry MP2020Compatibility corrections.

## 3. Why browser inference is not feasible today (as of this research)

1. **Checkpoint size is real and measured.** HEAD requests returned 44,422,970 bytes for
   MACE-MP-0 medium, 91,176,875 bytes for MatterSim-v1.0.0-5M, and 2,920,687,712 bytes for
   PET-OAM-XL. These are weights alone; runtime, caches and scratch buffers are additional.
2. **Runtime dependence.** The primary docs install Python and PyTorch (MACE ≥2.5, MatterSim
   ≥3.12) and select `cuda`/`cpu`/`mps` devices. ASE calculators and Python package resolution
   are part of the supported path. There is no shipped TypeScript/WASM/WebGPU path in the sources
   retrieved, and no validated equivariant-message-passing WebGPU kernel in this repository (the
   existing WGSL kernel is Lennard-Jones only, per `docs/engines/engine-registry.md`).
3. **Storage and provenance.** `STATUS.md` records that browser storage can be evicted and there
   is no automatic backup. A multi-hundred-megabyte, license-bearing checkpoint cannot be treated
   as a trusted built-in asset; it needs a pinned hash and an explicit user decision.
4. **Scientific risk.** Model cards limit the domain (bulk, particular DFT functionals, T/P
   ranges). A browser dropdown with no element/domain check would produce numbers that look
   authoritative outside the model's validity.

This is a decision about **supported, verified paths**, not a claim that GPU inference in a
browser is physically impossible. The honest product response is a native-only adapter boundary
with an explicit unavailable state, not a fake browser uMLIP and not a claim of accuracy parity.

## 4. Unverified — do not treat as current facts

| Claim                                                                                                                                                                                | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "Matbench Discovery (Sep 2026) is led by Prophet-OAME-MBD (CPS 0.912), followed by TECE-OAM-RRA-1.0, EquFlashV2 and PET-OAM-XL" from `docs/plan/2026-11-04-v0.3.0-frontier.md` §1 Q1 | **Ranking and CPS value unverified.** The fetched site HTML contains no values; CPS is computed client-side from F1, RMSD AUC and κ_SRME with configurable weights (`site/src/lib/combined-scores.svelte.ts` at commit `098d8eb`). Raw metadata for Prophet-OAME-MBD records F1 0.933, RMSD AUC 0.8147, κ_SRME 0.0648, but no score was published from them here. The four model names do exist as active metadata entries; the ordering is not confirmed. Re-check the live site before quoting any leaderboard number. |
| "44M–730M parameters" as a universal uMLIP range in the old plan                                                                                                                     | Only partly supported: the fetched metadata spans 4.5 M (MatterSim, MACE) to 730 M (PET-OAM-XL). Do not repeat the range without naming the models.                                                                                                                                                                                                                                                                                                                                                                      |
| WebGPU coverage "~82 % of users", Chrome/Edge 113+, Firefox 141+, Safari 26 from the old plan Q3                                                                                     | **Unverified** — no browser-vendor source was fetched in this pass.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| "MatGL v3 weights are not numerically compatible with v2" from `docs/engines/engine-registry.md`                                                                                     | **Unverified** — every MatGL URL returned 404 and the GitHub API returned 403.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Checkpoint byte size for Prophet, TECE or EquFlashV2                                                                                                                                 | **Unverified** — only the three HEAD requests in §1 were made.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Training-data licenses for any model                                                                                                                                                 | **Unverified** — the fetched files state code and weight licenses, not training-data redistribution terms.                                                                                                                                                                                                                                                                                                                                                                                                               |
| Exact supported-element lists for all models                                                                                                                                         | **Unverified** beyond "89 elements" for MACE-MP/MatterSim and "10" for MACE-OFF23 as stated in the fetched READMEs/model card.                                                                                                                                                                                                                                                                                                                                                                                           |

## 5. Consequence for HCS

- v0.3.0 ships **no** ML potential. `packages/core/src/engines.ts` lists only `mace` under
  `PLANNED_ENGINES` with `status: "not_implemented"`; `requireEngine` throws for it. The registry
  page also names MatterSim and MatGL v3 as planned, but they are not entries in `PLANNED_ENGINES`
  at this revision.
- The v0.4.0 task in `STATUS.md` is an **adapter boundary plus model card plus honest unavailable
  state** (§5 of the v0.3.0 plan puts uMLIP inference explicitly out of scope). The concrete
  design is in `docs/engines/umlip-adapter.md`.
- No uMLIP energy, force, stress, relaxation or MD result can be produced by this repository at
  v0.3.0/v0.4.0. Research notes are not capability claims.
