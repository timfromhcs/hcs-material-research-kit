/**
 * Finite-difference elastic constants for CUBIC reference cells.
 *
 * The only input to the physics is the energy returned by the existing
 * `evaluatePotential()` dispatcher, so whichever classical model the caller
 * names (Lennard-Jones, Stillinger–Weber, ...) is evaluated with its own
 * kernels. No stress tensor is computed or consumed.
 *
 * Strain convention
 * -----------------
 * All deformations are affine in CARTESIAN space: positions and lattice vectors
 * are both transformed by the same deformation gradient F = I + ε, where ε is
 * the (small) strain matrix supplied below. Fractional coordinates are
 * therefore unchanged by construction. The reference volume V is the
 * determinant of the reference lattice in Å³.
 *
 * The elastic energy density of a cubic crystal is
 *
 *   ΔE/V = ½ C11 (ε11² + ε22² + ε33²)
 *          + C12 (ε11ε22 + ε22ε33 + ε33ε11)
 *          + 2 C44 (ε23² + ε31² + ε12²),
 *
 * where εij are TENSORIAL components. The engineering shear is γ23 = 2 ε23.
 * A symmetric shear strain ε23 = ε32 = δ/2 therefore corresponds to γ23 = δ;
 * with that choice the symmetric central second difference is exactly
 * V·C44·δ² (to O(δ²)). Setting ε23 = ε32 = δ instead would give 4·V·C44·δ²,
 * which is why the amplitude below is δ/2 and not δ. Likewise the
 * orthorhombic mode ε11 = +δ, ε22 = −δ has second difference
 * 2·V·(C11 − C12), so its central difference is halved before it is used.
 *
 * Units: energies eV, lengths Å, V Å³; eV/Å³ × 160.21766208 = GPa.
 *
 * What is NOT claimed: relaxation, thermal/free-energy contributions, a
 * stress-tensor route, experimental agreement or ab-initio accuracy. Only a
 * cubic reference geometry is accepted; everything else is refused loudly.
 */

import type { Mat3, Vec3 } from "../linalg.js";
import { clamp, det3, dot, matVec, norm } from "../linalg.js";
import type { Structure } from "../types.js";
import { cartesianPositions, latticeVectorsAngstrom } from "../structure.js";
import { evaluatePotential, getPotentialModel } from "./potential.js";

/** eV/Å³ → GPa (1 eV/Å³ = 160.21766208 GPa). */
export const EV_PER_CUBIC_ANGSTROM_TO_GPA = 160.21766208;

/** Default strain magnitude (dimensionless). */
export const DEFAULT_ELASTIC_DELTA = 1e-3;
export const MIN_ELASTIC_DELTA = 1e-5;
export const MAX_ELASTIC_DELTA = 1e-2;

/** Default cubic-geometry tolerance in Å. */
export const DEFAULT_CUBIC_TOLERANCE_ANGSTROM = 1e-6;

/** C11(ε11) and C11(ε22) must agree to this relative tolerance. */
export const SYMMETRY_RELATIVE_TOLERANCE = 0.01;

export interface ElasticRequest {
  /** Passed to getPotentialModel(); unknown ids are refused. */
  modelId: string;
  /** Strain magnitude, default 1e-3, allowed range 1e-5..1e-2. */
  delta?: number;
  /** Cubic length/orthogonality tolerance in Å, default 1e-6. */
  toleranceAngstrom?: number;
}

export interface ElasticResult {
  c11GPa: number;
  c12GPa: number;
  c44GPa: number;
  /** Reuss–Voigt–Hill-free isotropic bulk modulus K = (C11 + 2 C12)/3. */
  bulkModulusGPa: number;
  volumeAngstrom3: number;
  /** Total potential energy E0 at the unstrained reference geometry, eV. */
  energyEV: number;
  /** Strain magnitude actually used. */
  delta: number;
  modelId: string;
  limitations: string[];
  validation: { symmetry: boolean; bornStable: boolean };
}

export type ElasticErrorCode =
  "invalid-request" | "invalid-structure" | "not-cubic" | "evaluation-failed" | "non-finite-result";

/** Typed refusal: every elastic-input or numerical failure carries a code. */
export class ElasticError extends Error {
  readonly code: ElasticErrorCode;

  constructor(code: ElasticErrorCode, message: string) {
    super(message);
    this.name = "ElasticError";
    this.code = code;
  }
}

const LIMITATIONS: string[] = [
  "Finite-difference result from a classical potential model; not an experimental or ab-initio value.",
  "No stress tensor is used: constants come from energy differences at ± strain only.",
  "No atomic or cell relaxation and no thermal/free-energy contributions; fixed reference geometry only.",
  "Only valid for an orthogonal, equal-length cubic reference geometry; other cells are refused.",
  "Central finite differences carry O(delta^2) truncation error and inherit the model's cutoff artefacts.",
];

