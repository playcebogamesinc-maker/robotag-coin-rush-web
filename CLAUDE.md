# Coin Rush web: notes for Claude

- This is the quick web copy of Coin Rush (engine game: playcebogamesinc-maker/robotag-coin-rush).
  It exists so Vlad can try style and feel changes on his phone a minute after a push. Keep it
  simple: rails, you vs 1 bot, coins. No customization, no multiplayer.
- Two versions (Vlad 2026-12-19): the 2D top-down game is the default page (`src/main2d.ts`,
  canvas, for testing gameplay first); the 3D game is at `?3d` (`src/main3d.ts`). Both share
  track/rider/bot/input/audio/tuning. Try new gameplay in 2D first.
- Vlad does not use the console. Anything he must do is a click in the browser.
- Every push publishes on GitHub Pages (Source: GitHub Actions; `deploy.yml` = check `build` stores
  the build on gh-pages, `pages.yml` publishes gh-pages through workflow_run):
  the site root = the newest push from ANY branch (Coin Rush Dev), plus `/branch/<name>/` copies.
  The Android Dev app is a Capacitor shell loading that page (`tools/dev-shell.mjs`, gradle `dev`
  build type, `android.yml` -> `dev` pre-release, fixed link coin-rush-dev.apk). Capacitor CLI
  needs Node 24 (`/opt/node24/bin` in the cloud). Give Vlad the branch link to
  test a change before it merges. Vlad (2026-12-15): merge your own PR once `build` is green,
  then tell him.
- New tunable values go in `src/tuning.ts` (defaults + panel entry), so Vlad can play with them.
  When he sends "Copy settings" output, make those values the new defaults.
- Track data is exported from the engine game with `tools/export_track.py`; don't hand-edit
  `src/data/track.json`.
- Check before pushing: `npm run build`. Headless look check: Playwright with
  `--use-angle=swiftshader`; `?auto&timescale=3` plays a whole race by itself, `window.__game`
  exposes state, score and race time.
