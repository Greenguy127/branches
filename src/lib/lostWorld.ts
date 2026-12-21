import { addLink, createProject, setSquareLabel, uid } from "./tree";
import type { MediaRecord, ProjectFile, Square } from "./types";

export const LOST_WORLD_MIN = 6;
export const LOST_WORLD_MAX = 30;

const NAMES = [
  "The Tar Pit",
  "Eye of the Void",
  "Bone Cathedral",
  "Fern Cathedral",
  "Ashen Caldera",
  "The Long Night",
  "Moon of Teeth",
  "Black Lagoon",
  "The Hollow Herd",
  "Rune of Salt",
  "Impossible Stair",
  "Tentacle Shallows",
  "The Sleeping Ridge",
  "Glass Fossil",
  "Cinder Orchard",
  "The Watching Dark",
  "Amber Grave",
  "Sky Without Stars",
  "The Bent Horizon",
  "Nest of the Old One",
  "Pale Monolith",
  "River of Smoke",
  "The Quiet Maw",
  "Lantern Spores",
  "Crown of Thorns",
  "The Sunken Gate",
  "Whispering Basalt",
  "Egg of the Deep",
  "Red Eclipse",
  "Hall of Ribs",
  "The Last Watering Hole",
  "Violet Fog",
  "Shrine of Horns",
  "The Broken Orbit",
  "Moss on the Idol",
  "Cavern of Eyes",
  "The Slow Comet",
  "Field of Femurs",
  "Night Bloom",
  "The Iron Nest",
];

export function lostWorldName(existing: string[]): string {
  if (!existing.includes("Lost World")) return "Lost World";
  let n = 2;
  while (existing.includes(`Lost World ${n}`)) n += 1;
  return `Lost World ${n}`;
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildLostWorld(options: { seed?: number; name?: string; now?: number } = {}): {
  project: ProjectFile;
  seeds: Record<string, number>;
} {
  const seed = options.seed ?? (Math.floor(Math.random() * 0xffffffff) || 1);
  const rng = mulberry32(seed);
  const now = options.now ?? Date.now();
  const count = LOST_WORLD_MIN + Math.floor(rng() * (LOST_WORLD_MAX - LOST_WORLD_MIN + 1));
  let project = createProject(options.name ?? "Lost World", now);
  project.lostWorld = true;
  const ids = [project.rootId];
  const seeds: Record<string, number> = { [project.rootId]: Math.floor(rng() * 0xffffffff) };

  while (ids.length < count) {
    const open = ids.filter((id) => project.squares[id].childIds.length < 3);
    const parentId = open[Math.floor(rng() * open.length)];
    const parent = project.squares[parentId];
    const id = uid();
    const child: Square = {
      id,
      number: project.nextNumber++,
      parentId,
      branchIndex: parent.childIds.length + 1,
      media: null,
      label: "",
      branchesChosen: true,
      childIds: [],
      linkIds: [],
    };
    project.squares[id] = child;
    parent.childIds.push(id);
    ids.push(id);
    seeds[id] = Math.floor(rng() * 0xffffffff) || 1;
  }

  const names = shuffle(NAMES, rng);
  ids.forEach((id, index) => {
    project = setSquareLabel(project, id, names[index % names.length], now);
    project.squares[id].branchesChosen = true;
  });

  const extra = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < extra; i += 1) {
    const fromId = ids[Math.floor(rng() * ids.length)];
    const toId = ids[Math.floor(rng() * ids.length)];
    const linked = addLink(project, fromId, toId, now);
    if (!linked.error) project = linked.project;
  }

  project.lostWorld = true;
  project.updatedAt = now;
  return { project, seeds };
}

const PREHISTORIC_CREATURES = [
  "dinosaur",
  "tyrannosaurus",
  "raptor",
  "crocodile",
  "komodo dragon",
  "giant salamander",
  "frilled lizard",
  "monitor lizard",
  "horseshoe crab",
  "giant centipede",
  "giant insect",
  "dragonfly macro",
  "scorpion",
  "coelacanth",
  "shark jaws",
  "cassowary",
  "primeval reptiles",
  "dinosaur model",
  "dinosaur sculpture",
];