/** Rows are lattice vectors; matVec applies the column-vector transform F·row. */
function applyDeformation(reference: Structure, deformation: Mat3): Structure {
  const lattice = latticeVectorsAngstrom(reference);
  const positions = cartesianPositions(reference);
  const deformedLattice = lattice.map((row) => matVec(deformation, row as Vec3)) as Mat3;
  const deformedPositions = positions.map((position) => matVec(deformation, position!));
  return {
    ...reference,
    length_unit: "angstrom",
    lattice: { vectors: deformedLattice },
    sites: reference.sites.map((site, index) => ({
      ...site,
      // Affine co-deformation of cell and positions keeps fractional coordinates fixed.
      fractional_position: site.fractional_position,
      cartesian_position: deformedPositions[index]!,
    })),
  };
}

/** Makes an angstrom structure so the dispatcher never sees a converted unit twice. */
function toAngstromReference(structure: Structure): Structure {
  const lattice = latticeVectorsAngstrom(structure);
  const positions = cartesianPositions(structure);
  return {
    ...structure,
    length_unit: "angstrom",
    lattice: { vectors: lattice },
    sites: structure.sites.map((site, index) => ({
      ...site,
      cartesian_position: positions[index]!,
    })),
  };
}

function assertCubicReference(structure: Structure, tolerance: number): void {
  const vectors = latticeVectorsAngstrom(structure);
  const finite = vectors.every(
    (row) => row.length === 3 && row.every((value) => Number.isFinite(value)),
  );
  if (!finite) {
    throw new ElasticError(
      "not-cubic",
      "Elastic constants require a cubic cell, but the lattice contains non-finite entries.",
    );
  }
  const lengths = vectors.map((row) => norm(row as Vec3));
  const minLength = Math.min(...lengths);
  if (!(minLength > 0)) {
    throw new ElasticError(
      "not-cubic",
      `Elastic constants require a cubic cell, but a lattice length is zero: [${lengths.join(", ")}] Å.`,
    );
  }
  const lengthsText = lengths.map((value) => value.toFixed(6)).join(", ");
  const deviation = Math.max(...lengths) - minLength;
  if (deviation > tolerance) {
    throw new ElasticError(
      "not-cubic",
      `Elastic constants require equal lattice lengths: [${lengthsText}] Å ` +
        `(spread ${deviation.toExponential(3)} Å exceeds tolerance ${tolerance.toExponential(3)} Å).`,
    );
  }

  const pairs: ReadonlyArray<readonly [number, number]> = [
    [0, 1],
    [1, 2],
    [2, 0],
  ];
  const angles = pairs.map(([i, j]) => {
    const cosine = clamp(
      dot(vectors[i]! as Vec3, vectors[j]! as Vec3) / (lengths[i]! * lengths[j]!),
      -1,
      1,
    );
    return (Math.acos(cosine) * 180) / Math.PI;
  });
  // Orthogonality is checked in Å: the transverse offset of one vector along
  // another must not exceed `tolerance` (i.e. |a·b| <= tolerance·max(|a|,|b|)).
  const orthogonalityToleranceDeg = (Math.asin(Math.min(1, tolerance / minLength)) * 180) / Math.PI;
  for (const [index, [i, j]] of pairs.entries()) {
    const offDiagonal = Math.abs(dot(vectors[i]! as Vec3, vectors[j]! as Vec3));
    if (offDiagonal > tolerance * Math.max(lengths[i]!, lengths[j]!)) {
      throw new ElasticError(
        "not-cubic",
        `Elastic constants require an orthogonal cell: lengths [${lengthsText}] Å, ` +
          `angles [${angles.map((value) => value.toFixed(4)).join(", ")}]°; ` +
          `pair (${i},${j}) is off by ${offDiagonal.toExponential(3)} Å² ` +
          `(tolerance ≈ ${orthogonalityToleranceDeg.toExponential(3)}°).`,
      );
    }
  }
}

function diagonal(a: number, b: number, c: number): Mat3 {
  return [
    [a, 0, 0],
    [0, b, 0],
    [0, 0, c],
  ];
}

/** Deformation I + strain with ε23 = ε32 = s; engineering shear γ23 = 2s. */
function shear23(s: number): Mat3 {
  return [
    [1, 0, 0],
    [0, 1, s],
    [0, s, 1],
  ];
}

function relativeDifference(a: number, b: number): number {
  return Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-12);
}

function requireFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new ElasticError(
      "non-finite-result",
      `Elastic calculation produced a non-finite ${name} (${value}).`,
    );
  }
}

/**
 * Computes C11, C12 and C44 by central finite differences of the potential
 * energy of a cubic reference cell. See the module comment for the strain
 * convention, including the factor-of-two rules for shear and orthorhombic
 * modes.
 */
