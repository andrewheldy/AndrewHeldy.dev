// Pelagos world generation — deterministic, seed-based, no external dependencies.
// Shared by the browser game (src/game.js) and the testing script (scripts/generate-worlds.mjs).

export function mulberry32(seedInt) {
  let a = seedInt >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// FNV-1a style string hash so text seeds ("north-reach") map to a stable 32-bit int.
export function seedToInt(seed) {
  if (typeof seed === "number" && Number.isFinite(seed)) return seed >>> 0;
  const str = String(seed);
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  h ^= h >>> 16;
  return h >>> 0;
}

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

function buildLattice(rand, w, h) {
  const lattice = new Float64Array(w * h);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
  return lattice;
}

function sampleLattice(lattice, latW, latH, x, y) {
  const x0 = Math.floor(x) % latW;
  const y0 = Math.floor(y) % latH;
  const x1 = (x0 + 1) % latW;
  const y1 = (y0 + 1) % latH;
  const sx = smoothstep(x - Math.floor(x));
  const sy = smoothstep(y - Math.floor(y));
  const v00 = lattice[y0 * latW + x0];
  const v10 = lattice[y0 * latW + x1];
  const v01 = lattice[y1 * latW + x0];
  const v11 = lattice[y1 * latW + x1];
  const top = v00 + (v10 - v00) * sx;
  const bottom = v01 + (v11 - v01) * sx;
  return top + (bottom - top) * sy;
}

// Fractal value noise (fBm): several octaves of interpolated lattices summed together.
function fbmField(rand, size, octaves = 5) {
  const field = new Float64Array(size * size);
  let amp = 1;
  let maxAmp = 0;
  let freq = 4;
  for (let o = 0; o < octaves; o++) {
    const latW = freq + 1;
    const latH = freq + 1;
    const lattice = buildLattice(rand, latW, latH);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = (x / size) * freq;
        const ny = (y / size) * freq;
        field[y * size + x] += sampleLattice(lattice, latW, latH, nx, ny) * amp;
      }
    }
    maxAmp += amp;
    amp *= 0.5;
    freq *= 2;
  }
  for (let i = 0; i < field.length; i++) field[i] /= maxAmp;
  return field;
}

export const BIOMES = {
  DEEP: "deep",
  SHALLOW: "shallow",
  SAND: "sand",
  LAND: "land",
  HIGHLAND: "highland",
};

// landBias shifts every threshold down at once: positive bias means less
// height is needed to count as land, so higher biomes cover more of the map.
function classify(h, landBias = 0) {
  if (h < 0.35 - landBias) return BIOMES.DEEP;
  if (h < 0.48 - landBias) return BIOMES.SHALLOW;
  if (h < 0.53 - landBias) return BIOMES.SAND;
  if (h < 0.72 - landBias) return BIOMES.LAND;
  return BIOMES.HIGHLAND;
}

// Eras a server can be started in. They only change generation parameters
// (map size, how much land, how far a boat can see) — picked once when a
// world is created, then locked in for everyone who joins it.
export const ERAS = [
  {
    key: "discovery",
    label: "Age of Discovery",
    blurb: "Vast uncharted ocean. Islands are scarce and sightlines are narrow — real voyages of exploration.",
    size: 64,
    landBias: -0.05,
    viewRadius: 3,
  },
  {
    key: "sail",
    label: "Age of Sail",
    blurb: "The classic Pelagos balance: moderate seas, moderate land, a fair sightline.",
    size: 48,
    landBias: 0,
    viewRadius: 4,
  },
  {
    key: "steam",
    label: "Steam & Steel",
    blurb: "Denser archipelagos and busier waters — more land, tighter distances between ports.",
    size: 40,
    landBias: 0.05,
    viewRadius: 4,
  },
  {
    key: "modern",
    label: "Modern Era",
    blurb: "Modern instruments give you a much wider view of the sea as you sail.",
    size: 56,
    landBias: 0,
    viewRadius: 6,
  },
];

