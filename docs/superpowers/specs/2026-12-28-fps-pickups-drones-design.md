# FPS pickups, Star Fox bombs, and kamikaze drones

Design for `side/fps-pickups-drones`.

## Goal

Make FPS driving more playful without changing map-command play or bot tactics. Human players who take the wheel can drive over glowing pickups, store Star Fox 64-style bombs, and launch short-lived kamikaze drones. Explosion audio hits harder with a layered blast recipe.

## Human-only rule

A pickup, bomb, or drone action is legal only when all of these are true:

- The commanding village is human-controlled (`side.bot === false`).
- That village currently has `side.driving` set to a living mobile unit.
- The match is underway (`winner === null`) and the village is not eliminated (`side.out === false`).

Bots never collect, store, launch, fly, detonate, or kamikaze. The server rejects `drive`, `bomb`, `drone`, and `droneInput` commands when `side.bot === true`, `side.out === true`, or `winner !== null`. Map-commanded human crews and observers also cannot collect or use pickups. If a human leaves FPS, stored bombs and drones remain in village inventory, but they cannot be used until that player drives a tank again. If a human disconnects or a bot takes over a seat, any airborne drone is immediately recalled without a blast or refund, and bots never use leftover inventory.

Inventory belongs to the village, not to a specific tank. Switching driven tanks keeps the stored items.

## Pickups

Two kinds spawn on walkable, dry ground, away from water, building footprints, bases (at least 250 m from village factories), and other active tokens (at least 250 m apart):

- **Bomb token:** 6 on the map at match start.
- **Drone token:** 4 on the map at match start.

A driven human tank (when not flying a drone) collects a token by coming within 18 metres. Collection removes the token and increments village inventory, unless that inventory is already at cap. Caps: 3 bombs, 2 drones. A full inventory leaves the token on the ground. Drones never collect tokens.

When a token is collected, a replacement of the same kind appears after 22 seconds at a new legal location chosen from a deterministic seeded PRNG. Matches started with `seed = 0` initialize the pickup RNG with a non-zero default seed (while explicit non-zero seeds remain fully deterministic for tests).

Tokens are included in each player's snapshot only if that player can see the token's position under the existing fog rules (from friendly/allied units, points, or an airborne friendly/allied drone). Driving in FPS does not bypass fog of war. FPS rendering draws visible tokens as hovering, spinning markers; the command map shows a small marker only for visible tokens.

Bots path through token locations with no effect.

## Star Fox bombs

Press **F** while driving a tank in FPS (and not flying a drone) to detonate one stored bomb. If inventory is empty, a drone is airborne, or the 4-second bomb cooldown is active, the command is silently ignored.

The blast is centered on the driven tank:

- Radius: 90 metres.
- Damage: 95 at the center, falling linearly to 35 at the rim.
- Cooldown: 4 seconds between bomb detonations.
- Affects enemy mobile units and gun bunkers (`isEnemy(team, v.team)`). Allied units (including co-op allies and the detonating tank) take no damage.
- Damages buildings in the radius using `blastArea` (house damage 65 at center, crater radius 12 m, depth 1.9 m) and emits a `boom` effect.

The tank remains in FPS after the blast. Unused bombs persist if the player returns to the map.

## Kamikaze drones

Press **G** while driving in FPS to launch one stored drone (or recall if already airborne). If inventory is empty when not flying, the command is silently ignored.

On launch:

- Inventory decreases by 1.
- `side.input` is cleared and the parked tank's speed is immediately set to 0.
- The drone appears 8 metres above the tank, inheriting the tank's turret yaw and `pitch = 0`.
- The camera switches to the drone; while airborne, `{type:'input'}` and `{type:'bomb'}` commands are ignored.
- The tank stays parked at its last position, holds fire (no autonomous shooting), keeps its current HP, and can still be shot or captured against.
- Other crews treat the parked tank as a normal unit.

Flight:

- `W`/`S` (Up/Down) control forward/reverse thrust (`throttle` in `[-1, 1]`), `A`/`D` (Left/Right) control horizontal strafe (`strafe` in `[-1, 1]`), and mouse aims `yaw` and `pitch` (clamped to `[-1.05, 0.75]` rad, positive = nose up).
- Horizontal speed: up to 38 m/s; vertical climb/dive: `throttle * 38 * sin(pitch)`. If no `droneInput` arrives for 0.45 s, throttle and strafe decay to 0 (hover).
- The drone ignores ground walkability and can fly over water and roofs.
- Horizontal coordinates are clamped to `[4, SIZE - 4]`; altitude is clamped between 4 metres and 90 metres above local terrain.
- The drone provides local spotting within 260 m around its position for the owning village (and co-op allies) so enemies in front of the drone can be seen; other villages spot an airborne drone using fog rules with the drone's actual altitude.
- Flight lasts at most 16 seconds.

Kamikaze:

- Detonation uses **3D** collision: the drone explodes if its 3D position comes within 7 metres of an enemy unit or gun bunker (using unit center `height(u.x, u.z) + 2`), or enters an intact building's horizontal footprint (+2 m) while `drone.y <= height(x, z) + roofH`.
- Flying over roofs (`drone.y > roofY`), passing near allied units or own tank, touching the 4 m altitude floor clamp, or passing over pickup tokens does not detonate or collect.
- Explosion radius: 28 metres. Damage: 70 at the center, falling linearly to 25 at the rim.
- Same friend/foe (`isEnemy`) and building rules as the bomb, at the smaller scale (`blastArea` house damage 40, crater radius 6.5 m, depth 1.2 m, plus `boom` effect).
- After the blast, control snaps back to the parked tank if it is still alive.

Recall and timeout:

- **G** or **Tab** while flying sends `{type:'drone'}` (recall) with no explosion and returns the camera to the parked tank.
- Sending `{type:'drive', id: ...}` (including `{id: null}` on disconnect or clicking the radar/map) while flying immediately cancels the airborne drone with no explosion and no refund before applying the drive change.
- When the 16-second timer ends, the drone fizzles with no explosion and returns the camera to the parked tank.
- Recalled or timed-out drones are not refunded.

If the parked tank is destroyed or the village is eliminated while the drone is airborne, the drone is immediately lost with no explosion, elimination is checked as usual, and the player leaves FPS.

Only one drone per village may be airborne at a time.

## Sound

Keep Web Audio synthesis; do not add sample files.

Upgrade the `boom` and `hit` recipes to a 4-layer blast:

1. Short high crack transient.
2. Mid-band body with a downward low-pass sweep.
3. Sub-bass pitch drop.
4. Debris / rumble tail.

Distance attenuation and the existing close-up boost stay, using the airborne drone's position as audio focus while flying. Bomb detonations and drone kamikaze hits emit `boom`. Pickup collection plays a short bright chime distinct from the victory chime, triggered client-side when the player's own `bombs` or `droneAmmo` count increases between snapshots (never leaked over fog to other players).

## Networking and snapshots

New client commands, all validated on the server (`!side.bot && !side.out && winner === null`):

- `{type:'bomb'}`
- `{type:'drone'}` (launches when driving and not flying; recalls when flying)
- `{type:'droneInput', aim, pitch, throttle, strafe}` (all finite numbers; `throttle`/`strafe` clamped to `[-1, 1]`, `pitch` clamped to `[-1.05, 0.75]`)

`server.mjs` suppresses `'Order unavailable.'` error toasts for `droneInput` (matching `input`), and ignores stale/empty `bomb`/`drone` commands silently.

Pickup collection is automatic during the simulation tick; it is not a client command.

Each snapshot includes:

- `pickups`: visible pickup tokens `[{id, kind, x, z}]` (fog-filtered).
- `bombs`: receiving village's stored bomb count.
- `bombCooldown`: remaining bomb cooldown seconds.
- `droneAmmo`: receiving village's stored drone count.
- `drones`: array of visible airborne drones `[{team, x, y, z, yaw, pitch, left?}]` (always includes own and co-op ally's airborne drone; includes enemy drones only when spotted under fog rules; `left` included only for the owning village).
- `driving` remains the parked tank id while a drone is airborne, plus `flying: true` so the client switches cameras.

Other villages see an airborne drone only if fog rules would reveal it. They always hear and see the explosion if they can see the blast point or a nearby unit.

## Client

- FPS HUD shows bomb and drone counts, plus **F** / **G** hints (and bomb cooldown when active).
- While flying, the drive help text switches to drone controls, the tank reticle and ballistic drop line are hidden, `#return` shows **Recall drone [Tab]**, and `#radar` centers on the airborne drone while keeping a marker on the parked tank.
- `drive.js` renders pickup markers, airborne drone bodies, and a chase camera for the drone; `buildInterpolatedState()` smoothly interpolates airborne drones between 10 Hz snapshots.
- Explosion sounds use the upgraded 4-layer recipe.

## Testing

Add simulation and server tests covering:

- A human FPS tank collects a bomb and a drone; a bot tank driving over the same tokens does not.
- A map-commanded human tank and eliminated observers do not collect or use pickups.
- **F** detonates a stored bomb, damages enemies in radius, enforces the 4 s cooldown, and does not damage the detonating tank or co-op allies.
- **G** launches a drone, flight input moves it (with 3D over-roof pass-through vs. building-wall impact and map/altitude clamping), kamikaze damages enemies without harming co-op allies, and control returns to the tank.
- Recall, `{type:'drive', id:null}`, tank switching, bot takeover, and 16 s timeout end flight without a blast and without refunding.
- Destroying the parked tank while flying loses the drone.
- `input` and `bomb` are ignored while flying; malformed `droneInput` is rejected; `server.mjs` emits no error toast on stale `droneInput` or empty `bomb`/`drone`.
- Caps, respawn timing, `seed = 0` distinct spawns, and fog-of-war filtering on pickups and drones all hold.

Existing `npm test` coverage must stay green.

## Out of scope

- Bot use of pickups, bombs, or drones.
- Drone guns or scout-only drones.
- Command-map detonation.
- Internet hosting.
