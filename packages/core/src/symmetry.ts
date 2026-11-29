/**
 * Strictly LABELED lattice-metric symmetry report.
 *
 * This module classifies a crystal from lattice lengths and angles only and
 * tests a fixed list of conventional-cell centering translations. It never
 * performs space-group detection, assigns a space group, or invents a symbol.
 * See docs/science/symmetry.md for the documented policy and non-goals.
 */

import { baseSymbol } from "./elements.js";
import { det3, dot, inverse3, norm, vecMat, type Mat3, type Vec3 } from "./linalg.js";
import {
  cellVolume,
  latticeVectorsAngstrom,
  minimumImageVector,
  newStructureId,
  withDerivedFields,
} from "./structure.js";
import type { Site, Structure } from "./types.js";

export interface SymmetryRequest {
  /** Position-comparison tolerance in angstrom. Default: 1e-3. */
  toleranceAngstrom?: number;
}

export type CrystalSystem =
  "cubic" | "tetragonal" | "orthorhombic" | "hexagonal" | "trigonal" | "monoclinic" | "triclinic";

export type CenteringCandidate = "P" | "I" | "F" | "C";

export interface SymmetryReport {
  crystalSystem: CrystalSystem;
  centeringCandidates: CenteringCandidate[];
  /** Reduced cell for the highest-confidence centering, else a copy of the input. */
  primitiveCell: Structure;
  reducedVolumeAngstrom3: number;
  conventionalVolumeAngstrom3: number;
  toleranceAngstrom: number;
  method: "lattice-metric";
  limitations: string[];
}

const DEFAULT_TOLERANCE_ANGSTROM = 1e-3;
/** Relative length tolerance used for metric equality (0.1%). */
const LENGTH_REL_TOLERANCE = 1e-3;
/** Absolute angle tolerance for 90° and 120° tests, in degrees. */
const ANGLE_TOLERANCE_DEG = 0.1;
const OCCUPANCY_TOLERANCE = 1e-6;
const COORDINATE_KEY_SCALE = 1e6;

type DetectedCentering = Exclude<CenteringCandidate, "P">;

interface CenteringDefinition {
  readonly translations: Vec3[];
  readonly multiplicity: number;
}

/** Conventional-cell centering translations in FRACTIONAL coordinates. */
const CENTERING: Record<DetectedCentering, CenteringDefinition> = {
  I: { translations: [[0.5, 0.5, 0.5]], multiplicity: 2 },
  F: {
    translations: [
      [0, 0.5, 0.5],
      [0.5, 0, 0.5],
      [0.5, 0.5, 0],
    ],
    multiplicity: 4,
  },
  C: { translations: [[0.5, 0.5, 0]], multiplicity: 2 },
};

/**
 * Primitive vectors as rows of coefficients against the conventional vectors
 * (a, b, c). Each matrix has determinant ±1/multiplicity.
 *
 * I:  ½(a+b−c), ½(a−b+c), ½(−a+b+c)   — |det| = 1/2
 * F:  ½(b+c),   ½(a+c),   ½(a+b)       — |det| = 1/4
 * C:  ½(a+b),   ½(−a+b),  c            — |det| = 1/2
 */
const PRIMITIVE_TRANSFORM: Record<DetectedCentering, Mat3> = {
  I: [
    [0.5, 0.5, -0.5],
    [0.5, -0.5, 0.5],
    [-0.5, 0.5, 0.5],
  ],
  F: [
    [0, 0.5, 0.5],
    [0.5, 0, 0.5],
    [0.5, 0.5, 0],
  ],
  C: [
    [0.5, 0.5, 0],
    [-0.5, 0.5, 0],
    [0, 0, 1],
  ],
};

/** Conventional integer translations needed to enumerate primitive images. */
const OFFSET_CANDIDATES: Vec3[] = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 1],
];

const BASE_LIMITATIONS: string[] = [
  "Metric-only classification: crystalSystem is inferred from lattice lengths and angles alone, not from full space-group symmetry.",
  "No Wyckoff positions are determined or reported.",
  "No space-group number or Hermann-Mauguin space-group symbol is reported, assigned, or fabricated.",
  "No origin choice or crystallographic setting is established.",
  "Results are tolerance-sensitive: near the documented relative length (1e-3) and angle (0.1 degree) thresholds, small changes in toleranceAngstrom can change the label.",
  "Full space-group detection requires spglib or an equivalent symmetry library; this report never claims it.",
];

interface WorkingSite {
  readonly species: string;
  readonly occupancy: number;
  readonly fractional: Vec3;
  readonly cartesian: Vec3;
}

interface MatchEdge {
  readonly j: number;
  readonly distance: number;
}