const COSMIC_CREATURES = [
  "anglerfish",
  "deep sea creature",
  "giant squid",
  "octopus",
  "jellyfish",
  "isopod",
  "hagfish",
  "cuttlefish",
  "nautilus",
  "lamprey mouth",
  "tardigrade",
  "eyes macro",
  "spider eyes",
  "moth",
  "cave creatures",
  "bioluminescent creatures",
];

const SCENERY_QUERIES = ["nebula", "eclipse", "tar pit", "volcano"];

const ANIMAL_TERMS = [
  "dinosaur",
  "tyrannosaurus",
  "raptor",
  "crocodile",
  "komodo",
  "salamander",
  "lizard",
  "horseshoe",
  "centipede",
  "insect",
  "dragonfly",
  "scorpion",
  "coelacanth",
  "shark",
  "cassowary",
  "reptile",
  "anglerfish",
  "squid",
  "octopus",
  "jellyfish",
  "isopod",
  "hagfish",
  "cuttlefish",
  "nautilus",
  "lamprey",
  "tardigrade",
  "spider",
  "moth",
  "creature",
  "animal",
  "fish",
  "crab",
  "eye",
  "eyes",
  "jaw",
  "jaws",
];

const SEARCH_CACHE_MS = 24 * 60 * 60 * 1000;
const SEARCH_PAGE_SIZE = 20;
const RECENT_POOL_KEY = "v2:__recent_pool__";
const SEARCH_CACHE_DB = "branches-openverse-v2";

interface WorldQuery {
  query: string;
  scenery: boolean;
  photograph: boolean;
}

interface OpenverseHit {
  id: string;
  title: string;
  creator: string;
  license: string;
  license_version?: string;
  foreign_landing_url?: string;
  url?: string;
  width?: number;
  height?: number;
  tags?: Array<string | { name?: string }>;
  scenery?: boolean;
}