export function getEra(key) {
  return ERAS.find((e) => e.key === key) ?? ERAS[1];
}

function isLandBiome(biome) {
  return biome === BIOMES.SAND || biome === BIOMES.LAND || biome === BIOMES.HIGHLAND;
}

// Flood-fills land tiles into connected islands, labeling each tile with its island index (-1 = water).
function labelIslands(tiles, size) {
  const labels = new Int32Array(size * size).fill(-1);
  let count = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (labels[i] !== -1 || !isLandBiome(tiles[i].biome)) continue;
    const islandId = count++;
    const stack = [i];
    labels[i] = islandId;
    while (stack.length) {
      const idx = stack.pop();
      const x = idx % size;
      const y = Math.floor(idx / size);
      const neighbors = [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ];
      for (const [nx, ny] of neighbors) {
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const nidx = ny * size + nx;
        if (labels[nidx] === -1 && isLandBiome(tiles[nidx].biome)) {
          labels[nidx] = islandId;
          stack.push(nidx);
        }
      }
    }
  }
  return { labels, count };
}

const ADJECTIVES = [
  "Azure", "Cerulean", "Windward", "Silent", "Emerald", "Coral", "Drifting",
  "Storm-lit", "Amber", "Obsidian", "Whispering", "Sunken", "Northern",
  "Glass", "Salt", "Hollow", "Gilded", "Restless", "Pale", "Far",
];

const NOUNS = [
  "Atoll", "Abyss", "Archipelago", "Strait", "Current", "Reef", "Horizon",
  "Tide", "Expanse", "Shoals", "Passage", "Deep", "Cove", "Meridian",
  "Drift", "Waters", "Basin", "Crossing", "Trench", "Reach",
];

export function generateWorldName(rand) {
  const a = ADJECTIVES[Math.floor(rand() * ADJECTIVES.length)];
  const n = NOUNS[Math.floor(rand() * NOUNS.length)];
  return `${a} ${n}`;
}

/**
 * Generates a deterministic Pelagos world for a given seed.
 * Same seed + same options (size, landBias) always produce the same world.
 * The second argument accepts either a plain size (legacy) or an options object.
 */
export function createWorld(seedInput, sizeOrOptions = 48) {
  const options = typeof sizeOrOptions === "number" ? { size: sizeOrOptions } : sizeOrOptions;
  const { size = 48, landBias = 0 } = options;

  const seedInt = seedToInt(seedInput ?? Date.now());
  const rand = mulberry32(seedInt);
  const heightField = fbmField(rand, size, 5);

  const counts = { deep: 0, shallow: 0, sand: 0, land: 0, highland: 0 };
  const tiles = new Array(size * size);
  for (let i = 0; i < heightField.length; i++) {
    const h = heightField[i];
    const biome = classify(h, landBias);
    counts[biome]++;
    tiles[i] = { h, biome, islandId: -1 };
  }

  const { labels, count: islandCount } = labelIslands(tiles, size);
  for (let i = 0; i < tiles.length; i++) tiles[i].islandId = labels[i];

  // Derive the name from a sub-sequence of the same seed so it stays deterministic
  // without correlating visually to the terrain layout.
  const nameRand = mulberry32(seedInt ^ 0x9e3779b9);
  const name = generateWorldName(nameRand);

  const total = size * size;
  const pct = (n) => Math.round((n / total) * 1000) / 10;

  return {
    seed: seedInt,
    seedLabel: typeof seedInput === "string" && seedInput.length ? seedInput : String(seedInt),
    name,
    size,
    tiles,
    islandCount,
    stats: {
      deepPct: pct(counts.deep),
      shallowPct: pct(counts.shallow),
      sandPct: pct(counts.sand),
      landPct: pct(counts.land),
      highlandPct: pct(counts.highland),
    },
  };
}