/**
 * Produces a strictly labeled lattice-metric report for `structure`.
 *
 * Classification uses only lattice metrics. Centering is a *candidate* test:
 * every listed translation must map the complete species-and-position set onto
 * itself within `toleranceAngstrom` using minimum-image periodic distances.
 */
export function analyzeLatticeSymmetry(
  structure: Structure,
  request: SymmetryRequest = {},
): SymmetryReport {
  const toleranceAngstrom = request.toleranceAngstrom ?? DEFAULT_TOLERANCE_ANGSTROM;
  if (!Number.isFinite(toleranceAngstrom) || toleranceAngstrom <= 0) {
    throw new Error("toleranceAngstrom must be a positive, finite number");
  }

  const limitations = [...BASE_LIMITATIONS];
  const conventionalVolumeAngstrom3 = cellVolume(structure);
  const lattice = latticeVectorsAngstrom(structure);

  if (
    !Number.isFinite(conventionalVolumeAngstrom3) ||
    conventionalVolumeAngstrom3 <= 1e-12 ||
    !lattice.every((row) => row.every((x) => Number.isFinite(x)))
  ) {
    limitations.push(
      "The cell is degenerate or has non-finite vectors; crystalSystem falls back to triclinic and no centering translation was tested.",
    );
    const primitiveCell = copyInput(
      structure,
      "Lattice-metric fallback: degenerate cell; no reduction applied",
    );
    return {
      crystalSystem: "triclinic",
      centeringCandidates: ["P"],
      primitiveCell,
      reducedVolumeAngstrom3: cellVolume(primitiveCell),
      conventionalVolumeAngstrom3,
      toleranceAngstrom,
      method: "lattice-metric",
      limitations,
    };
  }

  const lengths: Vec3 = [norm(lattice[0]), norm(lattice[1]), norm(lattice[2])];
  const angles: Vec3 = [
    angleDegrees(lattice[1], lattice[2]),
    angleDegrees(lattice[0], lattice[2]),
    angleDegrees(lattice[0], lattice[1]),
  ];
  const { system: crystalSystem, hexMetric } = classifyMetric(lengths, angles, toleranceAngstrom);
  if (hexMetric) {
    limitations.push(
      "The hexagonal metric is a metric candidate only: trigonal (rhombohedral) settings can present the same hexagonal lengths and angles, and metrics alone cannot distinguish them.",
    );
  }

  const workingSites: WorkingSite[] = structure.sites.map((site) => ({
    species: baseSymbol(site.species),
    occupancy: site.occupancy ?? 1,
    fractional: site.fractional_position,
    cartesian: vecMat(site.fractional_position, lattice),
  }));

  const usableSiteSet =
    workingSites.length > 0 && !hasDuplicateSites(structure, workingSites, toleranceAngstrom);
  if (!usableSiteSet) {
    limitations.push(
      "The site set is empty or contains duplicate species-at-position entries; centering tests were skipped and P is reported without asserting a Bravais centering.",
    );
  }
  if (structure.pbc.some((active) => !active)) {
    limitations.push(
      "Centering translations assume periodicity along all three axes; non-periodic axes were not treated as centering-equivalent.",
    );
  }

  const centeringCandidates: CenteringCandidate[] = ["P"];
  if (usableSiteSet && structure.pbc.every(Boolean)) {
    for (const label of ["I", "F", "C"] as DetectedCentering[]) {
      const { translations } = CENTERING[label];
      if (
        translations.every((translation) =>
          isInvariantUnder(structure, lattice, workingSites, translation, toleranceAngstrom),
        )
      ) {
        centeringCandidates.push(label);
      }
    }
  }

  const detected = centeringCandidates.filter(
    (candidate): candidate is DetectedCentering => candidate !== "P",
  );
  // F requires three independent translations; I and C each require one.
  // When several are found, prefer the strongest (largest multiplicity).
  const best = detected
    .slice()
    .sort((a, b) => CENTERING[b].multiplicity - CENTERING[a].multiplicity)[0];
  if (detected.length > 1) {
    limitations.push(
      `Several centering candidates passed (${detected.join(", ")}); the highest-multiplicity candidate ${best} was used for the primitive cell. Other candidates remain labeled possibilities.`,
    );
  }

  let primitiveCell: Structure;
  if (best === undefined) {
    primitiveCell = copyInput(
      structure,
      "Lattice-metric reduction: no centering candidate passed; primitive cell is a copy of the input cell",
    );
  } else {
    const reduced = buildPrimitiveCell(structure, lattice, best);
    if (reduced) {
      primitiveCell = reduced;
    } else {
      limitations.push(
        `The ${best}-centered primitive transformation was ambiguous or inconsistent with the site count; the input cell was kept unchanged.`,
      );
      primitiveCell = copyInput(
        structure,
        `Lattice-metric reduction: ${best} centering found but primitive transformation ambiguous; input cell copied`,
      );
    }
  }

  return {
    crystalSystem,
    centeringCandidates,
    primitiveCell,
    reducedVolumeAngstrom3: cellVolume(primitiveCell),
    conventionalVolumeAngstrom3,
    toleranceAngstrom,
    method: "lattice-metric",
    limitations,
  };
}

