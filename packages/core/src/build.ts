import type { Site, Structure } from "./types.js";
import { SCHEMA_VERSION } from "./types.js";
import type { Mat3, Vec3 } from "./linalg.js";
import { det3 } from "./linalg.js";
import { baseSymbol } from "./elements.js";
import { compositionOf, newStructureId, validateStructure, wrapFractional } from "./structure.js";

export type CrystalPrototype =
  | "sc"
  | "bcc"
  | "fcc"
  | "hcp"
  | "diamond"
  | "rocksalt"
  | "cesiumchloride"
  | "perovskite"
  | "wurtzite";

export interface CrystalRequest {
  prototype: CrystalPrototype;
  /** Conventional lattice parameter a in angstrom. */
  a: number;
  /** c/a ratio helper: c in angstrom (hcp, wurtzite). */
  c?: number;
  /** Species placeholders, e.g. ["Na", "Cl"] or ["Sr", "Ti", "O"]. */
  species: string[];
  /** Internal parameter u for wurtzite (default 0.375). */
  u?: number;
  displayName?: string;
}

interface PrototypeDefinition {
  /** Human description of the conventional cell used here. */
  readonly description: string;
  readonly speciesCount: number;
  readonly needsC: boolean;
  readonly lattice: (request: Required<Pick<CrystalRequest, "a" | "c" | "u">>) => Mat3;
  readonly basis: (species: string[], u: number) => Array<{ species: string; f: Vec3 }>;
}

const cubic = (a: number): Mat3 => [
  [a, 0, 0],
  [0, a, 0],
  [0, 0, a],
];

const FCC_BASIS: Vec3[] = [
  [0, 0, 0],
  [0, 0.5, 0.5],
  [0.5, 0, 0.5],
  [0.5, 0.5, 0],
];

