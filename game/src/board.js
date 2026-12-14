// Board model for Emberfall Wardens: terrain, maps, movement, line of sight.
//
// The board is a fixed rectangular grid of square tiles. This module owns every
// question about *where* things can happen; it knows nothing about drawing,
// phases, or combat math beyond terrain modifiers. Units and AI read from it.
//
// Coordinates: x grows right, y grows down, origin top-left. Distances are
// Manhattan (four-way movement), which keeps range rings readable at a glance
// and makes chokepoints honest.

export const TILE = {
  PLAIN: "plain",
  FOREST: "forest",
  HILL: "hill",
  RIVER: "river",
  BRIDGE: "bridge",
  SHRINE: "shrine",
};

export const TERRAIN = {
  [TILE.PLAIN]: { name: "Plain", cost: 1, defense: 0, height: 0, walkable: true },
  [TILE.FOREST]: { name: "Forest", cost: 2, defense: 2, height: 0, walkable: true },
  [TILE.HILL]: { name: "Hill", cost: 2, defense: 1, height: 1, walkable: true },
  [TILE.RIVER]: { name: "River", cost: Infinity, defense: 0, height: -1, walkable: false },
  [TILE.BRIDGE]: { name: "Bridge", cost: 1, defense: 0, height: 0, walkable: true },
  [TILE.SHRINE]: { name: "Shrine", cost: Infinity, defense: 1, height: 0, walkable: false },
};

const CHAR_TO_TILE = {
  ".": TILE.PLAIN,
  f: TILE.FOREST,
  h: TILE.HILL,
  r: TILE.RIVER,
  b: TILE.BRIDGE,
  s: TILE.SHRINE,
};

const SHRINE_HP = 24;

// --------------------------------------------------------------------------- maps

const MAP_DEFINITIONS = [
  {
    id: 0,
    name: "Shrine Valley",
    subtitle: "Open ground, forested flanks, and a hill that watches the shrine.",
    rows: [
      "..........",
      "..ff..ff..",
      ".f......f.",
      "....h.h...",
      "....h.h...",
      ".f......f.",
      "..ff..ff..",
      "..........",
    ],
    shrine: { x: 4, y: 6 },
    wardens: [
      { x: 3, y: 6 },
      { x: 5, y: 6 },
      { x: 3, y: 5 },
      { x: 5, y: 5 },
    ],
    raiders: [
      { x: 2, y: 0 },
      { x: 5, y: 0 },
      { x: 7, y: 0 },
      { x: 1, y: 1 },
      { x: 8, y: 1 },
      { x: 4, y: 1 },
      { x: 6, y: 1 },
    ],
    props: [
      { x: 0, y: 3, type: "rock", size: 0.9 },
      { x: 9, y: 4, type: "rock", size: 0.75 },
      { x: 1, y: 7, type: "grass" },
      { x: 8, y: 7, type: "grass" },
      { x: 0, y: 6, type: "ember" },
      { x: 9, y: 1, type: "ember" },
      { x: 2, y: 3, type: "grass" },
      { x: 7, y: 3, type: "grass" },
    ],
  },
  {
    id: 1,
    name: "Ashen Ford",
    subtitle: "A river cuts the valley; one bridge decides the battle.",
    rows: [
      "..........",
      ".ff....ff.",
      "..........",
      "rrrrrbrrrr",
      "rrrrrbrrrr",
      "...h...h..",
      "..........",
      "..........",
    ],
    shrine: { x: 5, y: 7 },
    wardens: [
      { x: 4, y: 7 },
      { x: 6, y: 7 },
      { x: 4, y: 6 },
      { x: 6, y: 6 },
    ],
    raiders: [
      { x: 2, y: 0 },
      { x: 4, y: 0 },
      { x: 6, y: 0 },
      { x: 3, y: 1 },
      { x: 5, y: 1 },
      { x: 7, y: 1 },
      { x: 8, y: 2 },
    ],
    props: [
      { x: 0, y: 0, type: "ember" },
      { x: 9, y: 0, type: "ember" },
      { x: 1, y: 5, type: "rock", size: 0.85 },
      { x: 8, y: 5, type: "rock", size: 0.8 },
      { x: 2, y: 6, type: "grass" },
      { x: 8, y: 6, type: "grass" },
      { x: 0, y: 7, type: "grass" },
      { x: 9, y: 7, type: "grass" },
    ],
  },
];

export const MAPS = MAP_DEFINITIONS.map((def) => ({
  id: def.id,
  name: def.name,
  subtitle: def.subtitle,
}));

// ------------------------------------------------------------------ construction

