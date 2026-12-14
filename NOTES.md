# Emberfall Wardens

A turn-based tactics skirmish you can play offline in desktop Chrome. Four
wardens hold a shrine in an ashen valley against a raiding band. Move on a
10x8 grid, use terrain for cover and height, and break the raiders before they
break the shrine.

Everything is static: `index.html` opens straight from disk, the canvas board is
painted in JavaScript, and every sound is synthesized with WebAudio. No build
step, no libraries, no network calls, no external fonts or images.

## The battle

- **Wardens (you, 4 units)**
  - **Blade** — melee bruiser. Sturdy, hits hard up close, and counterattacks
    when attacked in melee. Ability **Guard**: nearby allies take reduced damage
    until your next turn.
  - **Archer** — ranged 2-3. No counterattack at melee range, so keep it behind
    the line. Ability **Volley**: a small area shot that can clip two raiders.
  - **Lancer** — reach 1-2 with a long charge. Gains a damage bonus after moving
    3 or more tiles in a turn. Ability **Pierce**: the strike also hits the unit
    standing directly behind the target.
  - **Mender** — weakest attack, but keeps the line alive. Ability **Renew**:
    heals a nearby ally and clears harmful effects.

- **Raiders (enemy, 6-8)**
  - **Brute** — closes fast and hits the front line; presses the shrine hard.
  - **Slinger** — hangs back at range and shoots over the melee.
  - **Shaman** — fragile support that mends other raiders; kill it early.

- **Terrain**
  - **Plain** — neutral ground.
  - **Forest** — cover: bonus defense and partially blocks ranged lines of
    sight. A shot into the trees is likelier to miss.
  - **Hill** — higher ground: bonus range and accuracy for whoever stands on it.
  - **River** — impassable except at the bridge crossing.
  - **Shrine** — the objective tile. If its HP reaches zero, you lose.

## Turn flow

1. **Warden phase.** Pick a unit, see its move range, move, then see its attack
   range. Hovering a target shows the damage preview: hit chance, expected
   damage, and whether the target will counterattack. Use the unit's ability
   when it is off cooldown.
2. **End Turn.** Remaining wardens hold position and the raider phase begins.
3. **Raider phase.** Each living raider advances, attacks, heals, or hammers the
   shrine, with animated moves and floating damage numbers. Misses explain
   themselves ("Miss — forest cover!").
4. **Next round.** The round counter ticks up and control returns to you.

**Win** when every raider is defeated. **Lose** if the shrine falls or all
wardens die. The victory/defeat screen reports rounds taken, survivors, and a
star rating, with a button to fight again or advance to the next battlefield.

## Controls

| Input | Action |
| --- | --- |
| Mouse click | Select a unit, move to a highlighted tile, or choose an attack target |
| Mouse hover | Preview the path and the attack/damage panel |
| Arrow keys / WASD | Move the board cursor |
| Enter / Space | Select or confirm |
| Esc | Cancel the current move or selection |
| Tab | Cycle through your units |
| E | End turn |
| M | Mute / unmute sound |
| R | Restart the current battle |

## Maps

- **I. Shrine Valley** — open central approach, forests on the flanks, a hill
  overlooking the shrine. The tutorial-feeling opener.
- **II. Ashen Ford** — a river splits the field, with a single bridge and a
  tighter shrine pocket. Chokepoints and ranged crossfire matter more.

Pick a map from the tabs over the top-left of the board. The second battlefield
follows the first in campaign order and can be selected directly.

## Determinism and screenshot modes

The game accepts `?seed=N` to seed its RNG, so a given seed replays the same
raider choices and rolls. Three scripted, no-input modes exist for screenshots:

- `?shot=play&seed=7` — a mid-battle tableau with a warden selected, move and
  attack overlays lit, and the damage preview panel visible.
- `?shot=enemy&seed=7` — frozen during the raider phase, with combat-log entries
  and an active raider highlighted.
- `?shot=win&seed=7` — the victory screen layered over the board.

Combine `shot` with a map by adding `&map=1` if needed; without it, the mode
uses its default battlefield or the one implied by the shot.

## Source layout

- `game/index.html` — page shell, top bar, sidebar, overlay, and script entry.
- `game/style.css` — dark ember interface, panels, turn-order strip, combat log.
- `game/src/board.js` — terrain, maps, pathfinding, line of sight, ranges.
- `game/src/units.js` — unit classes, abilities, stat math, unit drawing.
- `game/src/ai.js` — raider planning and target scoring.
- `game/src/render.js` — canvas painting, overlays, animations, floaters.
- `game/src/audio.js` — synthesized WebAudio sound effects.
- `game/src/game.js` — state, phases, input, HUD wiring, shot modes.

## Tips

- Forests are for your front line; hills are for your Archer.
- The Mender's Renew is worth more than its attack almost every round.
- A Lancer that charges three tiles hits far harder than one that shuffles one.
- Kill the Shaman before it erases your chip damage.
- On Ashen Ford, do not let the bridge become a shooting gallery.
