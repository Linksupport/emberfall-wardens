// Game logic for Emberfall Wardens. Ties board, units, AI, render, audio.
import { getMap, mapCount, computeReachable, reconstructPath, tilesInRange, unitAt, keyOf, distance as d, heightAt, defenseAt as defAt, hasLineOfSight } from "./board.js";
import { createUnit, SIDE, previewAttack, resolveAttack, applyHeal, tickCooldowns, abilityReady, attackRangeOf, abilityRangeOf as aRange, applyHex } from "./units.js";
import { planUnitTurn, orderRaiders, livingRaiders } from "./ai.js";
import { Renderer } from "./render.js";
import { audio } from "./audio.js";

const SE = null;
const D = {
  board: document.getElementById("board"),
  rV: document.getElementById("round-value"),
  pV: document.getElementById("phase-value"),
  sF: document.getElementById("shrine-fill"),
  sV: document.getElementById("shrine-value"),
  eV: document.getElementById("enemy-value"),
  eB: document.getElementById("end-turn-button"),
  wB: document.getElementById("wait-button"),
  rB: document.getElementById("restart-button"),
  mB: document.getElementById("mute-button"),
  lL: document.getElementById("log-list"),
  uN: document.getElementById("unit-name"),
  uC: document.getElementById("unit-class"),
  uhf: document.getElementById("unit-hp-fill"),
  uhv: document.getElementById("unit-hp-value"),
  umf: document.getElementById("unit-move-fill"),
  umv: document.getElementById("unit-move-value"),
  ur: document.getElementById("unit-range"),
  ud: document.getElementById("unit-damage"),
  uh: document.getElementById("unit-hit"),
  ua: document.getElementById("unit-armor"),
  pB: document.getElementById("preview-block"),
  pT: document.getElementById("preview-target"),
  pH: document.getElementById("preview-hit"),
  pD: document.getElementById("preview-damage"),
  pC: document.getElementById("preview-counter"),
  o: document.getElementById("overlay"),
  oT: document.getElementById("overlay-title"),
  oS: document.getElementById("overlay-subtitle"),
  oSt: document.getElementById("overlay-stats"),
  mT0: document.getElementById("map-tab-0"),
  mT1: document.getElementById("map-tab-1"),
  tL: document.getElementById("turn-order-list"),
};

let S = {
  map: null, units: [], selected: SE, reachable: new Map(), attackTiles: new Set(),
  abilityTiles: new Set(), pathTiles: [], hover: SE, target: SE, preview: null,
  cursor: SE, mode: null, phase: "player", round: 1, shrineHp: 24, enemyTurnQueued: false,
};

let R = null;
let seed = null;
let renderStarted = false;

function parseSeed() {
  const m = location.search.match(/seed=(\d+)/);
  return m ? Number(m[1]) : null;
}

function parseShot() {
  const m = location.search.match(/shot=([a-z]+)/);
  return m ? m[1] : null;
}

function rngFromSeed(s) {
  let ss = s || 1;
  return () => { ss = (ss * 16807) % 2147483647; return ss / 2147483647; };
}

function loadMap(i) {
  S.map = getMap(i);
  S.shrineHp = S.map.shrine.hp;
  S.round = 1; S.units = []; S.selected = SE; S.phase = "player";
  S.reachable = new Map(); S.attackTiles = new Set(); S.abilityTiles = new Set();
  S.pathTiles = []; S.hover = SE; S.target = SE; S.preview = null;
  S.cursor = SE; S.mode = null; S.enemyTurnQueued = false;
  let u = 0;
  for (const p of S.map.wardens) S.units.push(createUnit(["blade","archer","lancer","mender"][u++], u, p.x, p.y));
  const rK = ["brute","slinger","shaman"];
  for (let j = 0; j < S.map.raiders.length; j++) S.units.push(createUnit(rK[j % 3], rK.length * u + j, S.map.raiders[j].x, S.map.raiders[j].y));
  updateDOM(); if (!renderStarted) { R.start(getState); renderStarted = true; } else { R.start(getState); } audio.select();
}

