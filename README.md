# Robotag: Coin Rush (web)

A lightweight web version of Coin Rush for trying out style and feel quickly, without an engine
build or a lighting bake. You and a bot race for the coins on the rails of the retro arcade
track; whoever has more when the last coin is taken wins.

**Play:** https://playcebogamesinc-maker.github.io/robotag-coin-rush-web/

- **Controls:** swipe up to go, left / right to pick your turn at the next junction, down to turn
  round. No swipe means you stop at the next junction. On a computer: arrow keys or WASD.
- **Tuning:** the ⚙ button (bottom right) opens a live panel: speeds, bot brain, camera, colours,
  fog, glow, sound. Changes are saved on the device. "Copy settings" copies what you changed, to
  paste into the chat so it can become the new default.
- **Test builds:** every branch is published too (GitHub Pages, Source: GitHub Actions), at `.../robotag-coin-rush-web/branch/<branch>/`
  (a `/` in the branch name becomes `-`).

## Stack

TypeScript + Vite + three.js, no game engine. Sounds and music are made in code
(`src/audio.ts`). Everything is drawn from code (`src/world.ts`), so a style change is a code or
colour change.

| File | What |
|---|---|
| `src/track.ts` | The rails: nodes, edges, junction curves, coins |
| `src/rider.ts` | Riding the rails: speed up / brake, stop at a junction without input, turns, reversing |
| `src/bot.ts` | The bot's brain (coins along the next legs, nearer ones count more) and the menu roamer |
| `src/world.ts` | The look: sky, striped sun, neon grid, deck, pillars, props, coins, robots, sparks |
| `src/main.ts` | Game flow (menu, race, results), camera, HUD, pickups, bumps |
| `src/tuning.ts` | All tunable values and the ⚙ panel |
| `src/data/track.json` | The track, exported from the engine game |

The track comes from the engine game ([robotag-coin-rush](https://github.com/playcebogamesinc-maker/robotag-coin-rush),
`content/scenes`). To refresh it after the engine track changes:

```
python3 tools/export_track.py <path to robotag-coin-rush>
```

## Develop

```
npm ci
npm run dev        # local server (also reachable from a phone on the same Wi-Fi)
npm run build      # type check + build into dist/
```

**Coin Rush Dev:** open the Pages link on the phone and use "Add to Home Screen" (Safari: Share button; Chrome: ⋮ menu). The icon opens full screen and loads the newest push each time it is reopened from the menu or results (`src/version.ts` checks `version.json`); the menu shows the branch, commit and build time bottom left.

Test helpers: `?auto` lets a bot drive you, `?timescale=3` runs the game faster, `?tune` opens
the panel at start.
