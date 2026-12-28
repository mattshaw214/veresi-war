# Veresi War

## What the three of you play

One to three people each command a different village in a desktop browser. Computer commanders fill the remaining seats. One Mac hosts the simulation. The host can run a local game or open an invitation link for the other homes for the duration of a session.

The whole map runs continuously. Order groups, build defenses and buy reinforcements at any time. Tanks follow orders, aim and shoot on their own. Take direct control of one to drive and aim in third person. Return to the map to hand it back to its crew. The same units, damage, cover and positions persist in both views. All three sides can join a fight, flank or strike elsewhere. No special battle phase or timer interrupts play.

## The ground

Use a 6 × 6 km square with north up, centered near 47.653° N, 19.301° E. Project all coordinates to metres at this latitude. OpenStreetMap places Veresegyház west of the other villages, Erdőkertes to the northeast and Szada to the southeast. Straight-line separations are about 2.32, 2.81 and 3.78 km respectively for Veresegyház–Erdőkertes, Veresegyház–Szada and Erdőkertes–Szada.

Use public elevation samples and actual roads, lakes, rail and woodland from this area. Show simplified buildings and emphasize the terrain, especially the lake chain and the slopes up to Margita. On a clear, straight route a standard tank at 20 m/s crosses the map in five minutes. Detours take longer. The strategic map and 3D terrain share one coordinate system.

## Winning and commanding

- Each side starts with a working factory, mobile tanks and enough supplies to make an immediate choice. A tank can occupy a neutral sector to increase income. Capturing an enemy factory requires holding its flag without opposition. A visible progress indicator gives the defenders time to react.
- A village is eliminated immediately if its factory is captured **or** all its mobile units are destroyed. A bunker or an unfinished build cannot keep it in the match. The last village standing wins.
- Veresegyház earns the most supplies. Szada gets superior spotting on the high ground. Erdőkertes can designate a warned area barrage with a cooldown. All factions can build mobile units and defensive gun emplacements.
- A player can win entirely through map orders. Direct controls use WASD, mouse aiming and firing, and a single shortcut to return to the map or take another tank.

## Delivery and checks

One server validates commands, simulates movement, vision, combat, production and victory, and shares each player's view over WebSockets. The browser renders the map and third-person view. A returning player can reclaim their seat after a brief disconnect. A host can start another match. Sessions run while the host is online.

Check distances and travel time, real elevation variation, both ways to eliminate a village, all three bonuses, autonomous combat, map-only play, switching views, and three browser seats in the same game. Include the map credits and host instructions with the build.

### Map references

[Veresegyház](https://www.openstreetmap.org/node/206359948) · [Erdőkertes](https://www.openstreetmap.org/node/206359962) · [Szada](https://www.openstreetmap.org/node/206361642) · [Veresegyház lakes](https://veresegyhaz.hu/varosunk/turizmus/idegenforgalom/tavak.html) · [Mapzen terrain](https://registry.opendata.aws/terrain-tiles/) · [OpenStreetMap data terms](https://www.openstreetmap.org/copyright)
