import { describe, expect, it } from "vitest";
import {
  computeCubicElasticConstants,
  ElasticError,
  EV_PER_CUBIC_ANGSTROM_TO_GPA,
} from "../src/kernels/elastic.js";
import { evaluatePotential, getPotentialModel } from "../src/kernels/potential.js";
import { createCrystal, makeSupercell } from "../src/build.js";
import { cartesianPositions, latticeVectorsAngstrom } from "../src/structure.js";
import { det3, matVec, type Mat3, type Vec3 } from "../src/linalg.js";
import type { Structure } from "../src/types.js";

const LJ_MODEL = "lj.noble-gases.v1";
const ARGON_SIGMA = 3.405;
/** fcc nearest-neighbour distance at the Lennard-Jones minimum 2^(1/6)·σ. */
const fccParameter = 2 ** (1 / 6) * ARGON_SIGMA * Math.SQRT2;

function argonFcc(): Structure {
  return makeSupercell(createCrystal({ prototype: "fcc", a: fccParameter, species: ["Ar"] }), {
    na: 2,
    nb: 2,
    nc: 2,
  });
}

/** Independent strain application used to verify the finite-difference factors. */
function strained(structure: Structure, deformation: Mat3): Structure {
  const lattice = latticeVectorsAngstrom(structure);
  const positions = cartesianPositions(structure);
  return {
    ...structure,
    length_unit: "angstrom",
    lattice: {
      vectors: lattice.map((row) => matVec(deformation, row as Vec3)) as Mat3,
    },
    sites: structure.sites.map((site, index) => ({
      ...site,
      fractional_position: site.fractional_position,
      cartesian_position: matVec(deformation, positions[index]!),
    })),
  };
}

function diagonalDeformation(axis: 0 | 1 | 2, strain: number): Mat3 {
  const diagonal = [1, 1, 1];
  diagonal[axis] = 1 + strain;
  return [
    [diagonal[0]!, 0, 0],
    [0, diagonal[1]!, 0],
    [0, 0, diagonal[2]!],
  ];
}

function shearDeformation(amplitude: number): Mat3 {
  // ε23 = ε32 = amplitude; γ23 = 2·amplitude.
  return [
    [1, 0, 0],
    [0, 1, amplitude],
    [0, amplitude, 1],
  ];
}

