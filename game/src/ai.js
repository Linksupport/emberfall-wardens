// Enemy raider decision making for Emberfall Wardens.
//
// Pure planning module: it inspects the battle state and returns a small list
// of action descriptors that game.js executes and animates. No DOM, no timers,
// no hidden state, so a seeded rng yields the same enemy phase every time.
//
// Expected imports from the rest of the game:
//   board.js : computeReachable(map, unit, units) -> Map<key, {x, y, cost}>
//              distance(ax, ay, bx, by), hasLineOfSight(map, ax, ay, bx, by)
//                -> {visible, cover}
//              defenseAt(map, x, y), heightAt(map, x, y), inBounds(map, x, y)
//   units.js : attackRangeOf(unit, map, x, y) -> {min, max}
//              previewAttack(attacker, target, map, fromX, fromY, options)
//                -> {inRange, chance, damage, counterDamage, lethal, cover, ...}
//
// Action descriptors returned:
//   {type: "move", x, y}
//   {type: "attack", targetId}
//   {type: "ability", targetId?}     (heal / shot / debuff need a targetId)
//   {type: "attack_shrine"}
//   {type: "wait"}

import {
  computeReachable,
  distance,
  hasLineOfSight,
  defenseAt,
  heightAt,
} from "./board.js";
import { previewAttack, attackRangeOf } from "./units.js";

const TARGET_VALUE = {
  mender: 9,
  archer: 7,
  lancer: 5,
  blade: 4,
  brute: 3,
  slinger: 3,
  shaman: 3,
};

// How each raider type weighs the shrine against hunting wardens, how much
// it dislikes being exposed, and how hard it presses forward when idle.
const ROLE = {
  brute: { shrine: 1.4, hunt: 0.95, caution: 1.0 },
  slinger: { shrine: 0.5, hunt: 1.15, caution: 1.65 },
  shaman: { shrine: 0.35, hunt: 0.7, caution: 2.2 },
};

const DEFAULT_ROLE = { shrine: 1, hunt: 1, caution: 1.2 };

function roleOf(unit) {
  return ROLE[unit.kind] || DEFAULT_ROLE;
}

function rngOf(ctx) {
  return typeof ctx.rng === "function" ? ctx.rng : () => 0.5;
}

function shrineOf(ctx) {
  return ctx.shrine || ctx.map.shrine;
}

function enemiesOf(unit, units) {
  return units.filter((u) => u.alive && u.side !== unit.side);
}

function alliesOf(unit, units) {
  return units.filter((u) => u.alive && u.side === unit.side && u !== unit);
}

function clamp(value, lo, hi) {
  return value < lo ? lo : value > hi ? hi : value;
}

function nearestDistance(tile, targets) {
  let best = Infinity;
  for (const t of targets) {
    const d = distance(tile.x, tile.y, t.x, t.y);
    if (d < best) best = d;
  }
  return best;
}

function adjacentAllyCount(unit, tile, units) {
  let count = 0;
  for (const ally of units) {
    if (!ally.alive || ally.side !== unit.side || ally === unit) continue;
    if (distance(tile.x, tile.y, ally.x, ally.y) <= 1) count += 1;
  }
  return count;
}

function shrineInRange(unit, map, tile, shrine) {
  if (!shrine) return false;
  const range = attackRangeOf(unit, map, tile.x, tile.y);
  const d = distance(tile.x, tile.y, shrine.x, shrine.y);
  if (d < range.min || d > range.max) return false;
  return hasLineOfSight(map, tile.x, tile.y, shrine.x, shrine.y).visible;
}

function shrineScore(unit, ctx, tile) {
  const shrine = shrineOf(ctx);
  if (!shrine || !shrineInRange(unit, ctx.map, tile, shrine)) return 0;
  const missing = clamp(1 - shrine.hp / shrine.maxHp, 0, 1);
  const round = ctx.round || 1;
  const base = 17 + missing * 18 + Math.min(round, 10) * 0.7;
  return base * roleOf(unit).shrine;
}

// Count wardens who could plausibly punish a raider standing on this tile.
function threatAt(tile, unit, ctx) {
  let threat = 0;
  for (const w of enemiesOf(unit, ctx.units)) {
    const range = attackRangeOf(w, ctx.map, w.x, w.y);
    const reach = range.max + Math.min(w.move, 2);
    if (distance(w.x, w.y, tile.x, tile.y) > reach) continue;
    if (!hasLineOfSight(ctx.map, w.x, w.y, tile.x, tile.y).visible) continue;
    threat += w.kind === "archer" ? 0.85 : 1;
  }
  return threat;
}