function initGame(s, mi = 0) { seed = s; loadMap(mi); }

function getState() {
  return {
    map: S.map, units: S.units, selected: S.selected,
    moveTiles: Array.from(S.reachable.values()),
    attackTiles: Array.from(S.attackTiles.values()),
    abilityTiles: Array.from(S.abilityTiles.values()),
    pathTiles: S.pathTiles, hover: S.hover, target: S.target, preview: S.preview,
    cursor: S.cursor, mode: S.mode, activeUnit: S.selected,
    phase: S.phase, round: S.round, shrineHp: S.shrineHp,
  };
}

function updateDOM() {
  if (D.rV) D.rV.textContent = S.round;
  if (D.pV) D.pV.textContent = S.phase;
  if (D.sF) D.sF.style.width = Math.max(0, S.shrineHp / 24 * 100) + "%";
  if (D.sV) D.sV.textContent = S.shrineHp;
  if (D.eV) D.eV.textContent = livingRaiders(S.units).length;
  if (D.uN) D.uN.textContent = S.selected ? S.selected.name : "No unit selected";
  if (D.uC) D.uC.textContent = S.selected ? S.selected.kind : "";
  if (D.tL) {
    D.tL.innerHTML = "";
    for (const u of S.units) {
      if (!u.alive) continue;
      const li = document.createElement("li");
      li.textContent = `${u.name} (${u.kind}) ${u.side === SIDE.WARDEN ? "warden" : "raider"} HP:${u.hp}/${u.maxHp}`;
      li.style.color = u.side === SIDE.WARDEN ? "#f3c552" : "#d8584f";
      D.tL.appendChild(li);
    }
  }
  if (S.selected) {
    if (D.pB) D.pB.style.display = "block";
    if (D.pT) D.pT.textContent = S.selected.name;
    if (D.uN) D.uN.textContent = S.selected.name;
    if (D.uC) D.uC.textContent = S.selected.kind;
    if (D.uhf) D.uhf.style.width = Math.max(0, S.selected.hp / S.selected.maxHp * 100) + "%";
    if (D.uhv) D.uhv.textContent = S.selected.hp;
    if (D.umf) D.umf.style.width = Math.max(0, S.selected.move / S.selected.move * 100) + "%";
    if (D.umv) D.umv.textContent = S.selected.move;
    if (D.ur) D.ur.textContent = S.selected.maxRange;
    if (D.ud) D.ud.textContent = S.selected.dmg;
    if (D.uh) D.uh.textContent = S.selected.hit;
    if (D.ua) D.ua.textContent = S.selected.armor;
  } else {
    if (D.pB) D.pB.style.display = "none";
    if (D.uN) D.uN.textContent = "No unit selected";
    if (D.uC) D.uC.textContent = "";
    if (D.uhf) D.uhf.style.width = "0%";
    if (D.uhv) D.uhv.textContent = "--";
    if (D.umf) D.umf.style.width = "0%";
    if (D.umv) D.umv.textContent = "--";
    if (D.ur) D.ur.textContent = "--";
    if (D.ud) D.ud.textContent = "--";
    if (D.uh) D.uh.textContent = "--";
    if (D.ua) D.ua.textContent = "--";
  }
}

function setPreview(at, tt) {
  S.target = tt;
  if (!at || !tt) { S.preview = null; updateDOM(); R.start(getState); return; }
  const p = previewAttack(at, tt, S.map, at.x, at.y);
  S.preview = p;
  if (p.inRange) {
    const rT = tilesInRange(S.map, tt.x, tt.y, 1, 1);
    S.attackTiles = new Set();
    for (const q of rT) S.attackTiles.add(keyOf(q.x, q.y));
  } else {
    S.attackTiles = new Set();
  }
  updateDOM();
  R.start(getState);
}

function clearPreview() {
  S.target = SE; S.preview = null; S.attackTiles = new Set();
  updateDOM(); R.start(getState);
}