const PROTOTYPES: Record<CrystalPrototype, PrototypeDefinition> = {
  sc: {
    description: "Simple cubic, 1 atom per conventional cell.",
    speciesCount: 1,
    needsC: false,
    lattice: ({ a }) => cubic(a),
    basis: ([xs]) => [{ species: xs!, f: [0, 0, 0] }],
  },
  bcc: {
    description: "Body-centred cubic, 2 atoms per conventional cell.",
    speciesCount: 1,
    needsC: false,
    lattice: ({ a }) => cubic(a),
    basis: ([xs]) => [
      { species: xs!, f: [0, 0, 0] },
      { species: xs!, f: [0.5, 0.5, 0.5] },
    ],
  },
  fcc: {
    description: "Face-centred cubic, 4 atoms per conventional cell.",
    speciesCount: 1,
    needsC: false,
    lattice: ({ a }) => cubic(a),
    basis: ([xs]) => FCC_BASIS.map((f) => ({ species: xs!, f })),
  },
  hcp: {
    description:
      "Hexagonal close packed, 2 atoms per hexagonal cell; ideal c/a = sqrt(8/3) unless specified.",
    speciesCount: 1,
    needsC: true,
    lattice: ({ a, c }) => [
      [a, 0, 0],
      [-a / 2, (a * Math.sqrt(3)) / 2, 0],
      [0, 0, c],
    ],
    basis: ([xs]) => [
      { species: xs!, f: [1 / 3, 2 / 3, 0.25] },
      { species: xs!, f: [2 / 3, 1 / 3, 0.75] },
    ],
  },
  diamond: {
    description:
      "Diamond cubic (fcc plus two-atom basis), 8 atoms per conventional cell. a for Si is 5.431 Å.",
    speciesCount: 1,
    needsC: false,
    lattice: ({ a }) => cubic(a),
    basis: ([xs]) => [
      ...FCC_BASIS.map((f) => ({ species: xs!, f })),
      ...FCC_BASIS.map((f) => ({
        species: xs!,
        f: [f[0] + 0.25, f[1] + 0.25, f[2] + 0.25] as Vec3,
      })),
    ],
  },
  rocksalt: {
    description:
      "Rock-salt (NaCl-type), 8 atoms per conventional cell: two interpenetrating fcc lattices.",
    speciesCount: 2,
    needsC: false,
    lattice: ({ a }) => cubic(a),
    basis: ([anion, cation]) => [
      ...FCC_BASIS.map((f) => ({ species: anion!, f })),
      ...FCC_BASIS.map((f) => ({ species: cation!, f: [f[0] + 0.5, f[1], f[2]] as Vec3 })),
    ],
  },
  cesiumchloride: {
    description: "Caesium-chloride type, 2 atoms per conventional cell (simple cubic lattice).",
    speciesCount: 2,
    needsC: false,
    lattice: ({ a }) => cubic(a),
    basis: ([anion, cation]) => [
      { species: anion!, f: [0, 0, 0] },
      { species: cation!, f: [0.5, 0.5, 0.5] },
    ],
  },
  perovskite: {
    description:
      "Cubic ABO3 perovskite: A at corners, B at body centre, O at face centres (5 atoms).",
    speciesCount: 3,
    needsC: false,
    lattice: ({ a }) => cubic(a),
    basis: ([aSpecies, bSpecies, oSpecies]) => [
      { species: aSpecies!, f: [0, 0, 0] },
      { species: bSpecies!, f: [0.5, 0.5, 0.5] },
      { species: oSpecies!, f: [0.5, 0.5, 0] },
      { species: oSpecies!, f: [0.5, 0, 0.5] },
      { species: oSpecies!, f: [0, 0.5, 0.5] },
    ],
  },
  wurtzite: {
    description:
      "Wurtzite (ZnS-type), 4 atoms per hexagonal cell with internal parameter u (default 0.375).",
    speciesCount: 2,
    needsC: true,
    lattice: ({ a, c }) => [
      [a, 0, 0],
      [-a / 2, (a * Math.sqrt(3)) / 2, 0],
      [0, 0, c],
    ],
    basis: ([anion, cation], u) => [
      { species: anion!, f: [1 / 3, 2 / 3, 0] },
      { species: anion!, f: [2 / 3, 1 / 3, 0.5] },
      { species: cation!, f: [1 / 3, 2 / 3, u] },
      { species: cation!, f: [2 / 3, 1 / 3, u + 0.5] },
    ],
  },
};

export function prototypeInfo(prototype: CrystalPrototype): {
  description: string;
  speciesCount: number;
  needsC: boolean;
  defaultCA: number | null;
} {
  const def = PROTOTYPES[prototype];
  return {
    description: def.description,
    speciesCount: def.speciesCount,
    needsC: def.needsC,
    defaultCA: def.needsC ? Math.sqrt(8 / 3) : null,
  };
}

export function createCrystal(request: CrystalRequest): Structure {
  const def = PROTOTYPES[request.prototype];
  if (!def) throw new Error(`Unknown crystal prototype '${request.prototype}'`);
  if (!(request.a > 0)) throw new Error("Lattice parameter a must be positive");
  if (request.species.length < def.speciesCount) {
    throw new Error(
      `Prototype '${request.prototype}' needs ${def.speciesCount} species, got ${request.species.length}`,
    );
  }
  const c = request.c ?? request.a * Math.sqrt(8 / 3);
  if (def.needsC && !(c > 0)) throw new Error("Lattice parameter c must be positive");
  const u = request.u ?? 0.375;

  const vectors = def.lattice({ a: request.a, c, u });
  if (!(Math.abs(det3(vectors)) > 1e-8)) {
    throw new Error("Generated lattice is degenerate; check a and c");
  }

  const sites: Site[] = def.basis(request.species, u).map((entry, index) => ({
    species: baseSymbol(entry.species),
    label: `${baseSymbol(entry.species)}${index + 1}`,
    fractional_position: entry.f as Vec3,
    occupancy: 1,
  }));

  const structure: Structure = {
    schema_version: SCHEMA_VERSION,
    structure_id: newStructureId(),
    display_name: request.displayName ?? `${request.species.join("")} (${request.prototype})`,
    length_unit: "angstrom",
    lattice: { vectors },
    pbc: [true, true, true],
    sites,
    source: { format: "generated", notes: `Prototype ${request.prototype}` },
    created_at: new Date().toISOString(),
  };
  const withMeta: Structure = {
    ...structure,
    composition: compositionOf(structure.sites),
    validation: validateStructure(structure),
  };
  // Equivalent periodic images must not change the structure identity.
  return wrapFractional(withMeta);
}

