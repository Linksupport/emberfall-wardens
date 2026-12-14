// Units: classes, abilities, statuses, combat math. render.js draws, game.js
// drives phases, ai.js consumes attackRangeOf + previewAttack. rng() in
// resolveAttack returns uniform [0,1) so seeded shot modes replay identically.
// previewAttack options: ignoreCover, hitBonus, damageBonus, pierce,
// movedDistance (else distance from current tile), units (Guard reduction),
// noCounter, noGuard.

import { distance, coverBetween, heightAt, defenseAt, hasLineOfSight } from "./board.js";

export const SIDE = { WARDEN: "warden", RAIDER: "raider" };

// Table rows: side,label,role,hp,move,minRange,maxRange,dmg,hit,armor,counter,
// speed,ability.
const CLASSES = {
  blade: [SIDE.WARDEN, "Blade", "Linebreaker", 26, 4, 1, 1, 8, 92, 1, 1, 10,
    { kind: "guard", name: "Guard", cooldown: 2, desc: "Brace: you and adjacent allies take less damage for a round." }],
  archer: [SIDE.WARDEN, "Archer", "Ridge Marksman", 20, 3, 2, 3, 7, 82, 0, 0, 8,
    { kind: "volley", name: "Volley", cooldown: 3, range: 4, minRange: 2, radius: 1, power: 5,
      desc: "Arrows on a tile 2-4 out; all within 1 step take 5." }],
  lancer: [SIDE.WARDEN, "Lancer", "Shock Rider", 24, 5, 1, 1, 7, 88, 1, 1, 9,
    { kind: "pierce", name: "Pierce", cooldown: 3, desc: "+3 damage and hits the foe behind the target." }],
  mender: [SIDE.WARDEN, "Mender", "Shrine Keeper", 18, 3, 1, 2, 4, 85, 0, 0, 7,
    { kind: "renew", name: "Renew", cooldown: 2, range: 2, power: 9, desc: "Heal an ally within 2 for 9; cleanse hexes." }],
  brute: [SIDE.RAIDER, "Ash Brute", "Wall of Cinders", 30, 3, 1, 1, 9, 84, 2, 1, 6,
    { kind: "aoe_self", name: "Slam", cooldown: 3, radius: 1, power: 8, desc: "Adjacent foes take 8 and burn." }],
  slinger: [SIDE.RAIDER, "Ember Slinger", "Skirmisher", 18, 4, 2, 3, 6, 80, 0, 0, 8,
    { kind: "shot", name: "Ember Shaft", cooldown: 3, power: 3, desc: "Ignores cover: +3 damage, +8 accuracy." }],
  shaman: [SIDE.RAIDER, "Ash Shaman", "Hex Weaver", 16, 3, 1, 2, 4, 78, 0, 1, 7,
    { kind: "debuff", name: "Hex", cooldown: 3, range: 3, desc: "Curse a warden up to 3 out: -2 dmg, -10 acc." }],
};
const NAMES = { blade: ["Serra", "Kael"], archer: ["Isko", "Wren"], lancer: ["Marek", "Toren"],
  mender: ["Lior", "Nema"], brute: ["Ashjaw", "Slagfist"], slinger: ["Cinder", "Pyrn"],
  shaman: ["Emberwitch", "Hexa"] };
const FIELDS = ["side", "label", "role", "hp", "move", "minRange", "maxRange", "dmg", "hit", "armor", "counter", "speed"];
const cursor = new Map();

export function resetNames() { cursor.clear(); }

export function createUnit(kind, id, x, y) {
  const row = CLASSES[kind];
  if (!row) throw new Error(`Unknown unit kind: ${kind}`);
  const n = cursor.get(kind) || 0;
  cursor.set(kind, n + 1);
  const pool = NAMES[kind];
  const u = { id, kind, x, y, name: n < pool.length ? pool[n] : `${row[1]} ${n - pool.length + 1}`,
    cooldown: 0, guardTurns: 0, curseTurns: 0, burn: 0, burnTurns: 0, alive: true, acted: false };
  FIELDS.forEach((f, i) => { u[f] = row[i]; });
  u.maxHp = u.hp;
  u.ability = { ...row[12], cooldownMax: row[12].cooldown };
  return u;
}

