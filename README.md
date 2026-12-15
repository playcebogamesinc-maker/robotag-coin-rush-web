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

**Coin Rush Dev** (like Cube Climb Dev):

- **The page:** every push to any branch publishes the game at the site root, so Dev always runs
  whatever was pushed last, from whichever branch. Each branch also keeps its own copy under
  `branch/<name>/`. To put a branch back on Dev without a new commit: Actions > build > Run
  workflow > pick the branch.
- **The Android app** is only a shell: the gradle `dev` build type (app id
  `com.playcebo.coinrush.dev`, name "Coin Rush Dev") with `tools/dev-shell.mjs` setting Capacitor's
  `server.url` to the Pages site and `shell/offline.html` (Retry button) when it can't load.
  `android.yml` builds it on pushes to main that touch the Android side and puts it on the `dev`
  pre-release under one fixed link:
  https://github.com/playcebogamesinc-maker/robotag-coin-rush-web/releases/download/dev/coin-rush-dev.apk
  Every Dev APK is signed with the same dev-only key (`android/app/dev.keystore`, never for the
  store), so a new one installs over the old. A new APK is only needed when the Android side changes.
- **Always fresh:** on start and on every resume the page fetches `version.json` uncached; if a
  different build is live it reloads with `?v=<build>` (only on the menu or results, never
  mid-race; a sessionStorage guard stops reload loops). The menu shows `DEV · branch · commit`.
- On a phone browser, "Add to Home Screen" also works (manifest name "Coin Rush Dev").

Test helpers: `?auto` lets a bot drive you, `?timescale=3` runs the game faster, `?tune` opens
the panel at start.