export interface SupercellRequest {
  na: number;
  nb: number;
  nc: number;
}

/** Repeats the cell na x nb x nc, keeping fractional coordinates in [0,1). */
export function makeSupercell(structure: Structure, request: SupercellRequest): Structure {
  const { na, nb, nc } = request;
  for (const [label, value] of [
    ["na", na],
    ["nb", nb],
    ["nc", nc],
  ] as const) {
    if (!Number.isInteger(value) || value < 1 || value > 20) {
      throw new Error(
        `Supercell repetition ${label} must be an integer between 1 and 20, got ${value}`,
      );
    }
  }
  const total = na * nb * nc * structure.sites.length;
  if (total > 20_000) {
    throw new Error(
      `Supercell would contain ${total} atoms; the current O(N²) reference kernels support at most 20000.`,
    );
  }
  const m = structure.lattice.vectors;
  const vectors: Mat3 = [
    [m[0][0] * na, m[0][1] * na, m[0][2] * na],
    [m[1][0] * nb, m[1][1] * nb, m[1][2] * nb],
    [m[2][0] * nc, m[2][1] * nc, m[2][2] * nc],
  ];
  const sites: Site[] = [];
  for (let i = 0; i < na; i++) {
    for (let j = 0; j < nb; j++) {
      for (let k = 0; k < nc; k++) {
        for (const site of structure.sites) {
          const f = site.fractional_position;
          const position: Vec3 = [(f[0] + i) / na, (f[1] + j) / nb, (f[2] + k) / nc];
          sites.push({
            ...site,
            label: `${site.label ?? site.species}_${i}${j}${k}`,
            fractional_position: position,
            cartesian_position: undefined,
          });
        }
      }
    }
  }
  const next = wrapFractional({
    ...structure,
    structure_id: newStructureId(),
    display_name: `${structure.display_name ?? structure.structure_id} ${na}x${nb}x${nc}`,
    lattice: { vectors },
    sites,
    source: {
      format: "generated",
      notes: `Supercell ${na}x${nb}x${nc} of ${structure.structure_id}`,
    },
    updated_at: new Date().toISOString(),
  });
  return { ...next, composition: compositionOf(next.sites), validation: validateStructure(next) };
}

export function substituteSpecies(
  structure: Structure,
  indices: number[],
  species: string,
): Structure {
  if (indices.length === 0) throw new Error("No sites selected for substitution");
  const target = baseSymbol(species);
  const set = new Set(indices);
  for (const index of set) {
    if (index < 0 || index >= structure.sites.length)
      throw new Error(`Site index ${index} out of range`);
  }
  const sites = structure.sites.map((site, index) =>
    set.has(index)
      ? { ...site, species: target, label: `${target}${index + 1}`, charge: undefined }
      : site,
  );
  return withDerived(structure, sites, `Substitute ${set.size} site(s) with ${target}`);
}

export function createVacancy(structure: Structure, indices: number[]): Structure {
  const set = new Set(indices);
  if (set.size === 0) throw new Error("No sites selected for vacancy creation");
  if (set.size >= structure.sites.length) {
    throw new Error("Cannot remove every atom; a structure needs at least one site");
  }
  const sites = structure.sites.filter((_, index) => !set.has(index));
  return withDerived(structure, sites, `Removed ${set.size} site(s)`);
}