function endTurn() {
  if (S.phase === "enemy" || S.enemyTurnQueued) return;
  S.selected = SE; S.reachable = new Map(); S.attackTiles = new Set();
  S.abilityTiles = new Set(); S.target = SE; S.preview = null; S.mode = null;
  S.phase = "enemy"; S.enemyTurnQueued = true; updateDOM(); R.start(getState);
  setTimeout(runEnemyTurn, 400);
}

function runEnemyTurn() {
  const raiders = livingRaiders(S.units);
  if (raiders.length === 0) { checkWin(); return; }
  const ordered = orderRaiders(S.units);
  let idx = 0;
  function next() {
    if (idx >= ordered.length) {
      S.round += 1; S.phase = "player"; S.enemyTurnQueued = false;
      S.selected = SE; S.reachable = new Map(); S.attackTiles = new Set();
      S.abilityTiles = new Set(); S.target = SE; S.preview = null; S.mode = null;
      updateDOM(); R.start(getState); audio.turn();
      return;
    }
    const raider = ordered[idx++];
    const ctx = { map: S.map, rng: rngFromSeed(seed), round: S.round, units: S.units };
    const plan = planUnitTurn(raider, ctx);
    executeEA(raider, plan).then(() => { next(); });
  }
  next();
}

async function executeEA(unit, plan) {
  S.selected = unit; R.start(getState);
  if (plan.type === "move") {
    const path = reconstructPath(S.reachable, keyOf(unit.x, unit.y));
    if (path && path.length > 1) {
      await R.animateMove(unit, path.slice(1));
      S.reachable = computeReachable(S.map, unit, S.units);
    }
  }
  if (plan.type === "attack") {
    const t = S.units.find(u => u.id === plan.targetId && u.alive);
    if (t) { await R.animateAttack(unit, { x: t.x, y: t.y }, "attack"); resolveAttack(unit, t, S.map, t.x, t.y, rngFromSeed(seed)); addLog(`${unit.name} strikes ${t.name}`); audio.hit(); }
  } else if (plan.type === "ability") {
    if (plan.targetId) {
      const t = S.units.find(u => u.id === plan.targetId && u.alive);
      if (t) { await R.animateAttack(unit, { x: t.x, y: t.y }, "ability"); useA(unit, t); }
    } else { useA(unit, null); }
  } else if (plan.type === "attack_shrine") { strikeS(unit); }
  addLog(`${unit.name} ${plan.type}`); updateDOM(); R.start(getState);
}

function moveUnit(unit, tx, ty) {
  const path = reconstructPath(S.reachable, keyOf(unit.x, unit.y)); if (!path || path.length < 2) return; const n = path[1]; unit.x = n.x; unit.y = n.y; S.reachable = computeReachable(S.map, unit, S.units);
}

function aimA(a, t) {
  const acc = previewAttack(a, t, S.map, t.x, t.y); S.attackTiles = new Set();
  if (acc.inRange) { const rT = tilesInRange(S.map, t.x, t.y, 1, 1); for (const tt of rT) S.attackTiles.add(keyOf(tt.x, tt.y)); } updateDOM();
}

function useA(u, t) {
  tickCooldowns(u); if (!t) return; const ab = u.ability;
  if (ab.kind === "renew") { const h = applyHeal(t, ab.power); addLog(`${u.name} heals ${t.name} for ${h}`); audio.heal(); }
  else if (ab.kind === "volley") { const v = S.units.filter(x => x.alive && x.side !== u.side && d(x.x, x.y, t.x, t.y) <= 1); for (const ov of v) { const p = previewAttack(u, ov, S.map, t.x, t.y, { ignoreCover: true, damageBonus: ab.power, hitBonus: 8 }); if (p.inRange) { resolveAttack(u, ov, S.map, t.x, t.y, rngFromSeed(seed)); addLog(`${u.name} volley hits ${ov.name} for ${p.damage}`); } } audio.volley(); }
  else if (ab.kind === "debuff") { applyHex(t); addLog(`${u.name} curses ${t.name}`); audio.hit(); }
  S.reachable = computeReachable(S.map, u, S.units); updateDOM(); R.start(getState);
}