function angleDegrees(u: Vec3, v: Vec3): number {
  const denominator = norm(u) * norm(v);
  if (!(denominator > 0)) return Number.NaN;
  const cosine = Math.max(-1, Math.min(1, dot(u, v) / denominator));
  return (Math.acos(cosine) * 180) / Math.PI;
}

function equalLength(a: number, b: number, toleranceAngstrom: number): boolean {
  const allowance = Math.max(toleranceAngstrom, LENGTH_REL_TOLERANCE * Math.max(a, b));
  return Math.abs(a - b) <= allowance;
}

function isRight(angle: number): boolean {
  return Math.abs(angle - 90) <= ANGLE_TOLERANCE_DEG;
}

function is120(angle: number): boolean {
  return Math.abs(angle - 120) <= ANGLE_TOLERANCE_DEG;
}

function classifyMetric(
  lengths: Vec3,
  angles: Vec3,
  toleranceAngstrom: number,
): { system: CrystalSystem; hexMetric: boolean } {
  const [a, b, c] = lengths;
  const [alpha, beta, gamma] = angles;
  const ab = equalLength(a!, b!, toleranceAngstrom);
  const bc = equalLength(b!, c!, toleranceAngstrom);
  const ac = equalLength(a!, c!, toleranceAngstrom);
  const allRight = isRight(alpha!) && isRight(beta!) && isRight(gamma!);
  const rightCount = [alpha!, beta!, gamma!].filter(isRight).length;

  // A hexagonal metric is reported as hexagonal, never asserted as trigonal.
  // The three canonical settings (120° at gamma, alpha or beta) are accepted.
  const hexMetric =
    (ab && isRight(alpha!) && isRight(beta!) && is120(gamma!)) ||
    (bc && is120(alpha!) && isRight(beta!) && isRight(gamma!)) ||
    (ac && isRight(alpha!) && is120(beta!) && isRight(gamma!));
  if (hexMetric) return { system: "hexagonal", hexMetric: true };

  if (ab && bc && allRight) return { system: "cubic", hexMetric: false };
  if ((ab || bc || ac) && allRight) return { system: "tetragonal", hexMetric: false };
  if (allRight) return { system: "orthorhombic", hexMetric: false };
  if (rightCount === 2) return { system: "monoclinic", hexMetric: false };
  return { system: "triclinic", hexMetric: false };
}

function hasDuplicateSites(
  structure: Structure,
  sites: WorkingSite[],
  toleranceAngstrom: number,
): boolean {
  for (let i = 0; i < sites.length; i++) {
    for (let j = i + 1; j < sites.length; j++) {
      const left = sites[i]!;
      const right = sites[j]!;
      if (left.species !== right.species) continue;
      if (Math.abs(left.occupancy - right.occupancy) > OCCUPANCY_TOLERANCE) continue;
      const distance = norm(minimumImageVector(structure, left.cartesian, right.cartesian));
      if (distance <= toleranceAngstrom) return true;
    }
  }
  return false;
}

/** True when `translation` maps the whole species+position set onto itself. */
function isInvariantUnder(
  structure: Structure,
  lattice: Mat3,
  sites: WorkingSite[],
  translation: Vec3,
  toleranceAngstrom: number,
): boolean {
  const edges: MatchEdge[][] = sites.map((site) => {
    const shifted = vecMat(
      [
        site.fractional[0] + translation[0],
        site.fractional[1] + translation[1],
        site.fractional[2] + translation[2],
      ] as Vec3,
      lattice,
    );
    const candidates: MatchEdge[] = [];
    for (let j = 0; j < sites.length; j++) {
      const target = sites[j]!;
      if (target.species !== site.species) continue;
      if (Math.abs(target.occupancy - site.occupancy) > OCCUPANCY_TOLERANCE) continue;
      const distance = norm(minimumImageVector(structure, target.cartesian, shifted));
      if (distance <= toleranceAngstrom) candidates.push({ j, distance });
    }
    candidates.sort((left, right) => left.distance - right.distance);
    return candidates;
  });

  // Match the most constrained sites first so a greedy assignment cannot
  // waste the only valid partner of another site.
  const order = edges.map((_, index) => index).sort((a, b) => edges[a]!.length - edges[b]!.length);
  const used = new Array<boolean>(sites.length).fill(false);
  for (const index of order) {
    const candidate = edges[index]!.find((edge) => !used[edge.j]);
    if (!candidate) return false;
    used[candidate.j] = true;
  }
  return true;
}

