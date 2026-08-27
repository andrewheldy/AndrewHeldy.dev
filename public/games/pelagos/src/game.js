import { createWorld, BIOMES } from "./world.js";

const TILE_COLORS = {
  [BIOMES.DEEP]: "#0a2f4f",
  [BIOMES.SHALLOW]: "#1c6fa8",
  [BIOMES.SAND]: "#e8d8a6",
  [BIOMES.LAND]: "#4f8f5b",
  [BIOMES.HIGHLAND]: "#7a6a52",
};

const FOG_COLOR = "#05070a";
const BOAT_COLOR = "#ffcf5c";
const VIEW_RADIUS = 4;
const WORLD_SIZE = 48;
const TILE_PX = 12; // 48 * 12 = 576, matches canvas width/height in index.html

const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const worldNameEl = document.getElementById("world-name");
const worldSeedEl = document.getElementById("world-seed");
const islandsStatusEl = document.getElementById("islands-status");
const seedInput = document.getElementById("seed-input");
const newWorldBtn = document.getElementById("new-world-btn");
const worldLogEl = document.getElementById("world-log");

let world = null;
let revealed = null; // Uint8Array, 1 = tile has been seen
let discoveredIslands = null; // Set of island ids the boat has stood on
let boat = { x: 0, y: 0 };
let sessionLog = [];

function findStartTile() {
  // Start on the first shallow-water tile scanning from the center outward.
  const cx = Math.floor(WORLD_SIZE / 2);
  const cy = Math.floor(WORLD_SIZE / 2);
  for (let r = 0; r < WORLD_SIZE; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= WORLD_SIZE || y >= WORLD_SIZE) continue;
        const tile = world.tiles[y * WORLD_SIZE + x];
        if (tile.biome === BIOMES.SHALLOW || tile.biome === BIOMES.DEEP) {
          return { x, y };
        }
      }
    }
  }
  return { x: cx, y: cy };
}

function reveal(x, y, radius) {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= WORLD_SIZE || ny >= WORLD_SIZE) continue;
      revealed[ny * WORLD_SIZE + nx] = 1;
      const tile = world.tiles[ny * WORLD_SIZE + nx];
      if (tile.islandId !== -1) discoveredIslands.add(tile.islandId);
    }
  }
}

function startWorld(seedValue) {
  world = createWorld(seedValue && seedValue.length ? seedValue : undefined, WORLD_SIZE);
  revealed = new Uint8Array(WORLD_SIZE * WORLD_SIZE);
  discoveredIslands = new Set();
  boat = findStartTile();
  reveal(boat.x, boat.y, VIEW_RADIUS);

  worldNameEl.textContent = world.name;
  worldSeedEl.textContent = `seed: ${world.seedLabel}`;
  seedInput.value = "";
  updateStatus();
  addToLog(world);
  draw();
}

function updateStatus() {
  islandsStatusEl.textContent = `Islands discovered: ${discoveredIslands.size} / ${world.islandCount}`;
  if (world.islandCount > 0 && discoveredIslands.size === world.islandCount) {
    islandsStatusEl.textContent += " — world complete!";
    markLogComplete(world);
  }
}

function addToLog(w) {
  sessionLog.unshift({ name: w.name, seed: w.seedLabel, islandCount: w.islandCount, complete: false });
  renderLog();
}

function markLogComplete(w) {
  const entry = sessionLog.find((e) => e.seed === w.seedLabel && e.name === w.name);
  if (entry) entry.complete = true;
  renderLog();
}

function renderLog() {
  worldLogEl.innerHTML = "";
  for (const entry of sessionLog) {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${entry.name} (${entry.seed})`;
    const status = document.createElement("span");
    status.textContent = entry.complete ? "complete" : `${entry.islandCount} islands`;
    if (entry.complete) status.className = "status-complete";
    li.append(label, status);
    worldLogEl.appendChild(li);
  }
}

function draw() {
  ctx.fillStyle = FOG_COLOR;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < WORLD_SIZE; y++) {
    for (let x = 0; x < WORLD_SIZE; x++) {
      const idx = y * WORLD_SIZE + x;
      if (!revealed[idx]) continue;
      const tile = world.tiles[idx];
      ctx.fillStyle = TILE_COLORS[tile.biome];
      ctx.fillRect(x * TILE_PX, y * TILE_PX, TILE_PX, TILE_PX);
    }
  }

  ctx.fillStyle = BOAT_COLOR;
  ctx.beginPath();
  ctx.arc(boat.x * TILE_PX + TILE_PX / 2, boat.y * TILE_PX + TILE_PX / 2, TILE_PX / 2.4, 0, Math.PI * 2);
  ctx.fill();
}

function moveBoat(dx, dy) {
  const nx = boat.x + dx;
  const ny = boat.y + dy;
  if (nx < 0 || ny < 0 || nx >= WORLD_SIZE || ny >= WORLD_SIZE) return;
  boat = { x: nx, y: ny };
  reveal(boat.x, boat.y, VIEW_RADIUS);
  updateStatus();
  draw();
}

const KEY_DELTAS = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  w: [0, -1],
  s: [0, 1],
  a: [-1, 0],
  d: [1, 0],
};

window.addEventListener("keydown", (e) => {
  const delta = KEY_DELTAS[e.key];
  if (!delta) return;
  e.preventDefault();
  moveBoat(delta[0], delta[1]);
});

newWorldBtn.addEventListener("click", () => startWorld(seedInput.value.trim()));
seedInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") startWorld(seedInput.value.trim());
});

startWorld("");