describe("cubic elastic constants (finite differences)", () => {
  it("computes finite constants, positive bulk modulus and honest validation flags for fcc argon", () => {
    const result = computeCubicElasticConstants(argonFcc(), { modelId: LJ_MODEL, delta: 1e-3 });
    for (const value of [
      result.c11GPa,
      result.c12GPa,
      result.c44GPa,
      result.bulkModulusGPa,
      result.energyEV,
      result.volumeAngstrom3,
    ]) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(result.bulkModulusGPa).toBeGreaterThan(0);
    expect(result.validation.symmetry).toBe(true);
    expect(typeof result.validation.bornStable).toBe("boolean");
    expect(result.delta).toBe(1e-3);
    expect(result.modelId).toBe(LJ_MODEL);
    expect(result.volumeAngstrom3).toBeCloseTo(fccParameter ** 3 * 8, 6);
    expect(result.limitations.join(" ")).toContain("not an experimental or ab-initio value");
    expect(result.limitations.join(" ")).toContain("relaxation");
  });

  it("reproduces C11 with the epsilon22 mode within the documented 1% tolerance", () => {
    const structure = argonFcc();
    const delta = 1e-3;
    const result = computeCubicElasticConstants(structure, { modelId: LJ_MODEL, delta });
    const volume = Math.abs(det3(latticeVectorsAngstrom(structure)));
    const model = getPotentialModel(LJ_MODEL);
    const energyAt = (deformation: Mat3) =>
      evaluatePotential(strained(structure, deformation), model).energy;
    const e0 = evaluatePotential(structure, model).energy;

    const c11From11 =
      (energyAt(diagonalDeformation(0, delta)) +
        energyAt(diagonalDeformation(0, -delta)) -
        2 * e0) /
      (volume * delta * delta);
    const c11From22 =
      (energyAt(diagonalDeformation(1, delta)) +
        energyAt(diagonalDeformation(1, -delta)) -
        2 * e0) /
      (volume * delta * delta);

    expect(Math.abs(c11From11 - c11From22) / Math.abs(c11From11)).toBeLessThan(0.01);
    expect(result.validation.symmetry).toBe(true);
    expect(result.c11GPa).toBeCloseTo(c11From11 * EV_PER_CUBIC_ANGSTROM_TO_GPA, 8);
  });

  it("refuses non-cubic cells with a typed error naming lengths and angles", () => {
    const wurtzite = createCrystal({
      prototype: "wurtzite",
      a: 3.2495,
      c: 5.2069,
      species: ["Zn", "O"],
      u: 0.3819,
    });
    expect(() => computeCubicElasticConstants(wurtzite, { modelId: LJ_MODEL })).toThrowError(
      ElasticError,
    );
    expect(() => computeCubicElasticConstants(wurtzite, { modelId: LJ_MODEL })).toThrow(
      /cubic|lengths|angles/i,
    );

    const stretched: Structure = {
      ...argonFcc(),
      lattice: {
        vectors: [
          [fccParameter, 0, 0],
          [0, fccParameter, 0],
          [0, 0, fccParameter * 1.05],
        ] as Mat3,
      },
    };
    expect(() => computeCubicElasticConstants(stretched, { modelId: LJ_MODEL })).toThrowError(
      ElasticError,
    );
    expect(() => computeCubicElasticConstants(stretched, { modelId: LJ_MODEL })).toThrow(/lengths/);
  });

  it("refuses an unknown model id and a delta outside 1e-5..1e-2", () => {
    const structure = argonFcc();
    expect(() =>
      computeCubicElasticConstants(structure, { modelId: "no.such.model" }),
    ).toThrowError(ElasticError);
    expect(() => computeCubicElasticConstants(structure, { modelId: "no.such.model" })).toThrow(
      /Unknown potential model/,
    );
    for (const delta of [1e-6, 1e-1, Number.NaN]) {
      expect(() =>
        computeCubicElasticConstants(structure, { modelId: LJ_MODEL, delta }),
      ).toThrowError(ElasticError);
      expect(() => computeCubicElasticConstants(structure, { modelId: LJ_MODEL, delta })).toThrow(
        /delta/,
      );
    }
  });

  it("scales the epsilon23 shear second difference as V*C44*delta^2", () => {
    const structure = argonFcc();
    const delta = 1e-3;
    const result = computeCubicElasticConstants(structure, { modelId: LJ_MODEL, delta });
    const model = getPotentialModel(LJ_MODEL);
    const volume = Math.abs(det3(latticeVectorsAngstrom(structure)));
    const energyAt = (deformation: Mat3) =>
      evaluatePotential(strained(structure, deformation), model).energy;
    const e0 = evaluatePotential(structure, model).energy;

    // ε23 = ε32 = δ/2, so the engineering shear γ23 = δ.
    const plus = energyAt(shearDeformation(delta / 2));
    const minus = energyAt(shearDeformation(-delta / 2));
    const secondDifference = (plus + minus - 2 * e0) / (volume * delta * delta);
    const c44EvPerA3 = result.c44GPa / EV_PER_CUBIC_ANGSTROM_TO_GPA;
    expect(Math.abs(secondDifference - c44EvPerA3) / Math.abs(c44EvPerA3)).toBeLessThan(0.01);

    // The wrong (double-amplitude) tensorial convention gives four times the difference.
    const doublePlus = energyAt(shearDeformation(delta));
    const doubleMinus = energyAt(shearDeformation(-delta));
    const doubleSecondDifference = (doublePlus + doubleMinus - 2 * e0) / (volume * delta * delta);
    expect(doubleSecondDifference / secondDifference).toBeCloseTo(4, 1);
  });

  it("is deterministic for identical inputs", () => {
    const request = { modelId: LJ_MODEL, delta: 5e-4 };
    const first = computeCubicElasticConstants(argonFcc(), request);
    const second = computeCubicElasticConstants(argonFcc(), request);
    expect(first).toEqual(second);
  });
});
