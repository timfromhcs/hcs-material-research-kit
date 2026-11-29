import { describe, expect, it } from "vitest";
import {
  cartesianPositions,
  createCrystal,
  distanceBetween,
  exportStructure,
  importStructure,
  makeSlab,
  norm,
  structureHash,
  sub,
} from "@hcs-materials/core";

const A_SI = 5.431;

const silicon = () =>
  createCrystal({ prototype: "diamond", a: A_SI, species: ["Si"], displayName: "Si bulk" });

/** Cartesian projection onto a unit normal. */
const projection = (position: readonly number[], direction: readonly number[]): number =>
  position[0]! * direction[0]! + position[1]! * direction[1]! + position[2]! * direction[2]!;

describe("makeSlab: Si(100) diamond", () => {
  it("puts 2 atoms per layer in the a x a surface cell and sets the normal length to d*layers + vacuum", () => {
    const vacuum = 10;
    for (const [layers, expectedAtoms] of [
      [1, 8],
      [2, 16],
    ] as const) {
      const slab = makeSlab(silicon(), { miller: [1, 0, 0], layers, vacuum });

      // Two atoms on each of the four quarter-a planes inside one d = a repeat.
      expect(slab.sites).toHaveLength(expectedAtoms);
      const perPlane = new Map<number, number>();
      const normal = slab.lattice.vectors[2]!.map((x) => x / (A_SI * layers + vacuum));
      for (const position of cartesianPositions(slab)) {
        const key = Math.round(projection(position, normal) * 1e6);
        perPlane.set(key, (perPlane.get(key) ?? 0) + 1);
      }
      expect(perPlane.size).toBe(4 * layers);
      expect([...perPlane.values()].every((count) => count === 2)).toBe(true);

      // d(100) = a; the third vector is exactly d*layers + vacuum along +x.
      const length = norm(slab.lattice.vectors[2]!);
      expect(length).toBeCloseTo(A_SI * layers + vacuum, 9);
      expect(slab.lattice.vectors[2]![1]).toBeCloseTo(0, 12);
      expect(slab.lattice.vectors[2]![2]).toBeCloseTo(0, 12);
      expect(norm(slab.lattice.vectors[0]!)).toBeCloseTo(A_SI, 9);
      expect(norm(slab.lattice.vectors[1]!)).toBeCloseTo(A_SI, 9);

      // The vacuum region above the topmost atomic plane is empty.
      const top = Math.max(...cartesianPositions(slab).map((p) => projection(p, normal)));
      expect(top).toBeLessThanOrEqual(A_SI * layers + 1e-9);
      expect(length - top).toBeGreaterThanOrEqual(vacuum - 1e-9);
    }
  });
});

describe("makeSlab: Si(111)", () => {
  it("uses the a*sqrt(2) conventional-cell surface vectors and keeps atoms > 1 A apart", () => {
    const vacuum = 8;
    const layers = 2;
    const slab = makeSlab(silicon(), { miller: [1, 1, 1], layers, vacuum });

    // The smallest INTEGER surface cell of the conventional 8-atom Si cell is
    // (a,-a,0) x (-a,a,0): both edges are a*sqrt(2), i.e. 4x the primitive
    // fcc(111) surface cell. This is the documented construction choice.
    expect(norm(slab.lattice.vectors[0]!)).toBeCloseTo(A_SI * Math.SQRT2, 9);
    expect(norm(slab.lattice.vectors[1]!)).toBeCloseTo(A_SI * Math.SQRT2, 9);
    expect(slab.sites).toHaveLength(16);

    const d111 = A_SI / Math.sqrt(3);
    expect(norm(slab.lattice.vectors[2]!)).toBeCloseTo(layers * d111 + vacuum, 8);
    for (let i = 0; i < slab.sites.length; i++) {
      for (let j = i + 1; j < slab.sites.length; j++) {
        expect(distanceBetween(slab, i, j)).toBeGreaterThan(1);
      }
    }
  });
});