export function addAtom(structure: Structure, species: string, fractional: Vec3): Structure {
  if (fractional.some((x) => !Number.isFinite(x))) {
    throw new Error("Fractional coordinates must be finite numbers");
  }
  const symbol = baseSymbol(species);
  const sites = [
    ...structure.sites,
    {
      species: symbol,
      label: `${symbol}${structure.sites.length + 1}`,
      fractional_position: fractional,
      occupancy: 1,
    } satisfies Site,
  ];
  return withDerived(structure, sites, `Added ${symbol}`);
}

export function setSitePosition(structure: Structure, index: number, fractional: Vec3): Structure {
  const site = structure.sites[index];
  if (!site) throw new Error(`Site index ${index} out of range`);
  const sites = structure.sites.map((current, i) =>
    i === index
      ? { ...current, fractional_position: fractional as Vec3, cartesian_position: undefined }
      : current,
  );
  return withDerived(structure, sites, `Moved site ${index}`);
}

function withDerived(structure: Structure, sites: Site[], note: string): Structure {
  const next = wrapFractional({
    ...structure,
    structure_id: newStructureId(),
    sites,
    source: { format: "generated", notes: note },
    updated_at: new Date().toISOString(),
  });
  return { ...next, composition: compositionOf(next.sites), validation: validateStructure(next) };
}

// ---------------------------------------------------------------------------
// Miller-index slabs. Geometry only: an ideal, unreconstructed termination of a
// bulk lattice. Imports are appended here so the builders above stay untouched.
// ---------------------------------------------------------------------------
import { cross, dot, inverse3, norm, normalize, scale, vecMat } from "./linalg.js";
import { latticeVectorsAngstrom } from "./structure.js";

export interface SlabRequest {
  /** Integer Miller indices; each component is -1..1 and they are not all zero. */
  miller: [number, number, number];
  /** Number of bulk d-spacings included below the vacuum (1..20). */
  layers: number;
  /** Vacuum thickness in angstrom (0 < vacuum <= 100). */
  vacuum: number;
  /** Fractional offset along the surface normal in units of d (default 0). */
  shift?: number;
}

const SLAB_MAX_ATOMS = 20_000;
const SLAB_ORTHOGONALITY_TOLERANCE = 1e-6;

function slabMillerList(miller: readonly number[]): string {
  return `[${miller.join(", ")}]`;
}

function slabPlaneLabel(miller: readonly number[]): string {
  return `(${miller.join("")})`;
}

function slabNoNegativeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

interface SlabCandidate {
  template: Site;
  species: string;
  fractional: Vec3;
  cartesian: Vec3;
  normal: number;
  order: number;
}

/**
 * Builds an ideal slab of an orthogonal (non-hexagonal) bulk cell.
 *
 * The in-plane cell is the smallest integer surface cell (the two shortest
 * independent bulk translations satisfying h*p + k*q + l*r = 0). The third
 * vector is d*layers + vacuum along the unit normal (h/a, k/b, l/c), where d
 * is the Miller interplanar spacing. Only the two in-plane directions remain
 * periodic; atoms are selected by their cartesian normal coordinate and their
 * fractional coordinates are re-derived from the new cell.
 */