function buildTiles(rows, shrinePos) {
  const height = rows.length;
  const width = rows[0].length;
  const tiles = new Array(width * height);

  for (let y = 0; y < height; y += 1) {
    const row = rows[y];
    if (row.length !== width) {
      throw new Error(`Map row ${y} has length ${row.length}, expected ${width}`);
    }
    for (let x = 0; x < width; x += 1) {
      const type = CHAR_TO_TILE[row[x]] || TILE.PLAIN;
      tiles[y * width + x] = makeTile(type);
    }
  }

  if (shrinePos) {
    const idx = shrinePos.y * width + shrinePos.x;
    tiles[idx] = makeTile(TILE.SHRINE);
  }

  return { tiles, width, height };
}

function makeTile(type) {
  const base = TERRAIN[type] || TERRAIN[TILE.PLAIN];
  return {
    type,
    cost: base.cost,
    defense: base.defense,
    height: base.height,
    walkable: base.walkable,
  };
}

function cloneMap(def) {
  const { tiles, width, height } = buildTiles(def.rows, def.shrine);
  const shrine = {
    x: def.shrine.x,
    y: def.shrine.y,
    hp: SHRINE_HP,
    maxHp: SHRINE_HP,
    alive: true,
  };

  return {
    id: def.id,
    name: def.name,
    subtitle: def.subtitle,
    width,
    height,
    tiles,
    shrine,
    wardens: def.wardens.map((p) => ({ x: p.x, y: p.y })),
    raiders: def.raiders.map((p) => ({ x: p.x, y: p.y })),
    props: (def.props || []).map((p) => ({ ...p })),
  };
}

// Always hand out a fresh board so restarting a battle never inherits damage.
export function getMap(index) {
  const def = MAP_DEFINITIONS[index] || MAP_DEFINITIONS[0];
  return cloneMap(def);
}

export function mapCount() {
  return MAP_DEFINITIONS.length;
}

// --------------------------------------------------------------------- accessors

export function keyOf(x, y) {
  return `${x},${y}`;
}

export function inBounds(map, x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < map.width && y < map.height;
}

export function tileAt(map, x, y) {
  if (!inBounds(map, x, y)) return null;
  return map.tiles[y * map.width + x];
}

export function terrainName(map, x, y) {
  const tile = tileAt(map, x, y);
  if (!tile) return "Void";
  return (TERRAIN[tile.type] || TERRAIN[TILE.PLAIN]).name;
}

export function defenseAt(map, x, y) {
  const tile = tileAt(map, x, y);
  return tile ? tile.defense : 0;
}

export function heightAt(map, x, y) {
  const tile = tileAt(map, x, y);
  return tile ? tile.height : 0;
}

export function moveCostAt(map, x, y) {
  const tile = tileAt(map, x, y);
  if (!tile || !tile.walkable) return Infinity;
  return tile.cost;
}

export function isWalkable(map, x, y) {
  const tile = tileAt(map, x, y);
  return !!tile && tile.walkable;
}

export function isShrineTile(map, x, y) {
  return !!map.shrine && map.shrine.x === x && map.shrine.y === y;
}

export function distance(ax, ay, bx, by) {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

export function unitAt(units, x, y, { aliveOnly = true } = {}) {
  for (const unit of units) {
    if (aliveOnly && !unit.alive) continue;
    if (unit.x === x && unit.y === y) return unit;
  }
  return null;
}

export const NEIGHBORS = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
];

// -------------------------------------------------------------------- pathfinding

// Binary min-heap keyed by accumulated move cost. The board is tiny, but a
// heap keeps the reach code obvious and fast enough for hover previews.
class MinHeap {
  constructor() {
    this.items = [];
  }

  get size() {
    return this.items.length;
  }

  push(item) {
    const items = this.items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].cost <= items[i].cost) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  pop() {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < items.length && items[left].cost < items[smallest].cost) smallest = left;
        if (right < items.length && items[right].cost < items[smallest].cost) smallest = right;
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i], items[smallest]];
        i = smallest;
      }
    }
    return top;
  }
}