describe("makeSlab: rejected cells and requests", () => {
  it("refuses a hexagonal wurtzite cell with an orthogonal/hexagonal error", () => {
    const wurtzite = createCrystal({
      prototype: "wurtzite",
      a: 3.25,
      c: 5.2,
      species: ["Zn", "O"],
    });
    expect(() => makeSlab(wurtzite, { miller: [0, 0, 1], layers: 1, vacuum: 10 })).toThrow(
      /orthogonal|hexagonal/i,
    );
  });

  it("refuses an all-zero Miller index and names the rejected value", () => {
    expect(() => makeSlab(silicon(), { miller: [0, 0, 0], layers: 1, vacuum: 10 })).toThrow(
      /Miller index \[0, 0, 0\]/,
    );
  });

  it("refuses non-integer Miller components and names the rejected value", () => {
    expect(() => makeSlab(silicon(), { miller: [0.5, 0, 0], layers: 1, vacuum: 10 })).toThrow(
      /Miller index \[0\.5, 0, 0\]/,
    );
  });

  it("refuses Miller components outside -1..1 and names the rejected value", () => {
    expect(() => makeSlab(silicon(), { miller: [2, 0, 0], layers: 1, vacuum: 10 })).toThrow(
      /Miller index \[2, 0, 0\]/,
    );
  });

  it("refuses layers outside 1..20 and names the rejected value", () => {
    expect(() => makeSlab(silicon(), { miller: [1, 0, 0], layers: 0, vacuum: 10 })).toThrow(
      /layers 0/,
    );
    expect(() => makeSlab(silicon(), { miller: [1, 0, 0], layers: 21, vacuum: 10 })).toThrow(
      /layers 21/,
    );
  });

  it("refuses non-positive and oversized vacuum and names the rejected value", () => {
    expect(() => makeSlab(silicon(), { miller: [1, 0, 0], layers: 1, vacuum: 0 })).toThrow(
      /vacuum 0/,
    );
    expect(() => makeSlab(silicon(), { miller: [1, 0, 0], layers: 1, vacuum: -3 })).toThrow(
      /vacuum -3/,
    );
    expect(() => makeSlab(silicon(), { miller: [1, 0, 0], layers: 1, vacuum: 101 })).toThrow(
      /vacuum 101/,
    );
  });

  it("refuses a slab that would contain more than 20000 atoms", () => {
    const base = createCrystal({ prototype: "sc", a: 3, species: ["Cu"] });
    const template = base.sites[0]!;
    // 2000 distinct in-plane sites, all at z=0; 11 layers => 22000 atoms.
    const sites = Array.from({ length: 2000 }, (_, i) => ({
      ...template,
      label: `Cu${i + 1}`,
      fractional_position: [(i % 100) / 100, Math.floor(i / 100) / 20, 0] as [
        number,
        number,
        number,
      ],
    }));
    expect(() =>
      makeSlab({ ...base, sites }, { miller: [0, 0, 1], layers: 11, vacuum: 10 }),
    ).toThrow(/22000 atoms.*20000/);
  });
});

describe("makeSlab: metadata and ordering", () => {
  it("marks the third axis non-periodic and records the Miller plane in generated notes", () => {
    const slab = makeSlab(silicon(), { miller: [1, 1, 1], layers: 2, vacuum: 8 });
    expect(slab.pbc).toEqual([true, true, false]);
    expect(slab.source?.format).toBe("generated");
    expect(slab.source?.notes).toMatch(/Miller \(111\)/);
    expect(slab.source?.notes).toMatch(/layers=2/);
    expect(slab.source?.notes).toMatch(/vacuum=8/);
    expect(slab.updated_at).toBeDefined();
    expect(slab.composition?.total_atoms).toBe(slab.sites.length);
    expect(slab.validation?.status).not.toBe("invalid");
  });

  it("orders sites deterministically and honours a fractional normal shift", () => {
    // 0.1 d is not a sublayer of the diamond stacking, so the lowest atom
    // really moves by 0.1 d rather than being replaced by another image.
    const request = {
      miller: [0, 0, 1] as [number, number, number],
      layers: 2,
      vacuum: 8,
      shift: 0.1,
    };
    const a = makeSlab(silicon(), request);
    const b = makeSlab(silicon(), request);
    expect(a.sites.map((site) => site.label)).toEqual(b.sites.map((site) => site.label));
    expect(structureHash(a)).toBe(structureHash(b));

    const unshifted = makeSlab(silicon(), { miller: [0, 0, 1], layers: 2, vacuum: 8 });
    expect(a.sites).toHaveLength(unshifted.sites.length);
    const normal = a.lattice.vectors[2]!.map((x) => x / norm(a.lattice.vectors[2]!));
    const lowest = (positions: ReturnType<typeof cartesianPositions>): number =>
      Math.min(...positions.map((p) => projection(p, normal)));
    expect(lowest(cartesianPositions(a))).toBeCloseTo(
      lowest(cartesianPositions(unshifted)) + 0.1 * A_SI,
      6,
    );
  });
});

describe("makeSlab: IO round-trip", () => {
  it("preserves cartesian positions and pbc[2] = false through hcs-json and extxyz", () => {
    const slab = makeSlab(silicon(), { miller: [1, 1, 1], layers: 2, vacuum: 8 });
    const expected = cartesianPositions(slab);
    for (const [format, filename] of [
      ["hcs-json", "slab.json"],
      ["xyz", "slab.xyz"],
    ] as const) {
      const again = importStructure(exportStructure(slab, format), filename).structure;
      expect(again.pbc).toEqual([true, true, false]);
      expect(again.sites).toHaveLength(slab.sites.length);
      const actual = cartesianPositions(again);
      for (let i = 0; i < actual.length; i++) {
        expect(norm(sub(actual[i]!, expected[i]!))).toBeLessThan(1e-6);
      }
    }
  });

  it("documents that POSCAR preserves positions but always reports pbc = [true, true, true]", () => {
    const slab = makeSlab(silicon(), { miller: [0, 0, 1], layers: 2, vacuum: 8 });
    const again = importStructure(exportStructure(slab, "poscar"), "slab.poscar").structure;
    expect(again.pbc).toEqual([true, true, true]); // POSCAR has no pbc field.
    const expected = cartesianPositions(slab);
    const actual = cartesianPositions(again);
    for (let i = 0; i < actual.length; i++) {
      expect(norm(sub(actual[i]!, expected[i]!))).toBeLessThan(1e-6);
    }
  });

  it("documents that CIF cannot preserve slab orientation or pbc", () => {
    const slab = makeSlab(silicon(), { miller: [1, 1, 1], layers: 2, vacuum: 8 });
    const again = importStructure(exportStructure(slab, "cif"), "slab.cif").structure;
    // CIF stores cell lengths/angles, not the full vector matrix, and no pbc.
    expect(again.pbc).toEqual([true, true, true]);
  });
});
