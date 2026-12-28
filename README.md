# Veresi War

Real-time strategy for 1–3 players set across **Veresegyház**, **Erdőkertes**, and **Szada** in Pest County, Hungary.

Command squads, capture supply sectors, build reinforcements and gun bunkers from the tactical map—or jump directly into any friendly tank in third-person 3D and hand control back to its crew whenever you want. Empty seats are filled by AI commanders.

## Quick start (macOS host)

Requires **Node.js 22+**.

- **Play solo or on the same Wi-Fi (recommended):** Double-click `Play Veresi War.command` in Finder. It starts the host on loopback (`127.0.0.1`) plus your private Wi-Fi interface, opens the game in your browser, and displays the Wi-Fi link for friends. Keep the Terminal window open while playing; press `Control-C` to stop.
- **Loopback only (single machine):**
  ```sh
  npm start
  ```
  Opens on `http://127.0.0.1:8745` (if port 8745 is busy, the server automatically picks the next free port).
- **Same Wi-Fi from Terminal:**
  ```sh
  node server.mjs --lan
  ```
  Binds only to `127.0.0.1` and your private RFC1918 Wi-Fi interface (never `0.0.0.0`).

## Playing together on the same Wi-Fi

1. On the host Mac, launch `Play Veresi War.command` (or `node server.mjs --lan`).
2. Pick your village and click **Host game**.
3. Copy the **Invite link** (`http://<wifi-ip>:8745/?room=XXXXXX`) and send it to up to two friends on the same Wi-Fi.
4. Friends open the link in any desktop browser (macOS, Windows, Linux, ChromeOS), pick an open village, and click **Join battle**.
5. Click **Start battle**. Any unclaimed village is commanded by a bot.
6. If a player reloads or briefly disconnects, they automatically reclaim their seat in the same tab (20-second grace window before a bot takes over). If the host leaves, host control transfers to a remaining player.

> **Internet play:** This build is intentionally local and same-Wi-Fi only—no public tunnel or server is started automatically. To play across different homes later, run `npm start` locally and expose port `8745` through your own tunnel or reverse proxy (such as Tailscale or Cloudflare Tunnel) only for the duration of a session.

## Villages & rules

- **Game modes:** Play **Free-for-all (1v1v1)** or **Co-op (2v1)**. In Co-op mode, the host can choose any two villages to ally against the third (2 humans vs 1 bot, 2 humans vs 1 human, or solo with an AI ally). Allies share radar/Fog of War, have no friendly fire, capture jointly without contesting each other, and win together.
- **Victory:** Last village (or allied coalition) standing wins. A village is eliminated immediately if its factory is held uncontested by an enemy for **18 seconds**, **or** all of its mobile vehicles (tanks and scouts) are destroyed.
- **Streaming economy (Total Annihilation style):** Factories stream supply continuously against your active parallel build lines. If active build draw exceeds income, reserves cover the difference; if reserves reach 0, production scales down proportionally (`income / demand`) rather than stopping.
- **Supply sectors:** The 6 neutral white sectors (Revetek, Hegyek, Öreghegy, Margita, Ivacs, Bódis-hegy) yield nothing until held uncontested for **7 seconds**; each captured sector adds **`+35/s` income**, **`+250` reserve storage**, and **`+1` parallel build line**. Capturing an enemy factory adds **`+70/s`**, **`+500` storage**, and **`+2` build lines**.
- **Veresegyház:** Higher factory production (`115/s` base income & `3` parallel build lines vs `85/s` & `2` lines).
- **Erdőkertes:** Area artillery barrage (`B`) with a 3-second warning ring and 70-second cooldown.
- **Szada:** Extended spotting range, amplified on high ground (such as the Margita and Bódis-hegy ridge).

## Controls

### Command map
- **Left-click / drag:** Select a vehicle or box-select a group (`Shift` adds to selection)
- **A:** Select all mobile vehicles
- **Right-click:** Move to location or focus-fire an enemy unit
- **H:** Hold position
- **Scroll wheel:** Zoom toward cursor
- **Middle-drag** or **Space + left-drag:** Pan map
- **R** or right-click with no units selected: Set a rally station for the active production point; left-click any controlled map point (or use the **From** menu) to produce units directly from that point
- **I** or click the **supply bar / Logistics**: Open tabbed Logistics & Intel pages (live economy breakdown, unit specs, map & points)
- **B:** Target artillery barrage (Erdőkertes)
- **Tab** or **Double-click a tank:** Take direct third-person control (or, if eliminated, enter read-only **Observer Mode** on any remaining army's tank; press **N** to cycle tanks)

### Third-person tank view
- **W / A / S / D** (or arrow keys): Drive and turn hull
- **Mouse:** Aim turret and elevation (click canvas to lock pointer)
- **Left-click** or **Space:** Fire main cannon
- **Shift** (hold) or **Right-click:** Gunner scope zoom
- **Tab** or click the **minimap**: Hand control back to crew and return to the command map

## Verification

```sh
npm test           # Simulation, navigation, terrain, AI, and WebSocket room tests
npm run check:browser  # End-to-end 3-player Playwright check + screenshots in test/results/
```

## Map & asset credits

- **Map data:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).
- **Terrain elevation:** [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), produced using Copernicus data and information funded by the European Union – EU-DEM layers.
- **Typography:** Barlow and Barlow Condensed via `@fontsource`.

## Parallel Branches (Git Worktrees)

Work on multiple branches simultaneously without switching checkouts using `./scripts/worktree.sh` (see `docs/GIT_WORKFLOW.md`):

```bash
./scripts/worktree.sh new <feature-name>   # creates feat/<feature-name> in ../veresi-war-worktrees/<feature-name>
./scripts/worktree.sh list                 # shows all active parallel worktrees
./scripts/worktree.sh merge <feature-name> # tests and merges back into game/veresi-war (+ main)
./scripts/worktree.sh remove <feature-name>
```
