import { describe, expect, it } from "vitest";
import { cellVolume, createCrystal } from "@hcs-materials/core";
// The new kernel is imported from source until the coordinator wires the
// package barrel and rebuilds dist; all other helpers come from the package.
import { analyzeLatticeSymmetry } from "../src/symmetry.js";

describe("labeled lattice-metric symmetry report", () => {
  it("reports diamond silicon as cubic with F centering and a 2-site primitive cell", () => {
    const si = createCrystal({ prototype: "diamond", a: 5.431, species: ["Si"] });
    const report = analyzeLatticeSymmetry(si);

    expect(report.crystalSystem).toBe("cubic");
    expect(report.centeringCandidates).toContain("F");
    expect(report.primitiveCell.sites).toHaveLength(2);
    // The conventional diamond cell is fcc: 4 lattice points, so V/4 and a
    // two-atom basis in the primitive cell.
    expect(report.reducedVolumeAngstrom3).toBeCloseTo(cellVolume(si) / 4, 6);
    expect(report.conventionalVolumeAngstrom3).toBeCloseTo(cellVolume(si), 6);
  });

  it("reports bcc iron with I centering and half-volume primitive cell", () => {
    const fe = createCrystal({ prototype: "bcc", a: 2.866, species: ["Fe"] });
    const report = analyzeLatticeSymmetry(fe);

    expect(report.centeringCandidates).toContain("I");
    expect(report.primitiveCell.sites).toHaveLength(1);
    expect(report.reducedVolumeAngstrom3).toBeCloseTo(cellVolume(fe) / 2, 6);
    expect(report.conventionalVolumeAngstrom3).toBeCloseTo(cellVolume(fe), 6);
  });

  it("reports rocksalt NaCl as F-centered with species preserved", () => {
    const nacl = createCrystal({ prototype: "rocksalt", a: 5.64, species: ["Na", "Cl"] });
    const report = analyzeLatticeSymmetry(nacl);

    expect(report.centeringCandidates).toContain("F");
    expect(report.primitiveCell.sites).toHaveLength(2);
    expect(report.primitiveCell.composition?.reduced_formula).toBe("NaCl");
    expect(new Set(report.primitiveCell.sites.map((site) => site.species))).toEqual(
      new Set(["Na", "Cl"]),
    );
    expect(report.reducedVolumeAngstrom3).toBeCloseTo(cellVolume(nacl) / 4, 6);
  });

  it("reports wurtzite as a hexagonal metric candidate with explicit limitations", () => {
    const wurtzite = createCrystal({
      prototype: "wurtzite",
      a: 3.82,
      c: 6.26,
      species: ["Zn", "O"],
    });
    const report = analyzeLatticeSymmetry(wurtzite);

    expect(report.crystalSystem).toBe("hexagonal");
    const limitations = report.limitations.join(" ").toLowerCase();
    expect(limitations).toMatch(/space.group/);
    expect(limitations).toContain("trigonal");
  });

  it("falls back to triclinic/monoclinic for a perturbed cell", () => {
    const si = createCrystal({ prototype: "diamond", a: 5.431, species: ["Si"] });
    const perturbed = {
      ...si,
      lattice: {
        vectors: [
          [5.4, 0, 0],
          [0.6, 5.1, 0],
          [0.4, 0.3, 5.7],
        ] as typeof si.lattice.vectors,
      },
    };
    const report = analyzeLatticeSymmetry(perturbed);

    expect(["triclinic", "monoclinic"]).toContain(report.crystalSystem);
    expect(report.centeringCandidates).toContain("P");
  });

  it("does not report F centering when a rocksalt sublattice species is swapped", () => {
    const nacl = createCrystal({ prototype: "rocksalt", a: 5.64, species: ["Na", "Cl"] });
    const swapped = {
      ...nacl,
      sites: nacl.sites.map((site, index) =>
        index === 4 ? { ...site, species: "Na", label: "Na5" } : site,
      ),
    };
    const report = analyzeLatticeSymmetry(swapped);

    expect(report.centeringCandidates).not.toContain("F");
    expect(report.primitiveCell.sites).toHaveLength(swapped.sites.length);
    expect(report.reducedVolumeAngstrom3).toBeCloseTo(cellVolume(swapped), 6);
  });

  it("never assigns a space group and always labels the method lattice-metric", () => {
    const cu = createCrystal({ prototype: "fcc", a: 3.615, species: ["Cu"] });
    const report = analyzeLatticeSymmetry({ ...cu, space_group: { symbol: "Fm-3m" } });

    expect(report.method).toBe("lattice-metric");
    expect("space_group" in report).toBe(false);
    expect("space_group" in report.primitiveCell).toBe(false);
    expect(report.limitations.join(" ").toLowerCase()).toContain("spglib");
  });

  it("returns P only for empty or duplicated site sets without throwing", () => {
    const cu = createCrystal({ prototype: "fcc", a: 3.615, species: ["Cu"] });
    const empty = { ...cu, sites: [] as typeof cu.sites };
    const duplicated = {
      ...cu,
      sites: [
        { species: "Cu", fractional_position: [0, 0, 0] as [number, number, number] },
        { species: "Cu", fractional_position: [0, 0, 0] as [number, number, number] },
      ] as typeof cu.sites,
    };

    expect(analyzeLatticeSymmetry(empty).centeringCandidates).toEqual(["P"]);
    expect(analyzeLatticeSymmetry(duplicated).centeringCandidates).toEqual(["P"]);
  });
});
