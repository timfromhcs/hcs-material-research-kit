# Miller-index slabs (geometry only)

`makeSlab(structure, request)` in `packages/core/src/build.ts` cuts an **ideal, unreconstructed**
slab from a bulk structure. It is a geometry operation: it does not compute a surface energy,
does not relax anything, and does not claim that the resulting termination is the physically
favoured one.

```ts
interface SlabRequest {
  miller: [number, number, number]; // integers, each -1..1, not all zero
  layers: number; // integer 1..20
  vacuum: number; // angstrom, 0 < vacuum <= 100
  shift?: number; // fractional offset along the normal, default 0
}

function makeSlab(structure: Structure, request: SlabRequest): Structure;
```

The returned `Structure` has a new `structure_id`, angstrom units, recomputed `composition` and
`validation`, `created_at`/`updated_at`, and `source = { format: "generated", notes: ... }`.
`source.notes` names the Miller plane, layer count, vacuum, interplanar spacing `d`, the two
surface-cell lengths and the total normal length. The input structure is never mutated.

## Supported cells and planes

- The input cell must be **orthogonal**: the three lattice vectors must be mutually
  perpendicular to within a relative cosine tolerance of `1e-6`. Cubic and orthorhombic cells
  are accepted. Hexagonal / wurtzite / hcp cells and any skewed cell are rejected with an
  error containing "hexagonal/non-orthogonal".
- The input structure must be periodic along all three axes (bulk translation symmetry).
- Miller components must be integers in `-1..1` and not all zero: the supported families are
  `(100)`, `(010)`, `(001)`, `(110)`, `(101)`, `(011)`, `(111)` and their negatives. Higher
  indices, fractional components and `(000)` are rejected.
- Only integer translations of the **input cell** are used to build the surface lattice. No
  half-integer or basis-derived in-plane vectors are invented.

## Construction

For input vectors `A, B, C` (converted to angstrom) and Miller indices `(h k l)`:

1. The surface normal is the unit vector along `G = h·A/|A|² + k·B/|B|² + l·C/|C|²` (the
   reciprocal-space plane normal, `(h/a, k/b, l/c)` for axis-aligned cells), and the Miller
   interplanar spacing is `d = 1/|G|`. Negative indices flip the normal direction.
2. The two in-plane cell vectors are the two shortest independent integer translations
   `T = p·A + q·B + r·C` satisfying `h·p + k·q + l·r = 0` (searched over `-2..2`, ties broken
   lexicographically, orientation chosen so `cross(v1, v2)·normal > 0`). This is the smallest
   integer surface cell of the supplied conventional cell. Examples for cubic `a`:
   `(100)` gives `a × a`; `(110)` gives `a × a·sqrt(2)`; `(111)` gives
   `a·sqrt(2) × a·sqrt(2)` at 60°, i.e. **4× the primitive fcc(111) surface cell**. That last
   choice is deliberate and is asserted in the tests rather than being mistaken for the
   primitive `a/sqrt(2)` fcc surface mesh.
3. The third cell vector is `normal · (d·layers + vacuum)`. The atomic slab thickness is
   `d·layers`; the additional `vacuum` is empty along the normal.
4. Atoms are included from every bulk periodic image whose cartesian normal coordinate falls
   in `[0, d·layers)`; duplicate images (within `1e-6 Å` after wrapping) are removed, and
   sites are sorted by normal coordinate, then in-plane fractional coordinates, species and
   original site index. Labels are regenerated deterministically as `<species><n>`.
5. Only the **two in-plane axes are wrapped**. The normal axis is **not** wrapped: its
   fractional coordinate stays in `[0, d·layers/(d·layers + vacuum))`. Fractional coordinates
   are re-derived with the inverse of the new (possibly 60°) surface cell, not by scaling the
   old fractions.

`shift` is a fractional offset **in units of `d`**, reduced modulo 1 to `[0, 1)` before being
applied to every atom along the normal. It selects the termination (where the cut falls inside
the stacking period); it does not displace any atom relative to its bulk neighbours. Default
`0` keeps the unshifted bulk cut.

The atom count is capped at 20000, matching the O(N²) reference kernels used elsewhere in the
package. There is no physics in this builder: species, occupancies and charges are copied from
the input sites and nothing is inferred.

## Units and periodicity

- All inputs and outputs use **angstrom** for length and **degree** for cell angles where CIF
  reports them; `vacuum` and `d` are angstrom. Output `length_unit` is always `"angstrom"`.
- Output `pbc` is `[true, true, false]`. The in-plane directions remain periodic; the surface
  normal is not, so minimum-image distances do not wrap across the vacuum gap.
- `validation` is recomputed with the same `compositionOf` / `validateStructure` helpers used
  by `createCrystal` and `makeSupercell`.

## IO round-trip

- **hcs-json** and **extxyz** (`exportStructure` / `importStructure`) preserve the full cell
  matrix, cartesian positions and `pbc = [true, true, false]`. extxyz does this via its
  `Lattice="..."` and `pbc="T T F"` header.
- **POSCAR** preserves the cell and cartesian positions, but the format has no periodicity
  field: the reader always returns `pbc = [true, true, true]`. Tests assert this documented
  loss rather than claiming pbc survives.
- **CIF** stores only cell lengths and angles (not the full vector orientation) and no pbc;
  a slab with non-axis-aligned surface vectors therefore does not round-trip its cartesian
  positions through CIF. Tests assert the documented behaviour.

## Validation tests

`packages/core/test/slab.test.ts` covers:

- Si(100) diamond: 2 atoms per quarter-`a` plane (8 atoms for `layers=1`, 16 for `layers=2`),
  `a × a` in-plane cell, exact `d·layers + vacuum` normal length, empty vacuum region.
- Si(111): the chosen `a·sqrt(2) × a·sqrt(2)` surface cell, `d = a/sqrt(3)`, 16 atoms for two
  layers, and no atom pair closer than `1 Å`.
- Rejection of a wurtzite (hexagonal) cell, of `(000)`, non-integer and out-of-range Miller
  components, of `layers = 0/21`, and of non-positive/oversized vacuum; every error names the
  rejected value.
- Rejection of a request producing 22000 atoms with an error naming the 20000 limit.
- `pbc[2] === false`, generated notes naming the Miller plane, deterministic ordering and
  `shift` behaviour.
- Round-trips through hcs-json/extxyz (full fidelity), POSCAR (positions only) and CIF
  (documented loss).

## Non-goals

- No hexagonal, wurtzite, hcp or skewed-cell slabs; no arbitrary high-index planes.
- No surface reconstruction, dimerisation, passivation or adatom placement.
- No surface energy, cleavage energy, work function or stress calculation.
- No relaxation, force evaluation or interlayer optimisation — atomic positions are the
  unmodified bulk positions cut to the slab volume.
- No claim of thermodynamic or structural stability; this is a starting geometry only.