export async function paintLostWorld(
  project: ProjectFile,
  seeds: Record<string, number>,
  fetchImpl: typeof fetch = fetch,
): Promise<MediaRecord[]> {
  const records: MediaRecord[] = [];
  const used = new Set<string>();
  const rng = mulberry32(seeds[project.rootId] ?? 1);
  const pool = await loadImagePool(rng, fetchImpl);
  const squares = Object.values(project.squares);
  const sceneryCap = Math.floor(squares.length / 4);
  let sceneryUsed = 0;
  for (const square of squares) {
    const found = takeFromPool(pool, used, rng, sceneryUsed < sceneryCap);
    if (found?.scenery) sceneryUsed += 1;
    const downloaded = found ? await downloadOpenverseImage(found.id, fetchImpl) : null;
    const blob = downloaded ?? (await renderLostImage(seeds[square.id] ?? square.number * 997));
    const mime = downloaded?.type || "image/jpeg";
    const id = uid();
    square.media = { id, mime, name: `${square.label || "lost"}.jpg` };
    if (found && downloaded) {
      square.credit = {
        title: found.title || "Untitled",
        creator: found.creator || "Unknown",
        license: [found.license, found.license_version].filter(Boolean).join(" ").toUpperCase(),
        sourceUrl: found.foreign_landing_url || found.url || `https://api.openverse.org/v1/images/${found.id}/`,
      };
    } else {
      delete square.credit;
    }
    records.push({
      id,
      projectId: project.id,
      blob,
      mime,
      name: square.media.name,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return records;
}

async function loadImagePool(rng: () => number, fetchImpl: typeof fetch): Promise<OpenverseHit[]> {
  const queries = pickWorldQueries(rng);
  const pool: OpenverseHit[] = [];
  const seen = new Set<string>();
  const addHits = (hits: OpenverseHit[]) => {
    for (const hit of hits) {
      if (seen.has(hit.id)) continue;
      seen.add(hit.id);
      pool.push(hit);
    }
  };
  let learned = false;
  for (const query of queries) {
    const found = await cachedSearch(query, fetchImpl);
    addHits(found.hits.map((hit) => ({ ...hit, scenery: query.scenery })));
    if (found.fresh) learned = true;
  }
  const recent = await readSearchCache(RECENT_POOL_KEY);
  if (recent && Date.now() - recent.savedAt < SEARCH_CACHE_MS) addHits(recent.results);
  if (learned && pool.length) await writeSearchCache(RECENT_POOL_KEY, pool);
  return pool;
}

function pickWorldQueries(rng: () => number): WorldQuery[] {
  const prehistoricFirst = rng() < 0.5;
  const first = prehistoricFirst ? PREHISTORIC_CREATURES : COSMIC_CREATURES;
  const second = prehistoricFirst ? COSMIC_CREATURES : PREHISTORIC_CREATURES;
  const chosen: string[] = [];
  for (let attempt = 0; attempt < 12 && chosen.length < 2; attempt += 1) {
    const query = pickQuery(first, rng);
    if (!chosen.includes(query)) chosen.push(query);
  }
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const query = pickQuery(second, rng);
    if (!chosen.includes(query)) {
      chosen.push(query);
      break;
    }
  }
  const queries = chosen.map((query) => creatureQuery(query));
  if (queries.length && rng() < 0.25) {
    queries[queries.length - 1] = { query: pickQuery(SCENERY_QUERIES, rng), scenery: true, photograph: false };
  }
  return queries;
}

function creatureQuery(query: string): WorldQuery {
  const model = query === "dinosaur model" || query === "dinosaur sculpture";
  return { query, scenery: false, photograph: !model };
}

function pickQuery(queries: string[], rng: () => number): string {
  return queries[Math.floor(rng() * queries.length)];
}

function takeFromPool(
  pool: OpenverseHit[],
  used: Set<string>,
  rng: () => number,
  allowScenery: boolean,
): OpenverseHit | null {
  const open = pool.filter((hit) => !used.has(hit.id));
  const creatures = open.filter((hit) => !hit.scenery && matchesAnimal(hit));
  const otherCreatures = open.filter((hit) => !hit.scenery);
  const scenery = allowScenery ? open.filter((hit) => hit.scenery) : [];
  const group = creatures.length ? creatures : otherCreatures.length ? otherCreatures : scenery;
  const large = group.filter((hit) => (hit.width ?? 0) >= 800 || (hit.height ?? 0) >= 800);
  const choices = large.length ? large : group;
  if (!choices.length) return null;
  const hit = choices[Math.floor(rng() * choices.length)];
  used.add(hit.id);
  return hit;
}

function matchesAnimal(hit: OpenverseHit): boolean {
  const tags = (hit.tags ?? []).map((tag) => (typeof tag === "string" ? tag : tag.name ?? ""));
  const text = `${hit.title ?? ""} ${tags.join(" ")}`.toLowerCase();
  return ANIMAL_TERMS.some((term) => text.includes(term));
}

function cacheKey(query: WorldQuery): string {
  return `v2:${query.query}:${query.photograph ? "photo" : "any"}`;
}

async function cachedSearch(
  query: WorldQuery,
  fetchImpl: typeof fetch,
): Promise<{ hits: OpenverseHit[]; fresh: boolean }> {
  const key = cacheKey(query);
  const cached = await readSearchCache(key);
  if (cached && Date.now() - cached.savedAt < SEARCH_CACHE_MS) return { hits: cached.results, fresh: false };
  const fresh = await searchOpenverse(query, fetchImpl);
  if (fresh.length) {
    await writeSearchCache(key, fresh);
    return { hits: fresh, fresh: true };
  }
  return { hits: cached?.results ?? [], fresh: false };
}

async function searchOpenverse(query: WorldQuery, fetchImpl: typeof fetch): Promise<OpenverseHit[]> {
  try {
    const params = new URLSearchParams({
      q: query.query,
      page_size: String(SEARCH_PAGE_SIZE),
      mature: "false",
    });
    if (query.photograph) params.set("category", "photograph");
    const url = `https://api.openverse.org/v1/images/?${params.toString()}`;
    const response = await fetchImpl(url);
    if (!response.ok) return [];
    const data = (await response.json()) as { results?: OpenverseHit[] };
    return Array.isArray(data.results) ? data.results.filter((hit) => typeof hit.id === "string") : [];
  } catch {
    return [];
  }
}

interface SearchCacheRow {
  query: string;
  savedAt: number;
  results: OpenverseHit[];
}

async function readSearchCache(query: string): Promise<SearchCacheRow | null> {
  try {
    const db = await openSearchCache();
    const row = await db.get("searches", query);
    db.close();
    return row ?? null;
  } catch {
    return null;
  }
}

async function writeSearchCache(query: string, results: OpenverseHit[]): Promise<void> {
  try {
    const db = await openSearchCache();
    await db.put("searches", { query, savedAt: Date.now(), results });
    db.close();
  } catch {
    /* A missing cache should not stop the world from being created. */
  }
}

async function openSearchCache() {
  const { openDB } = await import("idb");
  return openDB(SEARCH_CACHE_DB, 1, {
    upgrade(database) {
      database.createObjectStore("searches", { keyPath: "query" });
    },
  });
}

async function downloadOpenverseImage(id: string, fetchImpl: typeof fetch): Promise<Blob | null> {
  const direct = `https://api.openverse.org/v1/images/${id}/thumb/?full_size=true`;
  const fromApi = await readImage(direct, fetchImpl);
  if (fromApi) return fromApi;
  return readImage(`/api/openverse-image/${id}`, fetchImpl);
}

async function readImage(url: string, fetchImpl: typeof fetch): Promise<Blob | null> {
  try {
    const response = await fetchImpl(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith("image/") || blob.size < 32 || blob.size > 8 * 1024 * 1024) return null;
    return blob;
  } catch {
    return null;
  }
}

export function renderLostImage(seed: number, size = 1080): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Could not draw this world."));
  paintLostScene(ctx, seed, size);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not save the picture."))), "image/jpeg", 0.88);
  });
}