function wrapUnit(value: number): number {
  const wrapped = value - Math.floor(value);
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

function siteKey(site: { species: string; occupancy: number; fractional: Vec3 }): string {
  const rounded = site.fractional.map((x) => Math.round(x * COORDINATE_KEY_SCALE));
  return `${site.species}|${site.occupancy.toFixed(6)}|${rounded.join(",")}`;
}

/**
 * Integer transformation for a detected centering. Returns undefined when the
 * transformation is ambiguous: a singular transform, an unexpected volume
 * ratio, or a site count inconsistent with the centering multiplicity.
 */
function buildPrimitiveCell(
  structure: Structure,
  lattice: Mat3,
  centering: DetectedCentering,
): Structure | undefined {
  const transform = PRIMITIVE_TRANSFORM[centering];
  const determinant = det3(transform);
  const expectedRatio = CENTERING[centering].multiplicity;
  if (!Number.isFinite(determinant) || determinant === 0) return undefined;
  if (Math.abs(Math.abs(determinant) - 1 / expectedRatio) > 1e-9) return undefined;

  let inverse: Mat3;
  try {
    inverse = inverse3(transform);
  } catch {
    return undefined;
  }

  const primitiveLattice = transform.map((row) => vecMat(row, lattice)) as Mat3;
  const sites: Site[] = [];
  const seen = new Set<string>();
  for (const site of structure.sites) {
    for (const offset of OFFSET_CANDIDATES) {
      const conventionalFractional: Vec3 = [
        site.fractional_position[0] + offset[0],
        site.fractional_position[1] + offset[1],
        site.fractional_position[2] + offset[2],
      ];
      const fractional = vecMat(conventionalFractional, inverse).map(wrapUnit) as Vec3;
      const candidate = {
        species: baseSymbol(site.species),
        occupancy: site.occupancy ?? 1,
        fractional,
      };
      const key = siteKey(candidate);
      if (seen.has(key)) continue;
      seen.add(key);
      const nextSite: Site = {
        species: site.species,
        fractional_position: fractional,
        cartesian_position: undefined,
        ...(site.label ? { label: `${site.label}_p${sites.length}` } : {}),
        ...(site.occupancy !== undefined ? { occupancy: site.occupancy } : {}),
        ...(site.charge !== undefined ? { charge: site.charge } : {}),
        ...(site.mobility ? { mobility: [...site.mobility] } : {}),
      };
      sites.push(nextSite);
    }
  }

  sites.sort((left, right) => {
    const leftSpecies = baseSymbol(left.species);
    const rightSpecies = baseSymbol(right.species);
    if (leftSpecies !== rightSpecies) return leftSpecies < rightSpecies ? -1 : 1;
    for (let axis = 0; axis < 3; axis++) {
      const delta = left.fractional_position[axis]! - right.fractional_position[axis]!;
      if (Math.abs(delta) > 1e-9) return delta;
    }
    return (left.occupancy ?? 1) - (right.occupancy ?? 1);
  });

  // Every primitive image must be accounted for: the conventional site count
  // divided by the centering multiplicity must be an integer, and exactly that
  // many distinct primitive sites must have been generated.
  const ratio = structure.sites.length / sites.length;
  if (!Number.isFinite(ratio) || Math.abs(ratio - expectedRatio) > 1e-6) return undefined;

  const { space_group: _ignoredSpaceGroup, ...base } = structure;
  void _ignoredSpaceGroup;
  const primitive: Structure = {
    ...base,
    structure_id: newStructureId(),
    length_unit: "angstrom",
    lattice: { vectors: primitiveLattice },
    sites,
    source: {
      format: base.source?.format ?? "generated",
      ...(base.source ? { ...base.source } : {}),
      notes: `Lattice-metric reduction: primitive cell for ${centering} centering (length-unit normalized to angstrom; space-group symmetry not determined)`,
    },
    updated_at: new Date().toISOString(),
  };
  return withDerivedFields(primitive);
}

/** A copy of the input cell with a new id, derived fields and a reduction note. */
function copyInput(structure: Structure, note: string): Structure {
  const { space_group: _ignoredSpaceGroup, ...base } = structure;
  void _ignoredSpaceGroup;
  const copy: Structure = {
    ...base,
    structure_id: newStructureId(),
    lattice: { vectors: base.lattice.vectors.map((row) => [...row]) as Mat3 },
    sites: base.sites.map((site) => ({
      ...site,
      fractional_position: [...site.fractional_position] as Vec3,
      cartesian_position: undefined,
      ...(site.mobility ? { mobility: [...site.mobility] } : {}),
    })),
    source: {
      format: base.source?.format ?? "generated",
      ...(base.source ? { ...base.source } : {}),
      notes: note,
    },
    updated_at: new Date().toISOString(),
  };
  return withDerivedFields(copy);
}
