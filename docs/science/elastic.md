# Cubic elastic constants from finite differences

`computeCubicElasticConstants(structure, request)` in
`packages/core/src/kernels/elastic.ts` estimates the three independent elastic
constants of a **cubic** reference cell from potential-energy differences. The
energy is always obtained through the existing `evaluatePotential()`
dispatcher, so the `modelId` value selects the classical potential (for example
`lj.noble-gases.v1` or `sw.silicon.v1`) and no physics is hard-coded for one
model.

## Exact strain convention

Positions and lattice rows are co-deformed affinely in **cartesian** space by a
deformation gradient `F = I + ε`, where `ε` is the strain matrix of the mode
below. Fractional coordinates are unchanged by an affine co-deformation of cell
and positions; the deformed structure keeps the original species, occupancies
and periodic-boundary flags. `V = |det(lattice)|` is the **reference** volume in
Å³.

For cubic symmetry the energy density is

```
ΔE/V = ½ C11 (ε11² + ε22² + ε33²)
       + C12 (ε11 ε22 + ε22 ε33 + ε33 ε11)
       + 2 C44 (ε23² + ε31² + ε12²)
```

with **tensorial** strains. The engineering shear is `γij = 2 εij`.

| mode           | ε supplied to `F = I + ε`                | second difference                           | constant                 |
| -------------- | ---------------------------------------- | ------------------------------------------- | ------------------------ |
| longitudinal   | `ε11 = ±δ`                               | `[E(+δ) + E(−δ) − 2E0] / δ² = V·C11`        | `C11`                    |
| symmetry check | `ε22 = ±δ`                               | same with axis 2, agrees with `C11` to 1%   | `validation.symmetry`    |
| orthorhombic   | `ε11 = +δ, ε22 = −δ` (and sign-reversed) | `[E(+) + E(−) − 2E0] / δ² = 2V·(C11 − C12)` | `C12 = C11 − ½·(that)/V` |
| shear          | `ε23 = ε32 = ±δ/2`                       | `[E(+) + E(−) − 2E0] / δ² = V·C44`          | `C44`                    |

The shear amplitude is `δ/2` because `δ` is the **engineering** shear magnitude
`γ23 = 2 ε23` while the energy above uses tensorial components. Applying
`ε23 = ε32 = δ` instead would produce `4·V·C44·δ²`, i.e. four times the value.
The orthorhombic mode has two sign-symmetric contributions, so its central
difference is halved before `C12 = C11 − (C11 − C12)` is formed. These two
factor-of-two rules are the reason the implemented formulas differ from the
shorthand `C12 = C11 − Δ²E/(V δ²)` and `ε23 = ε32 = δ` sometimes quoted for
this quantity.

## Units and derived values

- Energies `E` in eV, lengths in Å, `V` in Å³, strains dimensionless.
- `1 eV/Å³ = 160.21766208 GPa`; all returned constants are multiplied by this
  factor.
- `K = (C11 + 2 C12)/3` (the cubic bulk modulus).

## Request and result

```ts
interface ElasticRequest {
  modelId: string; // passed to getPotentialModel()
  delta?: number; // default 1e-3, allowed 1e-5..1e-2
  toleranceAngstrom?: number; // cubic check, default 1e-6
}

interface ElasticResult {
  c11GPa: number;
  c12GPa: number;
  c44GPa: number;
  bulkModulusGPa: number;
  volumeAngstrom3: number;
  energyEV: number; // E0 of the reference geometry
  delta: number;
  modelId: string;
  limitations: string[];
  validation: { symmetry: boolean; bornStable: boolean };
}
```

Non-cubic cells (unequal lengths or non-orthogonal vectors beyond the
tolerance, checked in Å for both length spread and transverse offset), unknown
model ids, out-of-range `delta`, non-finite energies, non-positive volumes and
non-finite results are refused with `ElasticError`, which carries a `code`
(`not-cubic`, `invalid-request`, `invalid-structure`, `evaluation-failed`,
`non-finite-result`). The error message for a non-cubic cell names the measured
lengths and angles.

`validation.symmetry` recomputes `C11` with the equivalent `ε22` mode and
requires a relative agreement of 1% (`SYMMETRY_RELATIVE_TOLERANCE`).
`validation.bornStable` reports `C11 − C12 > 0`, `C11 + 2 C12 > 0` and
`C44 > 0`, without asserting that a given model must satisfy them.

## Finite-difference error

A central second difference has truncation error `O(δ²)`; there is no
Richardson extrapolation and no analytic stress. Smaller `δ` reduces that error
but eventually meets floating-point cancellation in `E(+δ) + E(−δ) − 2E0`.
Within the allowed range `1e-5..1e-2`, `δ = 1e-3` is the default compromise.
Cutoff switching and minimum-image artefacts of the underlying potential are
inherited unchanged: a mode that shifts pairs across the cutoff contributes
its own finite-difference noise. No convergence study with respect to `δ` is
performed by this function.

## What is and is not claimed

- Claimed: a deterministic, purely classical finite-difference estimate for
  the _fixed, cubic_ reference geometry, using the energy of the selected
  model. Born stability and cubic symmetry are reported as booleans.
- Not claimed: a stress-tensor route, relaxation of atoms or cell, thermal or
  entropic/free-energy contributions, pressure corrections, an experimental
  value, or an ab-initio value. The result is only valid for a cubic reference
  geometry and should not be compared with measured single-crystal elastic
  constants at finite temperature without those caveats.

## Tests

`packages/core/test/elastic.test.ts` (imports the new kernel from source, since
the prebuilt `dist` bundle is not regenerated here):

1. fcc argon (LJ parameters at the pair minimum, 2×2×2 supercell): all
   constants and the bulk modulus are finite, `K > 0`, the symmetry check is
   true, and `bornStable` is reported honestly as a boolean.
2. The `ε22` mode reproduces `C11` within the documented 1% tolerance,
   independently recomputed by the test.
3. A wurtzite cell and a stretched cubic cell are refused with `ElasticError`
   messages naming lengths/angles.
4. An unknown `modelId` and `delta` values outside `1e-5..1e-2` are refused.
5. The `ε23` second difference scales as `V·C44·δ²` to within 1%, and the
   wrong double-amplitude convention gives four times that difference.
6. Identical inputs give identical numbers.

Run with `npx vitest run packages/core/test/elastic.test.ts` from the repository
root after integration into the package entry point.