function bestAttack(unit, tile, ctx, options) {
  let best = null;
  for (const target of enemiesOf(unit, ctx.units)) {
    const preview = previewAttack(unit, target, ctx.map, tile.x, tile.y, options);
    if (!preview || !preview.inRange) continue;

    let score = 8 + (TARGET_VALUE[target.kind] || 3);
    score += preview.damage * 1.15;
    score += (preview.chance / 100) * 10;
    if (preview.lethal) score += 24;
    if (target.hp <= target.maxHp * 0.4) score += 7;
    score -= (preview.counterDamage || 0) * 0.8;
    if (target.kind === "mender") score += 4;
    if (unit.kind === "slinger" && distance(tile.x, tile.y, target.x, target.y) >= 2) {
      score += 4;
    }
    if (preview.cover > 0 && unit.kind === "slinger") score += 3;

    if (best === null || score > best.score) {
      best = { target, preview, score };
    }
  }
  return best;
}

function bestHeal(unit, tile, ctx) {
  const ability = unit.ability;
  if (!ability || unit.cooldown > 0 || ability.kind !== "heal") return null;
  let best = null;
  const range = ability.range ?? 2;
  const options = [unit, ...alliesOf(unit, ctx.units)];

  for (const ally of options) {
    if (!ally.alive) continue;
    const missing = ally.maxHp - ally.hp;
    if (missing < 5) continue;
    if (distance(tile.x, tile.y, ally.x, ally.y) > range) continue;

    let score = 12 + missing * 0.95;
    if (ally.hp <= ally.maxHp * 0.35) score += 11;
    if (ally.kind === "brute") score += 4;
    if (ally === unit && missing < 9) score -= 6;

    if (best === null || score > best.score) {
      best = {
        score,
        action: { type: "ability", targetId: ally.id },
        label: ally === unit ? "mends its own wounds" : `tends ${ally.name}`,
      };
    }
  }
  return best;
}

function bestAoe(unit, tile, ctx) {
  const ability = unit.ability;
  if (!ability || unit.cooldown > 0 || ability.kind !== "aoe_self") return null;
  const radius = ability.radius ?? 1;
  const power = ability.power ?? 8;

  const victims = enemiesOf(unit, ctx.units).filter(
    (target) => distance(tile.x, tile.y, target.x, target.y) <= radius,
  );
  if (victims.length === 0) return null;

  let score = 4 + victims.length * 13;
  let lethal = 0;
  for (const victim of victims) {
    const hit = Math.max(1, power - (victim.armor || 0) * 0.5);
    if (hit >= victim.hp) lethal += 1;
  }
  score += lethal * 18;
  return {
    score,
    action: { type: "ability" },
    label: "slams the ground",
  };
}

function bestShot(unit, tile, ctx) {
  const ability = unit.ability;
  if (!ability || unit.cooldown > 0 || ability.kind !== "shot") return null;
  const shot = bestAttack(unit, tile, ctx, {
    ignoreCover: true,
    damageBonus: ability.power ?? 3,
    hitBonus: 8,
  });
  if (!shot) return null;
  return {
    score: shot.score + 4,
    action: { type: "ability", targetId: shot.target.id },
    label: `looses an ember shaft at ${shot.target.name}`,
  };
}

function bestDebuff(unit, tile, ctx) {
  const ability = unit.ability;
  if (!ability || unit.cooldown > 0 || ability.kind !== "debuff") return null;
  const range = ability.range ?? 3;
  let best = null;
  for (const target of enemiesOf(unit, ctx.units)) {
    if (distance(tile.x, tile.y, target.x, target.y) > range) continue;
    let score = 14 + (target.dmg || 0) * 1.4;
    if (target.kind === "archer" || target.kind === "mender") score += 5;
    if (best === null || score > best.score) {
      best = {
        score,
        action: { type: "ability", targetId: target.id },
        label: `curses ${target.name}`,
      };
    }
  }
  return best;
}

function bestAbility(unit, tile, ctx) {
  switch (unit.ability && unit.ability.kind) {
    case "heal":
      return bestHeal(unit, tile, ctx);
    case "aoe_self":
      return bestAoe(unit, tile, ctx);
    case "shot":
      return bestShot(unit, tile, ctx);
    case "debuff":
      return bestDebuff(unit, tile, ctx);
    default:
      return null;
  }
}