function strikeS(unit) {
  if (!S.map.shrine || !S.map.shrine.alive) return;
  const r = attackRangeOf(unit, S.map, unit.x, unit.y);
  const d2 = d(unit.x, unit.y, S.map.shrine.x, S.map.shrine.y);
  if (d2 >= r.min && d2 <= r.max && hasLineOfSight(S.map, unit.x, unit.y, S.map.shrine.x, S.map.shrine.y).visible) {
    const c = Math.max(25, Math.min(97, unit.hit - defAt(S.map, S.map.shrine.x, S.map.shrine.y) * 6 + clamp(heightAt(S.map, unit.x, unit.y) * 8, -8, 8)));
    if (rngFromSeed(seed) * 100 < c) {
      S.shrineHp -= unit.dmg;
      if (S.shrineHp <= 0) { S.map.shrine.alive = false; addLog(`Shrine destroyed by ${unit.name}`); audio.shrine(); checkL(); }
      else { addLog(`${unit.name} strikes the shrine for ${unit.dmg} damage (HP: ${S.shrineHp})`); audio.hit(); }
    } else { addLog(`${unit.name} misses the shrine`); audio.miss(); }
  } else { addLog(`${unit.name} misses the shrine`); audio.miss(); }
  S.reachable = computeReachable(S.map, unit, S.units); updateDOM(); R.start(getState);
}

function checkWin() {
  const r = livingRaiders(S.units); if (r.length === 0) { S.phase = "player"; showOV("victory", "All raiders defeated", "", [{ l: "Next battle", a: () => loadMap(S.map ? S.map.id + 1 : 0) }]); audio.victory(); R.celebrate(); return true; } return false;
}

function checkL() {
  if (S.shrineHp <= 0) { S.phase = "player"; showOV("defeat", "Shrine destroyed", "", [{ l: "Restart", a: () => initGame(seed, 0) }]); audio.defeat(); return true; }
  const w = S.units.filter(x => x.side === SIDE.WARDEN && x.alive);
  if (w.length === 0) { S.phase = "player"; showOV("defeat", "All wardens dead", "", [{ l: "Restart", a: () => initGame(seed, 0) }]); audio.defeat(); return true; }
  return false;
}

function addLog(t) { if (!D.lL) return; const li = document.createElement("li"); li.textContent = t; D.lL.prepend(li); if (D.lL.children.length > 20) D.lL.removeChild(D.lL.lastChild); }

function showOV(t, ti, sub, bs) { if (D.o) { D.o.style.display = "flex"; D.o.removeAttribute("hidden"); } if (D.oT) D.oT.textContent = ti; if (D.oS) D.oS.textContent = sub; if (D.oSt) D.oSt.innerHTML = `<div>Round: ${S.round}</div><div>Shrine HP: ${S.shrineHp}</div><div>Raiders: ${livingRaiders(S.units).length}</div>`; if (D.o) { const buttons = D.o.querySelectorAll("button"); for (const b of buttons) D.o.removeChild(b); for (const bn of bs) { const b = document.createElement("button"); b.textContent = bn.l; b.onclick = bn.a; D.o.appendChild(b); } }
}

function hideOV() { if (D.o) D.o.style.display = "none"; }

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

function inBounds(m, x, y) { return x >= 0 && y >= 0 && x < m.width && y < m.height; }

function tileAt(m, x, y) { if (!inBounds(m, x, y)) return null; return m.tiles[y * m.width + x]; }

D.eB.addEventListener("click", endTurn);
D.rB.addEventListener("click", () => { hideOV(); initGame(seed, 0); });
D.mB.addEventListener("click", () => { audio.toggleMute(); if (D.mB) D.mB.textContent = audio.muted ? "Unmute" : "Mute"; });
D.mT0.addEventListener("click", () => loadMap(0)); D.mT1.addEventListener("click", () => loadMap(1));

window.addEventListener("click", (e) => { const r = D.board.getBoundingClientRect(); const cx = e.clientX - r.left, cy = e.clientY - r.top; const t = R.tileFromPixel(cx, cy); if (t) onTileClick(t.x, t.y); });

