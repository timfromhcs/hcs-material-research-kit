# Lattice-metric symmetry (labeled, not space-group detection)

`analyzeLatticeSymmetry(structure, request?)` in `packages/core/src/symmetry.ts` produces a
**strictly labeled** report. Every claim is a metric or candidate claim. The report never
detects a space group, never assigns `structure.space_group`, and never fabricates a
Hermann–Mauguin symbol or space-group number.

```ts
interface SymmetryRequest {
  toleranceAngstrom?: number; // default 1e-3
}

interface SymmetryReport {
  crystalSystem:
    "cubic" | "tetragonal" | "orthorhombic" | "hexagonal" | "trigonal" | "monoclinic" | "triclinic";
  centeringCandidates: Array<"P" | "I" | "F" | "C">;
  primitiveCell: Structure;
  reducedVolumeAngstrom3: number;
  conventionalVolumeAngstrom3: number;
  toleranceAngstrom: number;
  method: "lattice-metric";
  limitations: string[];
}
```

`primitiveCell` is a `Structure` with a **new** `structure_id`, recomputed composition and
validation, an angstrom cell, and a `source.notes` entry naming the reduction. Any input
`space_group` is stripped from the returned cell. The input structure is not mutated.

## What metric classification can tell you

Classification uses **only the three lattice lengths and three angles** in the supplied
cell; atomic positions do not influence `crystalSystem`.

| Label          | Metric rule (in the supplied axes)                               |
| -------------- | ---------------------------------------------------------------- |
| `cubic`        | `a ≈ b ≈ c`, all angles ≈ 90°                                    |
| `hexagonal`    | `a ≈ b` with angles 90°/90°/120° (120° at α, β or γ)             |
| `tetragonal`   | any two lengths equal, third distinct, all angles ≈ 90°          |
| `orthorhombic` | three distinct lengths, all angles ≈ 90°                         |
| `monoclinic`   | exactly two angles ≈ 90°                                         |
| `triclinic`    | anything else                                                    |
| `trigonal`     | **never asserted from metrics alone** (see ambiguity note below) |

The `trigonal` member exists in the type so downstream code can accept an externally
labeled trigonal structure; this kernel does not emit it. A rhombohedral (trigonal) lattice
can be described in a hexagonal setting with the same `a ≈ b`, 90°/90°/120° metric. Because
lattice metrics alone cannot distinguish the two, the hex metric is reported as
`"hexagonal"` with an explicit limitation naming the trigonal ambiguity. To obtain a
trigonal assignment you need full symmetry analysis (spglib or equivalent) or authoritative
external metadata.

A cell whose volume is degenerate or whose vectors are non-finite is reported as
`triclinic` with `["P"]` and a limitation; no centering test is attempted.

## Tolerance policy

- `toleranceAngstrom` (default `1e-3` Å) must be positive and finite; invalid values throw.
- It is the absolute distance tolerance for centering invariance, overlap/duplicate
  detection, and the oxygen-free floor for length comparisons.
- Length equality uses `|x − y| ≤ max(toleranceAngstrom, 1e-3 · max(x, y))`: a documented
  **0.1% relative tolerance** with the user tolerance as an absolute floor.
- Angle equality uses an absolute **0.1° tolerance** around 90° and 120°.
- Positions are compared with minimum-image periodic distances; species are compared by
  base element symbol and occupancy must agree within `1e-6`. Different elements are never
  merged.
- Results near any threshold are tolerance-sensitive. The report always says so, and
  callers should re-run with a different `toleranceAngstrom` for borderline cases.
- Minimum-image search is a component-wise nearest-image search in fractional space, which
  is exact for ordinary cells but approximate for strongly skewed cells. Such cells are
  flagged by `validateStructure`; treat their centering candidates with care.

## Centering candidate tests

`centeringCandidates` always includes `"P"` (the identity translation) and additionally
includes a centered label only when **every** conventional-cell centering translation maps
the entire species+position set onto itself within tolerance. Translations are applied in
**fractional coordinates** before conversion to Cartesian minimum-image distances:

| Label | Fractional translations         |
| ----- | ------------------------------- |
| `I`   | (½, ½, ½)                       |
| `F`   | (0, ½, ½), (½, 0, ½), (½, ½, 0) |
| `C`   | (½, ½, 0)                       |

Each translated site must find a distinct, unused original site of the **same element** and
occupancy within tolerance (a constrained greedy bipartite assignment). A single mismatch —
for example swapping one Na for Cl on a rocksalt sublattice — removes the `F` candidate.
Structures with an empty site set or duplicate same-element sites at the same position
return `["P"]` instead of throwing. Non-periodic axes are not treated as centering-equivalent
and are reported in `limitations`.

`F` is the highest-confidence candidate because it requires three translations; `I` and `C`
each require one. When several candidates pass (e.g. diamond is both `F` and `C` centered),
all are reported and the highest-multiplicity one is used for `primitiveCell`; the leftover
ambiguity is recorded in `limitations`.

## Primitive-cell construction

For the selected centering, the primitive vectors are integer coefficient rows against the
conventional vectors `a, b, c` (row-vector convention, `f_fractional · M_lattice`):

| Label | Primitive vectors | `|det|` |
| ----- | -------------------------------------------------------- | ------ |
| `I` | ½(a+b−c), ½(a−b+c), ½(−a+b+c) | 1/2 |
| `F` | ½(b+c), ½(a+c), ½(a+b) | 1/4 |
| `C` | ½(a+b), ½(−a+b), c | 1/2 |

Conventional lattice vectors and their integer translations `(0..1)³` are mapped through
the inverse transform, wrapped into `[0, 1)`, and deduplicated by element, occupancy and a
`1e-6` fractional coordinate key. Sites are then sorted by element and fractional
coordinates so the output is deterministic. The cell volume ratio and site-count ratio must
both equal the centering multiplicity; otherwise the transformation is declared ambiguous,
the input cell is copied instead, and the reason is added to `limitations`.

If no centered candidate passes, `primitiveCell` is a copy of the input with a new id,
recomputed derived fields and a reduction note. In either case
`reducedVolumeAngstrom3 ≤ conventionalVolumeAngstrom3`, and both are reported in Å³.

## Explicit non-goals

The report **does not** provide:

- full space-group detection, a space-group number, or a Hermann–Mauguin symbol;
- any assignment to `structure.space_group`;
- Wyckoff positions, site multiplicities or orbit labels;
- an origin choice, setting convention, or setting transformation;
- point-group operations, mirror/glide planes, screw axes, or Laue-class determination;
- guaranteed Niggli-reduced or primitive cell choice beyond the fixed centering transforms
  above (the input axes are otherwise preserved);
- a guarantee that a passing centering candidate implies a centered **space group** — it is
  only a translation invariance of the labeled site set at the chosen tolerance.

Full space-group detection requires spglib or an equivalent symmetry library. A negative
centering result means "not detected by these tests at this tolerance", not "proved P".

## Tests

`packages/core/test/symmetry.test.ts` covers:

1. diamond Si → cubic, `F` candidate, 2-site primitive cell, half conventional volume;
2. bcc Fe → `I` candidate, half-volume primitive cell;
3. rocksalt NaCl → `F` candidate with Na mapped to Na and Cl to Cl;
4. wurtzite → hexagonal metric candidate with trigonal ambiguity and no-space-group
   limitations;
5. a perturbed/skewed cell → triclinic or monoclinic with `P` present;
6. species-swapped rocksalt → no `F` candidate, input cell copied;
7. `method === "lattice-metric"`, no `space_group` on the report or primitive cell, and the
   spglib limitation present;
8. empty and duplicated site sets → `["P"]` without throwing.

The new kernel is imported from `../src/symmetry.js` in the test until the coordinator adds
the barrel export in `packages/core/src/index.ts` and rebuilds `dist`; the other helpers are
imported from `@hcs-materials/core` as usual.
