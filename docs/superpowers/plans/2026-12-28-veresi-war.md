# Veresi War Implementation Plan

> For agentic workers, use executing-plans to implement this plan task by task.

**Goal** — Host a continuous three-village RTS on a Mac with a desktop browser as the only client requirement. Start with local and Wi-Fi play and keep internet sharing optional and off by default.

**Architecture** — Bake geographical data into shared files. A Node host runs one authoritative simulation per room. Browser clients share the same world data between the overhead map and a third-person renderer.

**Tech stack** — ECMAScript modules, WebSockets, Canvas, Three.js, Node tests and Playwright.

---

### 1. Terrain
- [ ] In test/world.test.mjs check that the three base distances are within 20 metres of 2321, 2810 and 3780 m, the ridgeline is higher than Veresegyház, and water is impassable. Run `node --test test/world.test.mjs` before public/world.js exists.
- [ ] Use scripts/geography.mjs to project OpenStreetMap features and EU-DEM samples around 47.653, 19.301 to a 6000 m square. Store the processed data in public/data. Expose ground queries to the client and host from public/world.js.
- [ ] Re-run the world test and verify all map inputs before moving on.

### 2. Battle and network
- [ ] In test/game.test.mjs check a five-minute crossing, AI fire, formation orders, production, high-ground vision, barrage, loss of base and loss of all tanks. Run `node --test test/game.test.mjs` to see missing simulation.
- [ ] In game.mjs keep position and ownership server-side. Validate each command against the sender's village, apply inputs at fixed time steps and filter each snapshot by visibility. Run the tests and a bot match to completion.
- [ ] Test three connections, seat reservation and reconnection with test/rooms.test.mjs. Implement server.mjs with a static public directory, invitation codes, automatic bot seats and network address detection. Run `npm test` and check for zero failures.

### 3. Browser play
- [ ] In test/browser.mjs open three contexts and exercise the start, join, build, command, drive, fire and return-to-map sequence. First run should fail on the missing home screen.
- [ ] Build public/index.html, public/style.css, public/app.js and public/map.js. Draw relief, roads and units, expose the room link and show orders, queues, factory progress and victory.
- [ ] Build public/drive.js for terrain, buildings, vehicles, gun sights and battle effects. Use the same input protocol from map and tank. Run `npm run check:browser`, inspect both views and repeat at laptop size.

### 4. Local delivery
- [ ] Write Play Veresi War.command and README.md. Explain local hosting, joining from non-Mac browsers, commands, attribution and optional internet hosting.
- [ ] Run `npm test`, `npm run check:browser` and confirm local access to the actual launcher. Do not start an internet tunnel for this test.
