# Veresi War handoff · 28 December 2026

Work stopped at the user's request. All three agents have stopped. The game is **not playable end to end yet**. No public deployment or tunnel was started.

## Preserve the workspace

Continue in `/Users/matthewshaw/Documents/ChatGPT/veresi-war` on branch `game/veresi-war`. Only the design is committed, in `cf48fe5`. **All implementation files are untracked.** Use this working directory or copy it with the untracked files. A fresh clone will only contain the design. Keep the processed assets in `public/data/`. Raw data is in the ignored `.cache/` directory.

See [design](docs/superpowers/specs/2026-12-28-veresi-war-design.md) and [original plan](docs/superpowers/plans/2026-12-28-veresi-war.md). Plan checkboxes were not updated. This handoff reflects the actual state.

## Final user decisions

- Fully real-time strategy. All three players can build, move, capture and fight at any time. No turns, separate battle phase or match clock limit. A user can win entirely from the command map. Direct third-person control of individual tanks is optional.
- One to three people, one village each, bots fill empty seats. A faction loses if its factory is captured **or** all mobile units are destroyed. Last village standing wins.
- Veresegyház has higher production, Szada has high-ground spotting, Erdőkertes has an area barrage. Retain the real relative geography and roughly five-minute open-ground crossing.
- Browser clients on different operating systems. First test on the same Wi-Fi with the user's Mac hosting. Longer-term goal is play from different homes. **Test locally only for now.**

## Current work by owner

**Main developer** — Node 22 project with dependencies installed. `game.mjs`, `navigation.mjs`, `server.mjs` and `public/{rules,region,world}.js` implement authoritative simulation, routing, economy, fog, combat, victory, bots and WebSocket rooms. OpenStreetMap features and EU-DEM elevations are processed into a 6 km square with x east and z south in metres. The three bases and six supply points are in `public/region.js`. An unobstructed medium tank travels 20 m/s. The renderer uses simplified buildings. Source data, generation scripts and credits are in `scripts/` and the field guide. A starter lobby, map HUD, driver HUD, guide and visual assets exist in `public/index.html`, `style.css`, `fonts.css` and `art.js`. **The two essential client files, public/app.js and public/map.js, do not exist yet.**

**3D agent** — `public/drive.js`, `drive-land.js` and `drive-models.js` include terrain, factories, houses, trees, animated vehicles, sniper view, effects and projected labels. Syntax checks passed and an isolated Chromium harness rendered eight real-data scenes. Temporary screenshots are in `/private/tmp/veresi-drive-*.png`. Grass can appear on lakes, heavy tanks can clip the bottom, and software rendering was about 4 fps. Hardware speed and integrated controls remain unverified.

**AI agent** — Reviewed existing bots and ran a baseline simulation. Erdőkertes won at 25:59 simulated time. No changes written. Bots can trickle reinforcements in singly and abandon an offensive for a single threat. Improve grouping, proportional defense and faction tactics, then test multiple seeded matches and fog of war.

**Hosting agent** — Existing loopback room test passed. Confirmed Homebrew Node 22.22.0 and Wi-Fi on en0. No changes written. Current `--lan` binds all IPv4 interfaces. Restrict it to loopback plus the private Wi-Fi interface, handle occupied port 8745, finish the double-click `Play Veresi War.command` launcher, document hosting, and test invites, reconnection and host transfer. No actual LAN match has run.

## Recommended next steps

1. Implement `public/app.js` and `public/map.js` first. Use the existing HTML IDs and `test/browser.mjs` as the UI contract. Render the lobby and command map, selection, movement, production, capture warnings, barrage, crew handoff, results and rematch. The 4320 × 2880 atlas uses 0.4 pixels per metre with origin (960, 240) in the image. Playable bounds are 2400 × 2400 pixels there. The 3072 × 3072 ground texture covers exactly the playable square.
2. Connect to `/ws` on the page host. Read `server.mjs` for create, inspect, join, resume, start, leave, seat, lobby and state messages. Invite format is `/?room=ABC123` based on `seat.lanUrl || location.origin`. Save seat token per tab. Gameplay messages go directly to `Game.command`. Interpolate 10 Hz snapshots for smooth motion.
3. Use `new Drive(canvas, groundCanvas)` after drawing `/data/ground.webp` to a canvas. Call `resize()` and `render(state, id, aimYaw, pitch, zoom)` each frame while driving. Draw returned labels in the HUD. Heading uses (sin yaw, cos yaw) in x,z. Initial pitch is −0.08 radians. Send drive/input commands and release with a null drive id. Implement WASD, mouse, fire, scope and Tab. The field guide lists intended shortcuts.
4. Run `npm test` and `npm run check:browser` with local loopback and headless Chrome allowed. Eight Node tests passed before stopping. The browser check was written before the UI and failed waiting for the missing home screen. It has **never passed**. Verify gameplay and screenshots manually, including end-to-end map-only victory and a second device on Wi-Fi. `npm start` serves loopback on port 8745. No map rebuild is necessary.
5. Finish hosting, performance and balance items above, then write README, preserve attribution and save the complete implementation to version control.