// Returns Map<"x,y", {x, y, cost, prevKey}> including the start tile at cost 0.
// Tiles occupied by any living unit are impassable; the mover's own tile is the
// only exception, and it is always the start.
export function computeReachable(map, unit, units = []) {
  const result = new Map();
  if (!unit || !unit.alive) return result;

  const occupied = new Set();
  for (const other of units) {
    if (!other || other === unit || !other.alive) continue;
    occupied.add(keyOf(other.x, other.y));
  }

  const budget = Math.max(0, unit.move | 0);
  const startKey = keyOf(unit.x, unit.y);
  result.set(startKey, { x: unit.x, y: unit.y, cost: 0, prevKey: null });

  if (budget === 0) return result;

  const best = new Map([[startKey, 0]]);
  const heap = new MinHeap();
  heap.push({ x: unit.x, y: unit.y, cost: 0 });

  while (heap.size > 0) {
    const node = heap.pop();
    const nodeKey = keyOf(node.x, node.y);
    if (node.cost > (best.get(nodeKey) ?? Infinity)) continue;

    for (const step of NEIGHBORS) {
      const nx = node.x + step.dx;
      const ny = node.y + step.dy;
      if (!inBounds(map, nx, ny)) continue;

      const nKey = keyOf(nx, ny);
      if (occupied.has(nKey)) continue;

      const stepCost = moveCostAt(map, nx, ny);
      if (!Number.isFinite(stepCost)) continue;

      const total = node.cost + stepCost;
      if (total > budget) continue;
      if (total >= (best.get(nKey) ?? Infinity)) continue;

      best.set(nKey, total);
      result.set(nKey, { x: nx, y: ny, cost: total, prevKey: nodeKey });
      heap.push({ x: nx, y: ny, cost: total });
    }
  }

  return result;
}

// Walks prevKey links back to the start. Returns [] if the key is unreachable.
export function reconstructPath(reach, targetKey) {
  const path = [];
  let cursor = reach.get(targetKey);
  while (cursor) {
    path.push({ x: cursor.x, y: cursor.y, cost: cursor.cost });
    cursor = cursor.prevKey ? reach.get(cursor.prevKey) : null;
  }
  path.reverse();
  return path;
}

export function reachableTiles(reach) {
  return Array.from(reach.values());
}

// ------------------------------------------------------------------ line of sight

// Bresenham walk across the tile grid. Forest tiles strictly between shooter and
// target count as partial cover; they soften accuracy but never fully block a
// shot. The endpoints themselves never provide cover for the target.
export function hasLineOfSight(map, ax, ay, bx, by) {
  if (!inBounds(map, ax, ay) || !inBounds(map, bx, by)) {
    return { visible: false, cover: 0, blockedBy: null };
  }

  let x = ax;
  let y = ay;
  const dx = Math.abs(bx - ax);
  const dy = Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1;
  const sy = ay < by ? 1 : -1;
  let err = dx - dy;

  let cover = 0;
  let steps = 0;

  while (x !== bx || y !== by) {
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
    steps += 1;
    if (steps > map.width * map.height) break;
    if (x === bx && y === by) break;

    const tile = tileAt(map, x, y);
    if (tile && tile.type === TILE.FOREST) {
      cover += 1;
    }
  }

  return { visible: true, cover: Math.min(2, cover), blockedBy: null };
}

export function coverBetween(map, ax, ay, bx, by) {
  return hasLineOfSight(map, ax, ay, bx, by).cover;
}

// -------------------------------------------------------------------- range tools

// Straight Manhattan ring: all tiles whose distance from (cx, cy) falls within
// [min, max]. Used for attack overlays and ability targeting.
export function tilesInRange(map, cx, cy, min, max) {
  const out = [];
  const lo = Math.max(1, min | 0);
  const hi = Math.max(lo, max | 0);
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      const d = distance(cx, cy, x, y);
      if (d >= lo && d <= hi) out.push({ x, y, distance: d });
    }
  }
  return out;
}

// True when the shrine is close enough for a unit standing at (x, y) to strike
// it: any cardinal neighbor of the shrine works for melee, ranged uses its ring.
export function canStrikeShrine(map, x, y, min, max) {
  if (!map.shrine || !map.shrine.alive) return false;
  const d = distance(x, y, map.shrine.x, map.shrine.y);
  return d >= Math.max(1, min) && d <= Math.max(1, max);
}

// ------------------------------------------------------------------ spawn helpers

// Picks the first deployment slot that is free and walkable, walking the list in
// order. Keeps battle setup deterministic under a seeded run.
export function takeSpawn(map, units, slots) {
  const taken = new Set(units.map((u) => keyOf(u.x, u.y)));
  for (const slot of slots) {
    const k = keyOf(slot.x, slot.y);
    if (taken.has(k)) continue;
    if (!isWalkable(map, slot.x, slot.y)) continue;
    return { x: slot.x, y: slot.y };
  }
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      const k = keyOf(x, y);
      if (taken.has(k)) continue;
      if (!isWalkable(map, x, y)) continue;
      return { x, y };
    }
  }
  return null;
}