export function paintLostScene(ctx: CanvasRenderingContext2D, seed: number, size: number): void {
  const rng = mulberry32(seed || 1);
  const scene = Math.floor(rng() * 12);
  const hue = Math.floor(rng() * 360);
  sky(ctx, size, hue, rng);
  if (scene === 0) dinosaur(ctx, size, rng);
  else if (scene === 1) ferns(ctx, size, rng);
  else if (scene === 2) tarPit(ctx, size, rng);
  else if (scene === 3) bones(ctx, size, rng);
  else if (scene === 4) volcano(ctx, size, rng);
  else if (scene === 5) giantEye(ctx, size, rng);
  else if (scene === 6) tentacles(ctx, size, rng);
  else if (scene === 7) geometry(ctx, size, rng);
  else if (scene === 8) moons(ctx, size, rng);
  else if (scene === 9) starVoid(ctx, size, rng);
  else if (scene === 10) monolith(ctx, size, rng);
  else runes(ctx, size, rng);
  fog(ctx, size, rng);
  grain(ctx, size, rng);
  vignette(ctx, size);
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const next = items.slice();
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

function sky(ctx: CanvasRenderingContext2D, size: number, hue: number, rng: () => number) {
  const gradient = ctx.createLinearGradient(0, 0, 0, size);
  gradient.addColorStop(0, `hsl(${hue} 28% ${8 + rng() * 8}%)`);
  gradient.addColorStop(0.55, `hsl(${(hue + 30) % 360} 35% ${12 + rng() * 10}%)`);
  gradient.addColorStop(1, `hsl(${(hue + 80) % 360} 22% 4%)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
}

function dinosaur(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  ctx.fillStyle = "rgba(0,0,0,0.88)";
  ctx.beginPath();
  const base = size * (0.7 + rng() * 0.04);
  ctx.moveTo(size * 0.08, base);
  ctx.quadraticCurveTo(size * 0.22, size * 0.62, size * 0.34, size * 0.58);
  ctx.quadraticCurveTo(size * 0.42, size * 0.4, size * 0.5, size * 0.34);
  ctx.lineTo(size * 0.62, size * 0.3);
  ctx.lineTo(size * 0.7, size * 0.36);
  ctx.lineTo(size * 0.6, size * 0.4);
  ctx.quadraticCurveTo(size * 0.66, size * 0.52, size * 0.74, size * 0.56);
  ctx.lineTo(size * 0.78, base);
  ctx.lineTo(size * 0.7, base);
  ctx.lineTo(size * 0.66, size * 0.84);
  ctx.lineTo(size * 0.6, base);
  ctx.lineTo(size * 0.42, base);
  ctx.lineTo(size * 0.36, size * 0.86);
  ctx.lineTo(size * 0.3, base);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(190, 36, 28, 0.9)";
  ctx.beginPath();
  ctx.arc(size * 0.64, size * 0.34, size * 0.012, 0, Math.PI * 2);
  ctx.fill();
}

function ferns(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  for (let i = 0; i < 9; i += 1) {
    const x = rng() * size;
    ctx.strokeStyle = `rgba(${20 + rng() * 30}, ${40 + rng() * 50}, ${18}, 0.85)`;
    ctx.lineWidth = 3 + rng() * 4;
    ctx.beginPath();
    ctx.moveTo(x, size);
    ctx.quadraticCurveTo(x + (rng() - 0.5) * 180, size * 0.55, x + (rng() - 0.5) * 80, size * (0.28 + rng() * 0.2));
    ctx.stroke();
  }
}

function tarPit(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  ctx.fillStyle = "#050403";
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.72, size * 0.38, size * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 8; i += 1) {
    ctx.strokeStyle = "rgba(80, 60, 30, 0.45)";
    ctx.beginPath();
    ctx.arc(size * (0.3 + rng() * 0.4), size * (0.66 + rng() * 0.1), 8 + rng() * 18, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(0,0,0,0.8)";
  ctx.fillRect(size * 0.46, size * 0.48, size * 0.03, size * 0.22);
}

function bones(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  ctx.strokeStyle = "rgba(210, 200, 180, 0.8)";
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  for (let i = 0; i < 6; i += 1) {
    const x = size * (0.15 + rng() * 0.7);
    const y = size * (0.45 + rng() * 0.35);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 40 + rng() * 80, y + (rng() - 0.5) * 50);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(220, 210, 190, 0.85)";
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.42, size * 0.12, size * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#050505";
  ctx.beginPath();
  ctx.arc(size * 0.46, size * 0.41, size * 0.025, 0, Math.PI * 2);
  ctx.arc(size * 0.54, size * 0.41, size * 0.025, 0, Math.PI * 2);
  ctx.fill();
}

function volcano(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  ctx.fillStyle = "#120806";
  ctx.beginPath();
  ctx.moveTo(size * 0.15, size * 0.78);
  ctx.lineTo(size * 0.48, size * 0.32);
  ctx.lineTo(size * 0.58, size * 0.32);
  ctx.lineTo(size * 0.9, size * 0.78);
  ctx.closePath();
  ctx.fill();
  const glow = ctx.createRadialGradient(size * 0.53, size * 0.34, 4, size * 0.53, size * 0.4, size * 0.28);
  glow.addColorStop(0, "rgba(255, 120, 40, 0.9)");
  glow.addColorStop(1, "rgba(255, 40, 0, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 12; i += 1) {
    ctx.fillStyle = `rgba(255, ${80 + rng() * 80}, 30, ${0.3 + rng() * 0.4})`;
    ctx.fillRect(size * 0.5 + (rng() - 0.5) * 40, size * 0.2 + rng() * 80, 3, 8 + rng() * 16);
  }
}

function giantEye(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  const cx = size * (0.4 + rng() * 0.2);
  const cy = size * (0.32 + rng() * 0.1);
  ctx.fillStyle = "rgba(230, 220, 190, 0.92)";
  ctx.beginPath();
  ctx.ellipse(cx, cy, size * 0.28, size * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  const iris = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.1);
  iris.addColorStop(0, "#f2d27a");
  iris.addColorStop(0.45, "#6a1020");
  iris.addColorStop(1, "#12060a");
  ctx.fillStyle = iris;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.09, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.ellipse(cx, cy, size * 0.02, size * 0.06, 0, 0, Math.PI * 2);
  ctx.fill();
}

function tentacles(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  for (let i = 0; i < 7; i += 1) {
    ctx.strokeStyle = `rgba(${40 + rng() * 40}, ${10}, ${30 + rng() * 40}, 0.9)`;
    ctx.lineWidth = 16 + rng() * 18;
    ctx.lineCap = "round";
    ctx.beginPath();
    const x = size * (0.1 + rng() * 0.8);
    ctx.moveTo(x, size);
    ctx.bezierCurveTo(x + 80, size * 0.7, x - 90, size * 0.45, x + (rng() - 0.5) * 120, size * 0.22);
    ctx.stroke();
  }
}

function geometry(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  ctx.strokeStyle = "rgba(180, 210, 200, 0.55)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i += 1) {
    const x = size * (0.2 + rng() * 0.6);
    const y = size * (0.2 + rng() * 0.5);
    const s = size * (0.08 + rng() * 0.12);
    ctx.strokeRect(x, y, s, s * (0.6 + rng()));
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + s * 1.4, y + s * 0.3);
    ctx.lineTo(x + s, y + s);
    ctx.stroke();
  }
}

function moons(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  for (let i = 0; i < 3; i += 1) {
    const x = size * (0.2 + rng() * 0.6);
    const y = size * (0.18 + rng() * 0.25);
    const r = size * (0.06 + rng() * 0.1);
    const moon = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r);
    moon.addColorStop(0, `hsl(${rng() * 40 + 20} 40% 70%)`);
    moon.addColorStop(1, `hsl(${rng() * 80 + 200} 30% 18%)`);
    ctx.fillStyle = moon;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#07060a";
  ctx.fillRect(0, size * 0.7, size, size * 0.3);
}

function starVoid(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  for (let i = 0; i < 140; i += 1) {
    ctx.fillStyle = `rgba(255,255,255,${0.2 + rng() * 0.8})`;
    ctx.fillRect(rng() * size, rng() * size * 0.75, rng() * 2.2, rng() * 2.2);
  }
  const hole = ctx.createRadialGradient(size * 0.5, size * 0.42, 8, size * 0.5, size * 0.42, size * 0.22);
  hole.addColorStop(0, "#000");
  hole.addColorStop(0.7, "rgba(40, 10, 50, 0.2)");
  hole.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = hole;
  ctx.fillRect(0, 0, size, size);
}

function monolith(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  ctx.fillStyle = "#09090c";
  const w = size * (0.16 + rng() * 0.08);
  ctx.fillRect(size * 0.5 - w / 2, size * 0.22, w, size * 0.58);
  ctx.strokeStyle = "rgba(120, 255, 190, 0.35)";
  ctx.strokeRect(size * 0.5 - w / 2, size * 0.22, w, size * 0.58);
  ctx.fillStyle = "#050508";
  ctx.fillRect(0, size * 0.78, size, size * 0.22);
}

function runes(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  ctx.strokeStyle = "rgba(90, 255, 180, 0.75)";
  ctx.lineWidth = 3;
  for (let i = 0; i < 7; i += 1) {
    const x = size * (0.18 + rng() * 0.64);
    const y = size * (0.25 + rng() * 0.45);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 16, y + 28);
    ctx.lineTo(x - 10, y + 40);
    ctx.moveTo(x + 4, y + 12);
    ctx.lineTo(x + 22, y + 8);
    ctx.stroke();
  }
}

function fog(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  for (let i = 0; i < 5; i += 1) {
    const y = size * (0.35 + rng() * 0.45);
    const fogBand = ctx.createLinearGradient(0, y - 40, 0, y + 50);
    fogBand.addColorStop(0, "rgba(180, 190, 200, 0)");
    fogBand.addColorStop(0.5, `rgba(160, 170, 180, ${0.05 + rng() * 0.08})`);
    fogBand.addColorStop(1, "rgba(180, 190, 200, 0)");
    ctx.fillStyle = fogBand;
    ctx.fillRect(0, y - 40, size, 90);
  }
}

function grain(ctx: CanvasRenderingContext2D, size: number, rng: () => number) {
  for (let i = 0; i < 1800; i += 1) {
    const shade = Math.floor(rng() * 255);
    ctx.fillStyle = `rgba(${shade}, ${shade}, ${shade}, 0.05)`;
    ctx.fillRect(rng() * size, rng() * size, 2, 2);
  }
}

function vignette(ctx: CanvasRenderingContext2D, size: number) {
  const edge = ctx.createRadialGradient(size / 2, size / 2, size * 0.25, size / 2, size / 2, size * 0.72);
  edge.addColorStop(0, "rgba(0,0,0,0)");
  edge.addColorStop(1, "rgba(0,0,0,0.72)");
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, size, size);
}