// High ground extends ranged reach by 1; melee rings never change.
export function attackRangeOf(unit, map, x, y) {
  const max = unit.maxRange > 1 && heightAt(map, x, y) > 0 ? unit.maxRange + 1 : unit.maxRange;
  return { min: unit.minRange, max };
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function chargeBonus(a, fx, fy, o) {
  if (a.kind !== "lancer") return 0;
  const moved = o && o.movedDistance != null ? o.movedDistance : distance(a.x, a.y, fx, fy);
  return moved >= 3 ? 4 : 0;
}

// Accuracy model: chance is 0-100; missReason names the biggest factor so the
// UI can say "Miss - forest cover!".
export function hitChance(attacker, target, map, fx, fy, o = {}) {
  const range = attackRangeOf(attacker, map, fx, fy);
  const d = distance(fx, fy, target.x, target.y);
  const los = hasLineOfSight(map, fx, fy, target.x, target.y);
  if (target.alive === false || d < range.min || d > range.max || !los.visible) {
    return { inRange: false, chance: 0, cover: los.cover, heightAdv: 0, missReason: "out of range" };
  }
  const cover = d > 1 && !o.ignoreCover ? coverBetween(map, fx, fy, target.x, target.y) : 0;
  const heightAdv = heightAt(map, fx, fy) - heightAt(map, target.x, target.y);
  const def = defenseAt(map, target.x, target.y);
  let chance = attacker.hit + (o.hitBonus || 0) + clamp(heightAdv * 8, -14, 12);
  chance -= cover * 11 + def * 6;
  if (attacker.curseTurns > 0) chance -= 10;
  chance = clamp(chance, 20, 97);
  const reasons = [];
  if (cover > 0) reasons.push("forest cover");
  if (heightAdv < 0) reasons.push("low ground");
  if (def >= 2) reasons.push("forest defense");
  if (attacker.curseTurns > 0) reasons.push("hexed");
  return { inRange: true, chance, cover, heightAdv, def, missReason: reasons[0] || null };
}

function critChance(a, map, fx, fy, target) {
  const adv = target ? heightAt(map, fx, fy) - heightAt(map, target.x, target.y) : heightAt(map, fx, fy);
  return clamp(12 + Math.max(0, adv) * 6, 12, 24);
}

function damageOf(a, t, fx, fy, o) {
  let dmg = a.dmg + (o.damageBonus || 0) + chargeBonus(a, fx, fy, o);
  if (o.pierce) dmg += 3;
  if (a.curseTurns > 0) dmg -= 2;
  return Math.max(1, dmg - (t.armor || 0));
}

// Guard: a braced unit takes 40% less; allies next to a braced Blade 25% less.
export function incomingMultiplier(t, units) {
  if (!units) return 1;
  if (t.guardTurns > 0) return 0.6;
  for (const u of units) {
    if (u !== t && u.alive && u.side === t.side && u.guardTurns > 0
      && distance(u.x, u.y, t.x, t.y) <= 1) return 0.75;
  }
  return 1;
}

export function previewAttack(attacker, target, map, fx, fy, o = {}) {
  const acc = hitChance(attacker, target, map, fx, fy, o);
  if (!acc.inRange) {
    return { inRange: false, chance: 0, damage: 0, counterDamage: 0, lethal: false,
      cover: acc.cover, heightAdv: 0, missReason: acc.missReason };
  }
  const mult = o.noGuard ? 1 : incomingMultiplier(target, o.units);
  const damage = Math.max(1, Math.round(damageOf(attacker, target, fx, fy, o) * mult));
  const d = distance(fx, fy, target.x, target.y);
  const counters = !!target.counter && target.alive !== false && d <= 1;
  const counterDamage = counters
    ? Math.max(1, target.dmg - (attacker.armor || 0) - (target.curseTurns > 0 ? 2 : 0)) : 0;
  return { inRange: true, chance: acc.chance, damage, counterDamage,
    lethal: damage >= target.hp, cover: acc.cover, heightAdv: acc.heightAdv,
    crit: critChance(attacker, map, fx, fy, target), missReason: acc.missReason };
}

// Shrine strikes reuse the accuracy model; the shrine tile gives defense 1.
export function previewShrineStrike(unit, map, fx, fy, o = {}) {
  const s = map.shrine;
  if (!s) return { inRange: false };
  const range = attackRangeOf(unit, map, fx, fy);
  const d = distance(fx, fy, s.x, s.y);
  if (s.alive === false || d < range.min || d > range.max
    || !hasLineOfSight(map, fx, fy, s.x, s.y).visible) return { inRange: false };
  const chance = clamp(unit.hit - defenseAt(map, s.x, s.y) * 6
    + clamp(heightAt(map, fx, fy) * 8, -8, 8), 25, 97);
  return { inRange: true, chance, damage: Math.max(1, unit.dmg + chargeBonus(unit, fx, fy, o) - 1) };
}

export function applyDamage(unit, amount) {
  unit.hp = Math.max(0, unit.hp - amount);
  if (unit.hp === 0) unit.alive = false;
  return !unit.alive;
}

export function applyHeal(unit, amount) {
  const before = unit.hp;
  unit.hp = Math.min(unit.maxHp, unit.hp + amount);
  return unit.hp - before;
}

// Rolls one attack: hit, crit, counter; applies everything.
export function resolveAttack(attacker, target, map, fx, fy, rng, o = {}) {
  const p = previewAttack(attacker, target, map, fx, fy, o);
  if (!p.inRange) return { hit: false, damage: 0, killed: false, chance: 0, counterDamage: 0, reason: p.missReason };
  if (rng() * 100 >= p.chance) {
    return { hit: false, damage: 0, killed: false, chance: p.chance, cover: p.cover,
      counterDamage: 0, reason: p.missReason || "the blow glances off" };
  }
  const crit = rng() * 100 < p.crit;
  const damage = crit ? Math.round(p.damage * 1.5) : p.damage;
  const killed = applyDamage(target, damage);
  let counterDamage = 0, countered = false, slainBy = false;
  const cc = hitChance(target, attacker, map, target.x, target.y);
  if (!killed && p.counterDamage > 0 && !o.noCounter && cc.inRange
    && rng() * 100 < clamp(cc.chance - 10, 15, 95)) {
    countered = true;
    counterDamage = Math.max(1, Math.round(p.counterDamage
      * (o.noGuard ? 1 : incomingMultiplier(attacker, o.units))));
    slainBy = applyDamage(attacker, counterDamage);
  }
  return { hit: true, damage, crit, killed, chance: p.chance, cover: p.cover,
    missReason: null, countered, counterDamage, slainBy };
}

export function cleanseStatus(u) { u.burn = 0; u.burnTurns = 0; u.curseTurns = 0; }
export function applyHex(u) { u.curseTurns = 2; }
export function applyBurn(u, amount, turns) { u.burn = amount; u.burnTurns = turns; }

// Round-boundary upkeep: burn ticks, hexes fade. Returns log-worthy events.
export function tickStatuses(unit) {
  const events = [];
  if (unit.burnTurns > 0 && unit.alive) {
    applyDamage(unit, unit.burn);
    events.push({ kind: "burn", unitId: unit.id, amount: unit.burn, died: !unit.alive });
    unit.burnTurns -= 1;
    if (unit.burnTurns === 0) unit.burn = 0;
  }
  if (unit.curseTurns > 0) unit.curseTurns -= 1;
  return events;
}

export function tickCooldowns(u) {
  if (u.cooldown > 0) u.cooldown -= 1;
  if (u.guardTurns > 0) u.guardTurns -= 1;
}

export const abilityReady = (u) => !!u.ability && u.cooldown <= 0;

export function abilityRangeOf(unit) {
  const a = unit.ability;
  if (!a) return { min: 0, max: 0 };
  switch (a.kind) {
    case "volley": return { min: a.minRange || 1, max: a.range };
    case "renew": case "debuff": return { min: 1, max: a.range };
    case "guard": case "aoe_self": return { min: 0, max: 0 };
    default: return { min: unit.minRange, max: unit.maxRange };
  }
}

export function volleyVictims(units, cx, cy, side) {
  return units.filter((u) => u.alive && u.side !== side && distance(u.x, u.y, cx, cy) <= 1);
}

// The foe one step beyond the target, on the line of the thrust.
export function pierceTarget(units, attacker, fx, fy, target) {
  const dx = Math.sign(target.x - fx), dy = Math.sign(target.y - fy);
  if (dx !== 0 && dy !== 0) return null;
  for (const u of units) {
    if (u.alive && u.side !== attacker.side && u.x === target.x + dx && u.y === target.y + dy) return u;
  }
  return null;
}

export function renewTargets(unit, units) {
  if (!abilityReady(unit)) return [];
  return units.filter((u) => u.alive && u.side === unit.side
    && distance(u.x, u.y, unit.x, unit.y) <= unit.ability.range && u.hp < u.maxHp);
}
