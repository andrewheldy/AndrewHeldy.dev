import { createWorld, getEra, ERAS, BIOMES } from "./world.js";
// Vendored locally (see src/vendor/_entry.js, `npm run build:vendor`) instead
// of pulled from a CDN at runtime — one less third party the game depends on.
import { createClient } from "./vendor/supabase-js.js";

// Public anon key for the shared Supabase project. Safe to ship client-side:
// every table it can touch (pelagos_worlds, pelagos_discoveries) is RLS-locked
// to append-only reads/inserts, no updates or deletes.
const SUPABASE_URL = "https://ufffzumtrwrxnvaqmrvl.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVmZmZ6dW10cndyeG52YXFtcnZsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYwNjkyODUsImV4cCI6MjEwMTY0NTI4NX0.XoV0tj6IZtkJluvvoPP7ceUGn6i4F4HqlGd_3Uqs7X0";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const TILE_COLORS = {
  [BIOMES.DEEP]: "#0a2f4f",
  [BIOMES.SHALLOW]: "#1c6fa8",
  [BIOMES.SAND]: "#e8d8a6",
  [BIOMES.LAND]: "#4f8f5b",
  [BIOMES.HIGHLAND]: "#7a6a52",
};

const FOG_COLOR = "#05070a";
const TILE_PX = 9;
const PLAYER_COLORS = ["#ffcf5c", "#ff6b6b", "#6bd6ff", "#b06bff", "#6bffb0", "#ff9d6b"];

// ---- DOM ----
const startScreen = document.getElementById("start-screen");
const gameScreen = document.getElementById("game-screen");
const serverInput = document.getElementById("server-input");
const serverStatusEl = document.getElementById("server-status");
const eraPicker = document.getElementById("era-picker");
const eraCardsEl = document.getElementById("era-cards");
const joinBtn = document.getElementById("join-btn");
const joinErrorEl = document.getElementById("join-error");

const serverNameLabelEl = document.getElementById("server-name-label");
const worldNameEl = document.getElementById("world-name");
const worldSeedEl = document.getElementById("world-seed");
const islandsStatusEl = document.getElementById("islands-status");
const playersStatusEl = document.getElementById("players-status");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const worldLogEl = document.getElementById("world-log");

// ---- Player identity (persisted per browser) ----
const playerId = getOrCreatePlayerId();
const playerColor = colorForId(playerId);
const playerName = "Sailor-" + playerId.slice(-4).toUpperCase();

function getOrCreatePlayerId() {
  let id = localStorage.getItem("pelagos-player-id");
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `p-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem("pelagos-player-id", id);
  }
  return id;
}

function colorForId(id) {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PLAYER_COLORS[hash % PLAYER_COLORS.length];
}

// ---- Era picker ----
let selectedEraKey = ERAS[1].key; // "sail" — sensible default

function renderEraCards() {
  eraCardsEl.innerHTML = "";
  for (const era of ERAS) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "era-card" + (era.key === selectedEraKey ? " selected" : "");
    card.innerHTML = `<h3>${era.label}</h3><p>${era.blurb}</p>`;
    card.addEventListener("click", () => {
      selectedEraKey = era.key;
      renderEraCards();
    });
    eraCardsEl.appendChild(card);
  }
}
renderEraCards();

// ---- Server existence check (debounced) ----
let checkToken = 0;
let existingWorldRow = null;

async function checkServer() {
  const name = serverInput.value.trim();
  const myToken = ++checkToken;
  joinErrorEl.textContent = "";
  if (!name) {
    serverStatusEl.textContent = "";
    joinBtn.disabled = true;
    joinBtn.textContent = "Enter a server name";
    return;
  }
  joinBtn.disabled = true;
  joinBtn.textContent = "Checking server…";

  const { data, error } = await supabase.from("pelagos_worlds").select("*").eq("id", name).maybeSingle();
  if (myToken !== checkToken) return; // a newer keystroke superseded this check
  if (error) {
    serverStatusEl.textContent = "";
    joinErrorEl.textContent = "Couldn't reach the server list — check your connection.";
    joinBtn.disabled = true;
    joinBtn.textContent = "Join";
    return;
  }

  existingWorldRow = data;
  if (data) {
    const era = getEra(data.era);
    serverStatusEl.textContent = `"${name}" already exists — era: ${era.label}.`;
    eraPicker.classList.add("hidden");
    joinBtn.textContent = `Join ${name}`;
  } else {
    serverStatusEl.textContent = `"${name}" doesn't exist yet — pick an era to start it.`;
    eraPicker.classList.remove("hidden");
    joinBtn.textContent = `Create & join ${name}`;
  }
  joinBtn.disabled = false;
}