export function makeSlab(structure: Structure, request: SlabRequest): Structure {
  const miller = request?.miller;
  if (!Array.isArray(miller) || miller.length !== 3) {
    throw new Error(
      `makeSlab: Miller index ${JSON.stringify(miller)} must be three integers in -1..1`,
    );
  }
  const indices: Vec3 = [miller[0]!, miller[1]!, miller[2]!];
  if (!indices.every((value) => Number.isInteger(value))) {
    throw new Error(
      `makeSlab: Miller index ${slabMillerList(indices)} must contain integers only, got ${JSON.stringify(miller)}`,
    );
  }
  if (indices.some((value) => Math.abs(value) > 1)) {
    throw new Error(
      `makeSlab: Miller index ${slabMillerList(indices)} has a component outside -1..1; ` +
        `only low-index planes are supported`,
    );
  }
  if (indices.every((value) => value === 0)) {
    throw new Error(`makeSlab: Miller index ${slabMillerList(indices)} must not be all zero`);
  }
  const [h, k, l] = indices;

  const layers = request.layers;
  if (!Number.isInteger(layers) || layers < 1 || layers > 20) {
    throw new Error(`makeSlab: layers ${layers} must be an integer between 1 and 20`);
  }
  const vacuum = request.vacuum;
  if (!Number.isFinite(vacuum) || vacuum <= 0 || vacuum > 100) {
    throw new Error(`makeSlab: vacuum ${vacuum} must be finite, > 0 and <= 100 angstrom`);
  }
  const shift = request.shift ?? 0;
  if (!Number.isFinite(shift)) {
    throw new Error(`makeSlab: shift ${shift} must be a finite number`);
  }
  if (!Array.isArray(structure?.pbc) || structure.pbc.some((periodic) => !periodic)) {
    throw new Error(
      `makeSlab: source structure '${structure?.structure_id}' must be periodic along all ` +
        `three axes; got ${JSON.stringify(structure?.pbc)}`,
    );
  }

  const bulk = latticeVectorsAngstrom(structure);
  const [av, bv, cv] = bulk;
  const la = norm(av);
  const lb = norm(bv);
  const lc = norm(cv);
  if (!(la > 0 && lb > 0 && lc > 0)) {
    throw new Error(
      `makeSlab: lattice of '${structure.structure_id}' is degenerate; lengths ` +
        `${[la, lb, lc].join(", ")}`,
    );
  }
  const nonOrthogonal: Array<[string, number]> = [
    ["a/b", Math.abs(dot(av, bv)) / (la * lb)] as [string, number],
    ["a/c", Math.abs(dot(av, cv)) / (la * lc)] as [string, number],
    ["b/c", Math.abs(dot(bv, cv)) / (lb * lc)] as [string, number],
  ].filter((entry) => entry[1] > SLAB_ORTHOGONALITY_TOLERANCE);
  if (nonOrthogonal.length > 0) {
    throw new Error(
      `makeSlab: hexagonal/non-orthogonal cells are not supported; pairs ` +
        `${nonOrthogonal.map(([name, cos]) => `${name} cos=${cos.toFixed(6)}`).join(", ")} ` +
        `exceed the ${SLAB_ORTHOGONALITY_TOLERANCE} orthogonality tolerance`,
    );
  }

  // Reciprocal (surface normal) vector for an orthogonal cell: h*A/|A|² + ...
  const reciprocal: Vec3 = [
    (h / (la * la)) * av[0] + (k / (lb * lb)) * bv[0] + (l / (lc * lc)) * cv[0],
    (h / (la * la)) * av[1] + (k / (lb * lb)) * bv[1] + (l / (lc * lc)) * cv[1],
    (h / (la * la)) * av[2] + (k / (lb * lb)) * bv[2] + (l / (lc * lc)) * cv[2],
  ];
  const reciprocalLength = norm(reciprocal);
  if (!(reciprocalLength > 1e-12)) {
    throw new Error(
      `makeSlab: reciprocal vector of Miller index ${slabMillerList(indices)} is zero`,
    );
  }
  const unitNormal = normalize(reciprocal);
  const spacing = 1 / reciprocalLength;

  interface SurfaceVector {
    triple: Vec3;
    cartesian: Vec3;
    length: number;
  }
  const inPlane: SurfaceVector[] = [];
  const seen = new Set<string>();
  for (let p = -2; p <= 2; p++) {
    for (let q = -2; q <= 2; q++) {
      for (let r = -2; r <= 2; r++) {
        if (h * p + k * q + l * r !== 0 || (p === 0 && q === 0 && r === 0)) continue;
        const first = p || q || r;
        const sign = first < 0 ? -1 : 1;
        const triple: Vec3 = [
          slabNoNegativeZero(sign * p),
          slabNoNegativeZero(sign * q),
          slabNoNegativeZero(sign * r),
        ];
        const key = triple.join(",");
        if (seen.has(key)) continue;
        seen.add(key);
        const cartesian = vecMat(triple, bulk);
        inPlane.push({ triple, cartesian, length: norm(cartesian) });
      }
    }
  }
  inPlane.sort((a, b) => a.length - b.length || (a.triple.join(",") < b.triple.join(",") ? -1 : 1));
  const first = inPlane[0];
  if (!first) {
    throw new Error(
      `makeSlab: cannot construct an in-plane surface cell for Miller index ${slabMillerList(indices)}`,
    );
  }
  const second = inPlane.find(
    (candidate) => Math.abs(dot(cross(first.cartesian, candidate.cartesian), unitNormal)) > 1e-8,
  );
  if (!second) {
    throw new Error(
      `makeSlab: cannot construct a two-dimensional surface cell for Miller index ${slabMillerList(indices)}`,
    );
  }
  const v1 = first.cartesian;
  let v2 = second.cartesian;
  let v2Triple = second.triple;
  if (dot(cross(v1, v2), unitNormal) < 0) {
    v2 = scale(v2, -1);
    v2Triple = [
      slabNoNegativeZero(-v2Triple[0]),
      slabNoNegativeZero(-v2Triple[1]),
      slabNoNegativeZero(-v2Triple[2]),
    ];
  }

  // One bulk translation that advances the normal coordinate by exactly d.
  let layerTriple: Vec3 | undefined;
  for (let p = -1; p <= 1 && !layerTriple; p++) {
    for (let q = -1; q <= 1 && !layerTriple; q++) {
      for (let r = -1; r <= 1 && !layerTriple; r++) {
        if (h * p + k * q + l * r === 1) layerTriple = [p, q, r];
      }
    }
  }
  if (!layerTriple) {
    throw new Error(
      `makeSlab: cannot find a bulk layer translation for Miller index ${slabMillerList(indices)}`,
    );
  }
  const layerShift = vecMat(layerTriple, bulk);
  // A unimodular basis means one in-plane representative covers every distinct
  // lattice point; otherwise search a small patch and remove the duplicates.
  const basisDet = det3([layerTriple, first.triple, v2Triple]);
  const inPlaneRange = Math.abs(Math.round(basisDet)) === 1 ? 0 : 2;
  if (inPlaneRange !== 0 && Math.abs(basisDet) < 1) {
    throw new Error(
      `makeSlab: surface basis for Miller index ${slabMillerList(indices)} is singular`,
    );
  }

  const thickness = spacing * layers;
  const normalLength = thickness + vacuum;
  const surfaceCell: Mat3 = [v1, v2, scale(unitNormal, normalLength)];
  if (!(Math.abs(det3(surfaceCell)) > 1e-8)) {
    throw new Error(
      `makeSlab: surface cell for Miller index ${slabMillerList(indices)} is degenerate`,
    );
  }
  const inverseCell = inverse3(surfaceCell);
  const shiftOffset = (shift - Math.floor(shift)) * spacing;

  const candidates: SlabCandidate[] = [];
  const minLayer = -5;
  const maxLayer = layers + 5;
  for (let siteIndex = 0; siteIndex < structure.sites.length; siteIndex++) {
    const site = structure.sites[siteIndex]!;
    const bulkFractional = site.fractional_position.map((value) =>
      slabNoNegativeZero(value - Math.floor(value)),
    ) as Vec3;
    const base = vecMat(bulkFractional, bulk);
    for (let n = minLayer; n <= maxLayer; n++) {
      const along: Vec3 = [
        base[0] + n * layerShift[0],
        base[1] + n * layerShift[1],
        base[2] + n * layerShift[2],
      ];
      const normal = dot(along, unitNormal) + shiftOffset;
      if (normal < -1e-9 || normal >= thickness - 1e-9) continue;
      for (let i = -inPlaneRange; i <= inPlaneRange; i++) {
        for (let j = -inPlaneRange; j <= inPlaneRange; j++) {
          const cartesian: Vec3 = [
            along[0] + i * v1[0] + j * v2[0],
            along[1] + i * v1[1] + j * v2[1],
            along[2] + i * v1[2] + j * v2[2],
          ];
          const fractionalRaw = vecMat(cartesian, inverseCell);
          const fractional: Vec3 = [
            slabNoNegativeZero(fractionalRaw[0] - Math.floor(fractionalRaw[0])),
            slabNoNegativeZero(fractionalRaw[1] - Math.floor(fractionalRaw[1])),
            Math.max(0, normal / normalLength),
          ];
          candidates.push({
            template: site,
            species: site.species,
            fractional,
            // Re-derive from the wrapped fractional coordinates: only the two
            // periodic axes may wrap. The normal axis stays in [0, thickness).
            cartesian: vecMat(fractional, surfaceCell),
            normal,
            order: siteIndex,
          });
        }
      }
    }
  }
  if (candidates.length > 200_000) {
    throw new Error(
      `makeSlab: Miller ${slabPlaneLabel(indices)} slab would contain more than ` +
        `${SLAB_MAX_ATOMS} atoms; the current O(N²) reference kernels support at most 20000`,
    );
  }

  const unique: SlabCandidate[] = [];
  const positions = new Set<string>();
  for (const candidate of candidates) {
    const key = candidate.cartesian.map((x) => Math.round(x * 1e6)).join(",");
    if (positions.has(key)) continue;
    positions.add(key);
    unique.push(candidate);
  }
  if (unique.length === 0) {
    throw new Error(
      `makeSlab: Miller ${slabMillerList(indices)} slab contains no atoms; reduce shift or increase layers`,
    );
  }
  if (unique.length > SLAB_MAX_ATOMS) {
    throw new Error(
      `makeSlab: Miller ${slabPlaneLabel(indices)} slab with ${layers} layers would contain ` +
        `${unique.length} atoms; the current O(N²) reference kernels support at most 20000`,
    );
  }
  unique.sort(
    (a, b) =>
      a.normal - b.normal ||
      a.fractional[0] - b.fractional[0] ||
      a.fractional[1] - b.fractional[1] ||
      (a.species < b.species ? -1 : a.species > b.species ? 1 : 0) ||
      a.order - b.order,
  );
  const sites: Site[] = unique.map((candidate, index) => ({
    ...candidate.template,
    label: `${candidate.species}${index + 1}`,
    fractional_position: candidate.fractional,
    cartesian_position: undefined,
  }));

  const notes =
    `Miller ${slabPlaneLabel(indices)} slab (h=${h}, k=${k}, l=${l}), layers=${layers}, ` +
    `vacuum=${vacuum} Å, d=${spacing.toFixed(6)} Å, ` +
    `surface cell ${norm(v1).toFixed(4)} x ${norm(v2).toFixed(4)} Å, ` +
    `normal length=${normalLength.toFixed(6)} Å; generated from ${structure.structure_id}`;
  const slab: Structure = {
    schema_version: SCHEMA_VERSION,
    structure_id: newStructureId(),
    display_name: `${structure.display_name ?? structure.structure_id} ${slabPlaneLabel(indices)} slab`,
    length_unit: "angstrom",
    lattice: { vectors: surfaceCell },
    pbc: [true, true, false],
    sites,
    source: { format: "generated", notes },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  return { ...slab, composition: compositionOf(slab.sites), validation: validateStructure(slab) };
}