function evaluateTile(unit, tile, ctx) {
  const role = roleOf(unit);
  const attack = bestAttack(unit, tile, ctx);
  const ability = bestAbility(unit, tile, ctx);
  const shrine = shrineScore(unit, ctx, tile);
  const enemies = enemiesOf(unit, ctx.units);
  const nearest = nearestDistance(tile, enemies);
  const shrineTile = shrineOf(ctx);

  let score = 0;
  if (attack) score = Math.max(score, attack.score + 5);
  if (ability) score = Math.max(score, ability.score + 5);
  if (shrine > 0) score = Math.max(score, shrine);

  score += defenseAt(ctx.map, tile.x, tile.y) * 1.6;
  score += heightAt(ctx.map, tile.x, tile.y) * 2.2;

  const threat = threatAt(tile, unit, ctx);
  score -= threat * 4.2 * role.caution;
  score -= adjacentAllyCount(unit, tile, ctx.units) * 1.3;

  if (Number.isFinite(nearest)) {
    score -= nearest * 1.15 * role.hunt;
    const range = attackRangeOf(unit, ctx.map, tile.x, tile.y);
    if (range.max > 1) {
      const sweet = (range.min + range.max) / 2;
      score -= Math.abs(nearest - sweet) * 0.9;
    } else if (nearest <= 1) {
      score += 5;
    }
  }
  if (shrineTile) {
    score -= distance(tile.x, tile.y, shrineTile.x, shrineTile.y) * 1.25 * role.shrine;
  }
  score -= (tile.cost || 0) * 0.15;
  score += (rngOf(ctx)() - 0.5) * 3;

  return { tile, score, attack, ability, shrine };
}

function describe(unit, choice) {
  if (choice.ability) return `${unit.name} ${choice.ability.label}`;
  if (choice.shrine > 0 && (!choice.attack || choice.shrine >= choice.attack.score)) {
    return `${unit.name} hammers the shrine`;
  }
  if (choice.attack && choice.attack.target && choice.attack.target.name) {
    return `${unit.name} moves to strike ${choice.attack.target.name}`;
  }
  if (choice.attack) {
    return `${unit.name} attacks`;
  }
  return `${unit.name} advances`;
}

export function livingRaiders(units) {
  return units.filter((u) => u.alive && u.side === "raider");
}

export function planUnitTurn(unit, ctx) {
  if (!unit || !unit.alive) {
    return { unitId: unit ? unit.id : null, actions: [], intent: "" };
  }

  const reach = computeReachable(ctx.map, unit, ctx.units);
  let best = null;
  for (const tile of reach.values()) {
    const choice = evaluateTile(unit, tile, ctx);
    if (best === null || choice.score > best.score) best = choice;
  }
  if (best === null) {
    return { unitId: unit.id, actions: [{ type: "wait" }], intent: `${unit.name} holds` };
  }

  const actions = [];
  if (best.tile.x !== unit.x || best.tile.y !== unit.y) {
    actions.push({ type: "move", x: best.tile.x, y: best.tile.y });
  }

  const candidates = [];
  if (best.ability) {
    candidates.push({ priority: best.ability.score + 7, action: best.ability.action });
  }
  if (best.attack) {
    candidates.push({
      priority: best.attack.score,
      action: { type: "attack", targetId: best.attack.target.id },
    });
  }
  if (best.shrine > 0) {
    candidates.push({ priority: best.shrine, action: { type: "attack_shrine" } });
  }
  candidates.sort((a, b) => b.priority - a.priority);
  actions.push(candidates.length > 0 ? candidates[0].action : { type: "wait" });

  return {
    unitId: unit.id,
    actions,
    intent: describe(unit, best),
    score: Math.round(best.score),
  };
}

// Raiders act in a deliberate order: brutes open the line, slingers shoot into
// it, and shamans patch up whatever is left standing. Ties fall back to id so
// seeded encounters stay stable.
const ORDER_RANK = { brute: 0, slinger: 1, shaman: 2 };

export function orderRaiders(units) {
  return livingRaiders(units).sort((a, b) => {
    const rank = (ORDER_RANK[a.kind] ?? 3) - (ORDER_RANK[b.kind] ?? 3);
    if (rank !== 0) return rank;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