export function computeCubicElasticConstants(
  structure: Structure,
  request: ElasticRequest,
): ElasticResult {
  const delta = request.delta ?? DEFAULT_ELASTIC_DELTA;
  if (!Number.isFinite(delta) || delta < MIN_ELASTIC_DELTA || delta > MAX_ELASTIC_DELTA) {
    throw new ElasticError(
      "invalid-request",
      `ElasticRequest.delta must be finite and within [${MIN_ELASTIC_DELTA}, ${MAX_ELASTIC_DELTA}], got ${delta}.`,
    );
  }
  const tolerance = request.toleranceAngstrom ?? DEFAULT_CUBIC_TOLERANCE_ANGSTROM;
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    throw new ElasticError(
      "invalid-request",
      `ElasticRequest.toleranceAngstrom must be finite and positive, got ${tolerance}.`,
    );
  }
  assertCubicReference(structure, tolerance);
  let model;
  try {
    model = getPotentialModel(request.modelId);
  } catch (error) {
    throw new ElasticError(
      "invalid-request",
      error instanceof Error ? error.message : String(error),
    );
  }
  const reference = toAngstromReference(structure);
  if (reference.sites.length === 0) {
    throw new ElasticError(
      "invalid-structure",
      "Cannot compute elastic constants of an empty structure.",
    );
  }
  const volume = Math.abs(det3(latticeVectorsAngstrom(reference)));
  if (!(volume > 0) || !Number.isFinite(volume)) {
    throw new ElasticError(
      "invalid-structure",
      `Elastic constants require a positive finite cell volume, got ${volume} Å³.`,
    );
  }

  const evaluateAt = (deformation: Mat3): number =>
    evaluatePotential(applyDeformation(reference, deformation), model).energy;

  const e0 = evaluatePotential(reference, model).energy;
  requireFinite("reference energy E0", e0);
  // The deformation is I + strain: every untouched axis keeps its unit factor.
  const e11Plus = evaluateAt(diagonal(1 + delta, 1, 1));
  const e11Minus = evaluateAt(diagonal(1 - delta, 1, 1));
  const e22Plus = evaluateAt(diagonal(1, 1 + delta, 1));
  const e22Minus = evaluateAt(diagonal(1, 1 - delta, 1));
  const orthoPlus = evaluateAt(diagonal(1 + delta, 1 - delta, 1));
  const orthoMinus = evaluateAt(diagonal(1 - delta, 1 + delta, 1));
  // Shear amplitude δ/2: tensorial ε23 = ε32 = δ/2, engineering γ23 = δ.
  const shearAmplitude = delta / 2;
  const shearPlus = evaluateAt(shear23(shearAmplitude));
  const shearMinus = evaluateAt(shear23(-shearAmplitude));

  const denominator = volume * delta * delta;
  const c11EvPerA3 = (e11Plus + e11Minus - 2 * e0) / denominator;
  const c11FromE22EvPerA3 = (e22Plus + e22Minus - 2 * e0) / denominator;
  // Orthorhombic mode has ΔE = V(C11 − C12)δ² per sign, hence the factor 2.
  const c11MinusC12EvPerA3 = (orthoPlus + orthoMinus - 2 * e0) / (2 * denominator);
  const c12EvPerA3 = c11EvPerA3 - c11MinusC12EvPerA3;
  const c44EvPerA3 = (shearPlus + shearMinus - 2 * e0) / denominator;

  for (const [name, value] of [
    ["C11", c11EvPerA3],
    ["C12", c12EvPerA3],
    ["C44", c44EvPerA3],
  ] as const) {
    requireFinite(name, value);
  }

  const c11GPa = c11EvPerA3 * EV_PER_CUBIC_ANGSTROM_TO_GPA;
  const c12GPa = c12EvPerA3 * EV_PER_CUBIC_ANGSTROM_TO_GPA;
  const c44GPa = c44EvPerA3 * EV_PER_CUBIC_ANGSTROM_TO_GPA;
  const bulkModulusGPa = (c11GPa + 2 * c12GPa) / 3;
  requireFinite("bulk modulus", bulkModulusGPa);

  const symmetry = relativeDifference(c11EvPerA3, c11FromE22EvPerA3) <= SYMMETRY_RELATIVE_TOLERANCE;
  const bornStable = c11GPa - c12GPa > 0 && c11GPa + 2 * c12GPa > 0 && c44GPa > 0;

  return {
    c11GPa,
    c12GPa,
    c44GPa,
    bulkModulusGPa,
    volumeAngstrom3: volume,
    energyEV: e0,
    delta,
    modelId: request.modelId,
    limitations: [...LIMITATIONS],
    validation: { symmetry, bornStable },
  };
}