let debounceHandle = null;
serverInput.addEventListener("input", () => {
  clearTimeout(debounceHandle);
  debounceHandle = setTimeout(checkServer, 350);
});
checkServer();

// ---- Game state ----
let world = null;
let worldId = null;
let revealed = null; // personal fog of war (Uint8Array)
let discoveredIslands = null; // Set, shared across all players in this world
let boat = { x: 0, y: 0 };
let viewRadius = 4;
let sessionLog = [];
let channel = null;
const otherPlayers = new Map(); // playerId -> { x, y, color, name }

function findStartTile() {
  const cx = Math.floor(world.size / 2);
  const cy = Math.floor(world.size / 2);
  for (let r = 0; r < world.size; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= world.size || y >= world.size) continue;
        const tile = world.tiles[y * world.size + x];
        if (tile.biome === BIOMES.SHALLOW || tile.biome === BIOMES.DEEP) return { x, y };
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
      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
      revealed[ny * world.size + nx] = 1;
    }
  }
}

function newlyRevealedIslandIds(x, y, radius) {
  const found = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) continue;
      const tile = world.tiles[ny * world.size + nx];
      if (tile.islandId !== -1 && !discoveredIslands.has(tile.islandId)) found.push(tile.islandId);
    }
  }
  return found;
}

async function recordDiscovery(islandId) {
  discoveredIslands.add(islandId); // optimistic; the INSERT below is the source of truth
  updateStatus();
  const { error } = await supabase
    .from("pelagos_discoveries")
    .insert({ world_id: worldId, island_id: islandId, discovered_by: playerName });
  if (error && error.code !== "23505") {
    // 23505 = another player recorded the same island first; not an error for us.
    console.error("Failed to record discovery:", error.message);
  }
}

function updateStatus() {
  islandsStatusEl.textContent = `Islands discovered: ${discoveredIslands.size} / ${world.islandCount}`;
  if (world.islandCount > 0 && discoveredIslands.size === world.islandCount) {
    islandsStatusEl.textContent += " — world complete!";
    markLogComplete();
  }
  playersStatusEl.textContent = `Players online: ${otherPlayers.size + 1}`;
}

function addToLog() {
  sessionLog.unshift({ server: worldId, name: world.name, islandCount: world.islandCount, complete: false });
  renderLog();
}

function markLogComplete() {
  const entry = sessionLog.find((e) => e.server === worldId);
  if (entry) entry.complete = true;
  renderLog();
}