window.addEventListener("mousemove", (e) => {
  if (S.phase !== "player") return;
  const r = D.board.getBoundingClientRect(); const cx = e.clientX - r.left, cy = e.clientY - r.top;
  const t = R.tileFromPixel(cx, cy);
  if (!t) { if (S.hover) { S.hover = SE; R.start(getState); } return; }
  if (S.hover && S.hover.x === t.x && S.hover.y === t.y) return;
  S.hover = t;
  if (S.selected) {
    const p = previewAttack(S.selected, { x: t.x, y: t.y, alive: true, hp: 0, side: SIDE.RAIDER, counter: 0, armor: 0 }, S.map, S.selected.x, S.selected.y);
    const inReach = S.reachable.has(keyOf(t.x, t.y));
    const inRange = p.inRange && p.chance > 0;
    S.mode = inRange ? "attack" : (inReach ? "move" : null);
  } else {
    S.mode = null;
  }
  R.start(getState);
});

function onTileClick(x, y) {
  if (S.phase !== "player") return;
  if (!S.selected) {
    const u = unitAt(S.units, x, y);
    if (u && u.alive && u.side === SIDE.WARDEN) {
      S.selected = u; S.reachable = computeReachable(S.map, u, S.units);
      S.mode = null; S.target = SE; S.preview = null; S.attackTiles = new Set();
      updateDOM(); R.start(getState); audio.select();
    }
  } else {
    const k = keyOf(x, y);
    if (S.reachable.has(k)) {
      const t = unitAt(S.units, x, y);
      if (t && t.alive && t.side === SIDE.RAIDER) {
        setPreview(S.selected, t);
        resolveAttack(S.selected, t, S.map, x, y, rngFromSeed(seed));
        addLog(`${S.selected.name} hits ${t.name}`);
        S.selected = null; S.reachable = new Map(); S.attackTiles = new Set();
        S.abilityTiles = new Set(); S.target = SE; S.preview = null; S.mode = null;
        updateDOM(); if (checkWin()) return; if (checkL()) return; endTurn();
      } else {
        moveUnit(S.selected, x, y);
        S.selected = null; S.reachable = new Map(); S.attackTiles = new Set();
        S.abilityTiles = new Set(); S.target = SE; S.preview = null; S.mode = null;
        updateDOM(); if (checkWin()) return; if (checkL()) return; endTurn();
      }
    } else {
      S.selected = null; S.reachable = new Map(); S.attackTiles = new Set();
      S.abilityTiles = new Set(); S.target = SE; S.preview = null; S.mode = null;
      updateDOM(); R.start(getState);
    }
  }
  R.start(getState);
}

function setupShot() {
  const shot = parseShot();
  if (shot === "win") {
    S.phase = "player"; showOV("victory", "Victory", "All raiders defeated", [{ l: "Restart", a: () => initGame(seed, 0) }]);
    audio.victory(); R.celebrate();
  } else if (shot === "enemy") {
    S.phase = "enemy"; S.enemyTurnQueued = true; updateDOM(); R.start(getState);
    setTimeout(runEnemyTurn, 400);
  } else if (shot === "play") {
    const firstWarden = S.units.find(u => u.side === SIDE.WARDEN && u.alive);
    if (firstWarden) {
      S.selected = firstWarden;
      S.reachable = computeReachable(S.map, firstWarden, S.units);
      const raiderInRange = S.units.find(u => u.side === SIDE.RAIDER && u.alive && S.reachable.has(keyOf(u.x, u.y)));
      if (raiderInRange) {
        const p = previewAttack(firstWarden, raiderInRange, S.map, firstWarden.x, firstWarden.y);
        S.target = raiderInRange; S.preview = p;
        if (p.inRange) {
          const rT = tilesInRange(S.map, raiderInRange.x, raiderInRange.y, 1, 1);
          S.attackTiles = new Set();
          for (const q of rT) S.attackTiles.add(keyOf(q.x, q.y));
        }
      }
      updateDOM(); R.start(getState);
    }
  }
}

R = new Renderer(D.board);
initGame(parseSeed(), 0);
setupShot();

const api = { initGame, getState };

export default api;