function renderLog() {
  worldLogEl.innerHTML = "";
  for (const entry of sessionLog) {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${entry.server} — ${entry.name}`;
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

  for (let y = 0; y < world.size; y++) {
    for (let x = 0; x < world.size; x++) {
      const idx = y * world.size + x;
      if (!revealed[idx]) continue;
      const tile = world.tiles[idx];
      ctx.fillStyle = TILE_COLORS[tile.biome];
      ctx.fillRect(x * TILE_PX, y * TILE_PX, TILE_PX, TILE_PX);
    }
  }

  for (const other of otherPlayers.values()) {
    drawBoat(other.x, other.y, other.color, false);
  }
  drawBoat(boat.x, boat.y, playerColor, true);
}

function drawBoat(x, y, color, isSelf) {
  const cx = x * TILE_PX + TILE_PX / 2;
  const cy = y * TILE_PX + TILE_PX / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, TILE_PX / 2.4, 0, Math.PI * 2);
  ctx.fill();
  if (isSelf) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

async function broadcastPosition() {
  if (!channel) return;
  await channel.track({ x: boat.x, y: boat.y, color: playerColor, name: playerName });
}

async function moveBoat(dx, dy) {
  const nx = boat.x + dx;
  const ny = boat.y + dy;
  if (nx < 0 || ny < 0 || nx >= world.size || ny >= world.size) return;
  boat = { x: nx, y: ny };
  const newIslands = newlyRevealedIslandIds(boat.x, boat.y, viewRadius);
  reveal(boat.x, boat.y, viewRadius);
  updateStatus();
  draw();
  broadcastPosition();
  for (const islandId of newIslands) recordDiscovery(islandId);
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
  if (gameScreen.classList.contains("hidden")) return;
  const delta = KEY_DELTAS[e.key];
  if (!delta) return;
  e.preventDefault();
  moveBoat(delta[0], delta[1]);
});

// ---- Joining / creating a server ----
async function joinServer() {
  const name = serverInput.value.trim();
  if (!name) return;

  joinBtn.disabled = true;
  joinErrorEl.textContent = "";

  let row = existingWorldRow;
  if (!row) {
    const era = getEra(selectedEraKey);
    const seed = Math.floor(Math.random() * 0xffffffff);
    const generated = createWorld(seed, { size: era.size, landBias: era.landBias });
    const insertResult = await supabase
      .from("pelagos_worlds")
      .insert({
        id: name,
        era: era.key,
        seed,
        size: era.size,
        island_count: generated.islandCount,
      })
      .select()
      .single();

    if (insertResult.error && insertResult.error.code === "23505") {
      // Another player created this server a moment before us — join theirs instead.
      const refetch = await supabase.from("pelagos_worlds").select("*").eq("id", name).maybeSingle();
      row = refetch.data;
    } else if (insertResult.error) {
      joinErrorEl.textContent = `Couldn't create "${name}": ${insertResult.error.message}`;
      joinBtn.disabled = false;
      return;
    } else {
      row = insertResult.data;
    }
  }

  if (!row) {
    joinErrorEl.textContent = "Something went wrong joining that server. Try again.";
    joinBtn.disabled = false;
    return;
  }

  const era = getEra(row.era);
  worldId = row.id;
  viewRadius = era.viewRadius;
  world = createWorld(Number(row.seed), { size: row.size, landBias: era.landBias });
  revealed = new Uint8Array(world.size * world.size);
  discoveredIslands = new Set();
  otherPlayers.clear();

  canvas.width = world.size * TILE_PX;
  canvas.height = world.size * TILE_PX;

  boat = findStartTile();
  reveal(boat.x, boat.y, viewRadius);
  for (const islandId of newlyRevealedIslandIds(boat.x, boat.y, viewRadius)) {
    discoveredIslands.add(islandId);
    recordDiscovery(islandId);
  }

  const { data: existingDiscoveries } = await supabase
    .from("pelagos_discoveries")
    .select("island_id")
    .eq("world_id", worldId);
  for (const d of existingDiscoveries ?? []) discoveredIslands.add(d.island_id);

  serverNameLabelEl.textContent = worldId;
  worldNameEl.textContent = `— ${world.name} (${era.label})`;
  worldSeedEl.textContent = `seed: ${world.seed}`;
  startScreen.classList.add("hidden");
  gameScreen.classList.remove("hidden");
  updateStatus();
  addToLog();
  draw();

  subscribeToWorld(worldId);
}

function subscribeToWorld(id) {
  if (channel) supabase.removeChannel(channel);

  channel = supabase.channel(`pelagos:${id}`, { config: { presence: { key: playerId } } });

  channel.on("presence", { event: "sync" }, () => {
    const state = channel.presenceState();
    otherPlayers.clear();
    for (const [key, metas] of Object.entries(state)) {
      if (key === playerId || metas.length === 0) continue;
      const meta = metas[metas.length - 1];
      otherPlayers.set(key, { x: meta.x, y: meta.y, color: meta.color, name: meta.name });
    }
    updateStatus();
    draw();
  });

  channel.on(
    "postgres_changes",
    { event: "INSERT", schema: "public", table: "pelagos_discoveries", filter: `world_id=eq.${id}` },
    (payload) => {
      if (!discoveredIslands.has(payload.new.island_id)) {
        discoveredIslands.add(payload.new.island_id);
        updateStatus();
      }
    }
  );

  channel.subscribe(async (status) => {
    if (status === "SUBSCRIBED") await broadcastPosition();
  });
}

joinBtn.addEventListener("click", joinServer);
serverInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !joinBtn.disabled) joinServer();
});
