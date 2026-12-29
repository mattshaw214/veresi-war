import test from 'node:test'
import assert from 'node:assert/strict'
import {Game,spotting} from '../game.mjs'
import {BASES,SIZE,terrain,distance,walkable,lineOfSight,surfaceHeight,height} from '../public/world.js'
import {TYPES,PICKUP,BOMB,DRONE,validLoadout} from '../public/rules.js'
import {pathTo,clear} from '../navigation.mjs'
const play=(g,t)=>{for(let i=0;i<Math.round(t*20);i++)g.tick(.05)}
const own=(g,s)=>g.units.filter(u=>u.team===s&&u.kind!=='gun')
const place=(u,x,z)=>Object.assign(u,{x,z,path:[]})

test('crossing and ground navigation',()=>{
  assert.equal(6000/TYPES.tank.speed,300)
  for(const a of BASES)for(const b of BASES)if(a!==b){
    const path=pathTo(a,b)
    assert.ok(distance(path.at(-1),b)<15)
    let p=a
    for(const n of path){assert.ok(clear(p,n));p=n}
  }
})
test('continuous orders, private resources, production, steering and return',()=>{
  const g=new Game(),units=own(g,0),u=units[0],x=u.x,z=u.z
  const n=units.length
  assert.ok(!g.command(1,{type:'drive',id:u.id}))
  assert.ok(g.command(0,{type:'order',ids:units.map(u=>u.id),x:3000,z:2400}))
  assert.ok(units.every(u=>u.path.length))
  assert.ok(g.command(0,{type:'build',kind:'tank'}))
  assert.ok(!g.command(0,{type:'build',kind:'unknown'}))
  play(g,TYPES.tank.seconds+1)
  assert.ok(Math.hypot(u.x-x,u.z-z)>200)
  assert.equal(own(g,0).length,n+1)
  assert.ok(g.command(0,{type:'drive',id:u.id}))
  assert.ok(g.command(0,{type:'input',throttle:1,turn:0,aim:1,fire:true}))
  play(g,.2)
  assert.ok(u.reload>0)
  assert.equal(g.snapshot(0).driving,u.id)
  g.command(0,{type:'drive',id:null})
  assert.equal(g.snapshot(0).driving,null)
  assert.equal(g.snapshot(1).units.some(v=>v.team===0),false)
  assert.ok(g.sides[0].income>g.sides[1].income)
})
test('Szada spots farther from high ground, Erdőkertes has warned area damage and cooldown',()=>{
  const g=new Game()
  const a=own(g,2)[0],b=own(g,2)[1]
  assert.ok(spotting({...a,team:2,x:5210,z:3922})>spotting({...a,team:0,x:5210,z:3922}))
  place(a,3560,1360);place(b,3590,1350)
  assert.ok(!g.command(0,{type:'barrage',x:a.x,z:a.z}))
  assert.ok(g.command(1,{type:'barrage',x:a.x,z:a.z}))
  assert.ok(!g.command(1,{type:'barrage',x:a.x,z:a.z}))
  assert.equal(a.hp,a.maxHp)
  assert.ok(g.effects.some(e=>e.type==='warning'))
  play(g,4)
  assert.ok(a.hp<a.maxHp&&b.hp<b.maxHp)
})
test('destroying last mobile unit eliminates side regardless of defenses or queue',()=>{
  const g=new Game()
  g.command(1,{type:'build',kind:'tank'})
  for(const u of own(g,1))u.hp=0
  play(g,1)
  assert.equal(g.sides[1].out,true)
  assert.equal(g.winner,null)
  for(const u of own(g,2))u.hp=0
  play(g,1)
  assert.equal(g.winner,0)
})
test('an occupied factory falls while enemy tanks are away and map crews shoot on their own',()=>{
  const g=new Game(),[v,e]=BASES
  const u=own(g,0)[0]
  for(const enemy of g.units.filter(t=>t.team===1))place(enemy,5400,1000)
  place(u,e.x,e.z)
  play(g,25)
  assert.equal(g.sides[1].out,true)
  const hostile=own(g,2)[0]
  place(hostile,v.x,v.z)
  play(g,5)
  assert.ok(hostile.hp<hostile.maxHp)
})
test('buildable fixed gun and map order ignored if location or sender is invalid',()=>{
  const g=new Game(),v=BASES[0]
  assert.ok(!g.command(0,{type:'build',kind:'gun',x:10,z:10}))
  assert.ok(!g.command(1,{type:'order',ids:[own(g,0)[0].id],x:1000,z:3000}))
  assert.ok(!g.command(1,{type:'order',ids:[own(g,1)[0].id],x:null,z:3000}))
  assert.ok(walkable(v.x+60,v.z+50))
  assert.ok(g.command(0,{type:'build',kind:'gun',x:v.x+60,z:v.z+50}))
  play(g,TYPES.gun.seconds+1)
  assert.ok(g.units.some(u=>u.kind==='gun'&&u.x===v.x+60))
})
test('Total Annihilation streaming economy drains reserves, slows on stall, and grows from neutral points',()=>{
  const g=new Game()
  // Team 1 starts with 85/s income, 1000/1500 reserves, 2 parallel build lines
  const s=g.sides[1]
  assert.equal(s.income,85)
  assert.equal(s.storage,1500)
  assert.equal(s.capacity,2)
  // Queue 2 heavy tanks (2 * 80/s = 160/s demand > 85/s income -> net -75/s draining reserves)
  assert.ok(g.command(1,{type:'build',kind:'heavy'}))
  assert.ok(g.command(1,{type:'build',kind:'heavy'}))
  const before=s.cash
  play(g,4)
  assert.equal(s.efficiency,1)
  assert.ok(s.cash<before-250,'reserves drain when demand exceeds income')
  // Empty reserves and verify production scales proportionally to income/demand instead of freezing
  s.cash=0
  play(g,1)
  assert.ok(s.efficiency>0.5&&s.efficiency<0.56,`expected ~85/160 efficiency, got ${s.efficiency}`)
  assert.equal(s.cash,0)
  // Capturing a neutral white sector adds +35/s income, +250 storage, and +1 parallel build line
  const sector=g.points[3]
  assert.equal(sector.owner,-1)
  place(own(g,1)[0],sector.x,sector.z)
  play(g,8)
  assert.equal(sector.owner,1)
  assert.equal(s.income,120)
  assert.equal(s.storage,1750)
  assert.equal(s.capacity,3)
})
test('FPS tank shots demolish buildings into passable rubble and deform terrain with craters',()=>{
  const g=new Game()
  const u=own(g,0)[0]
  // Find a village house near Veresegyház
  const hIdx=terrain.houses.findIndex(([x,z,,kind=0])=>kind<6&&Math.hypot(x-u.x,z-u.z)<420&&walkable(x-38,z))
  assert.ok(hIdx>=0)
  const [hx,hz]=terrain.houses[hIdx]
  place(u,hx-38,hz)
  const aim=Math.atan2(hx-u.x,hz-u.z)
  u.yaw=aim;u.turret=aim
  assert.equal(walkable(hx,hz,g.ruined),false)
  assert.equal(lineOfSight({x:hx-38,z:hz},{x:hx+38,z:hz},0,g.ruined),false)
  // Drive & fire directly at the house
  assert.ok(g.command(0,{type:'drive',id:u.id}))
  assert.ok(g.command(0,{type:'input',aim,pitch:-0.02,turn:0,throttle:0,fire:true}))
  play(g,0.2)
  assert.ok(g.ruined.has(hIdx),'house should be demolished by direct cannon shell')
  assert.ok(g.effects.some(e=>e.type==='collapse'),'collapse debris effect emitted')
  assert.ok(g.craters.length>=1,'terrain crater created')
  assert.ok(surfaceHeight(g.craters[0].x,g.craters[0].z,g.craters)<height(g.craters[0].x,g.craters[0].z),'crater depresses surface height')
  assert.equal(walkable(hx,hz,g.ruined),true,'ruined house becomes passable rubble')
  assert.equal(lineOfSight({x:hx-38,z:hz},{x:hx+38,z:hz},0,g.ruined),true,'destroyed house no longer blocks LOS')
})
test('controlled points can spawn units with rally stations, and eliminated players are strictly read-only observers',()=>{
  const g=new Game()
  const sector=g.points[4] // Hegyek
  assert.equal(g.command(0,{type:'spawnPoint',point:4}),false,'cannot select unowned sector')
  // Capture Hegyek for Veresegyház
  place(own(g,0)[0],sector.x,sector.z)
  play(g,8)
  assert.equal(sector.owner,0)
  assert.ok(g.command(0,{type:'spawnPoint',point:4}))
  assert.ok(g.command(0,{type:'rally',point:4,x:sector.x+320,z:sector.z-160}))
  const beforeIds=new Set(own(g,0).map(u=>u.id))
  assert.ok(g.command(0,{type:'build',kind:'scout',point:4}))
  play(g,10.5)
  const spawned=own(g,0).find(u=>!beforeIds.has(u.id))
  assert.ok(spawned,'scout spawned from captured controlled point')
  assert.ok(distance(spawned,sector)<160,'spawned near the controlled sector rather than home base')
  assert.ok(spawned.goal&&distance(spawned.goal,{x:sector.x+320,z:sector.z-160})<40,'auto-routed to rally station')

  // Eliminate team 0 and verify observer snapshot sees other armies but all control commands are rejected
  for(const u of own(g,0))u.hp=0
  play(g,0.5)
  assert.equal(g.sides[0].out,true)
  const obsSnap=g.snapshot(0)
  assert.ok(obsSnap.units.some(u=>u.team===1)&&obsSnap.units.some(u=>u.team===2),'eliminated player observes all remaining armies')
  const foe=own(g,1)[0]
  assert.equal(g.command(0,{type:'drive',id:foe.id}),false)
  assert.equal(g.command(0,{type:'order',ids:[foe.id],x:3000,z:3000}),false)
  assert.equal(g.command(0,{type:'build',kind:'tank'}),false)
})
test('2v1 co-op mode shares vision, prevents friendly fire, protects allied bases, and awards joint victory',()=>{
  const g=new Game([],0,[0,0,1]) // Veresegyház + Erdőkertes vs Szada
  const vTank=own(g,0)[0], eTank=own(g,1)[0]
  // Shared vision across the map
  assert.ok(g.snapshot(0).units.some(u=>u.team===1),'ally units are visible across the map')
  // No friendly fire when adjacent or under allied barrage
  place(eTank,BASES[0].x,BASES[0].z)
  place(vTank,BASES[0].x+40,BASES[0].z)
  const vHp=vTank.hp, eHp=eTank.hp
  assert.ok(g.command(1,{type:'barrage',x:vTank.x,z:vTank.z}))
  play(g,6)
  assert.equal(vTank.hp,vHp,'allied barrage and tanks never damage ally')
  assert.equal(eTank.hp,eHp,'ally never shoots back')
  assert.equal(g.points[0].progress,0,'ally never captures allied factory')
  // Eliminating solo opponent (Szada) wins immediately for the 2-village coalition
  for(const u of own(g,2))u.hp=0
  play(g,0.5)
  assert.equal(g.sides[2].out,true)
  assert.equal(g.winnerGroup,0)
  assert.ok(g.winner===0||g.winner===1)
})
test('bots respect fog of war, form waves, and finish a three-way match',()=>{
  const g=new Game([0,1,2],3)
  // At match start Erdőkertes cannot see any enemies, so it must not fire barrage blindly
  g.think(g.sides[1])
  assert.equal(g.sides[1].barrage,0)
  assert.equal(g.effects.some(e=>e.type==='warning'),false)
  while(g.winner===null&&g.time<1800)g.tick(.25)
  assert.ok(g.winner===0||g.winner===1||g.winner===2)
})

test('FPS pickups spawn distinctly on seed=0, enforce human-only + fog + caps + 22s respawn',()=>{
  const g=new Game([1],0,[0,1,2]) // team 0 human, team 1 bot, team 2 human
  assert.equal(g.pickups.filter(p=>p.kind==='bomb').length,PICKUP.bombCount)
  assert.equal(g.pickups.filter(p=>p.kind==='drone').length,PICKUP.droneCount)
  // All tokens walkable, away from bases, and mutually distinct even with seed=0
  for(let i=0;i<g.pickups.length;i++){
    const p=g.pickups[i]
    assert.ok(walkable(p.x,p.z),'pickup on walkable ground')
    for(const b of BASES)assert.ok(distance(p,b)>=PICKUP.baseClearance,'pickup clear of bases')
    for(let j=i+1;j<g.pickups.length;j++){
      assert.ok(distance(p,g.pickups[j])>=100,'pickups are distinct positions')
    }
  }

  const bombTok=g.pickups.find(p=>p.kind==='bomb')
  const droneTok=g.pickups.find(p=>p.kind==='drone')
  const hTank=own(g,0)[0]
  const botTank=own(g,1)[0]

  // Fog filtering: driving a human tank far from a token must NOT reveal tokens in fog
  const farTok=g.pickups.find(p=>distance(p,BASES[0])>1500)
  assert.ok(farTok)
  assert.ok(g.command(0,{type:'drive',id:hTank.id}))
  assert.equal(g.snapshot(0).pickups.some(p=>p.id===farTok.id),false,'driving does not bypass fog for pickups')

  // Bot tank driving over token does NOT collect and cannot call drive/bomb/drone
  place(botTank,bombTok.x,bombTok.z)
  play(g,0.2)
  assert.equal(g.sides[1].bombs,0,'bot does not collect pickups')
  assert.equal(g.command(1,{type:'drive',id:botTank.id}),false,'bot cannot drive')

  // Map-commanded human tank (driving=null) does NOT collect
  assert.ok(g.command(0,{type:'drive',id:null}))
  place(hTank,bombTok.x,bombTok.z)
  play(g,0.2)
  assert.equal(g.sides[0].bombs,0,'map-commanded human tank does not collect')

  // Driven human FPS tank collects bomb and drone tokens
  assert.ok(g.command(0,{type:'drive',id:hTank.id}))
  play(g,0.1)
  assert.equal(g.sides[0].bombs,1,'driven human tank collects bomb')
  assert.equal(g.pickups.some(p=>p.id===bombTok.id),false,'collected token removed')

  place(hTank,droneTok.x,droneTok.z)
  play(g,0.1)
  assert.equal(g.sides[0].droneAmmo,1,'driven human tank collects drone')

  // Inventory persists across switching tanks & leaving FPS, but caps leave tokens on ground
  g.sides[0].bombs=BOMB.cap
  const anotherBomb=g.pickups.find(p=>p.kind==='bomb')
  place(hTank,anotherBomb.x,anotherBomb.z)
  play(g,0.1)
  assert.equal(g.sides[0].bombs,BOMB.cap)
  assert.ok(g.pickups.some(p=>p.id===anotherBomb.id),'full inventory leaves token on ground')

  // Respawn timing: after 21s still missing, after 22.5s replaced
  play(g,20.8)
  assert.equal(g.pickups.filter(p=>p.kind==='bomb').length,PICKUP.bombCount-1)
  play(g,1.5)
  assert.equal(g.pickups.filter(p=>p.kind==='bomb').length,PICKUP.bombCount,'bomb token respawns after 22s')
  assert.equal(g.pickups.filter(p=>p.kind==='drone').length,PICKUP.droneCount,'drone token respawns after 22s')

  // Eliminated observer cannot use stored bombs or drones
  for(const u of own(g,0))u.hp=0
  play(g,0.1)
  assert.equal(g.sides[0].out,true)
  assert.equal(g.command(0,{type:'bomb'}),false)
  assert.equal(g.command(0,{type:'drone'}),false)
})

test('Star Fox bomb damages enemies and buildings, enforces cooldown, and spares self and co-op allies',()=>{
  const g=new Game([],11,[0,0,1]) // 0 + 1 allied vs 2
  const driver=own(g,0)[0]
  const ally=own(g,1)[0]
  const enemy=own(g,2)[0]
  const enemyHeavy=g.spawn(2,'heavy',3000,3000)

  place(driver,3000,3000)
  place(ally,3030,3000)
  place(enemy,3040,3000)
  place(enemyHeavy,3085,3000) // inside 90m radius
  const combat=u=>u.hp+(u.shield||0)
  const selfHp=driver.hp, allyHp=ally.hp, enemyHp=enemy.hp, heavyHp=enemyHeavy.hp
  const enemyCombat=combat(enemy), heavyCombat=combat(enemyHeavy)

  assert.ok(g.command(0,{type:'drive',id:driver.id}))
  g.sides[0].bombs=2
  assert.ok(g.command(0,{type:'bomb'}))
  assert.equal(g.sides[0].bombs,1)
  assert.equal(driver.hp,selfHp,'detonating tank takes no damage')
  assert.equal(ally.hp,allyHp,'co-op ally takes no damage')
  assert.ok(combat(enemy)<enemyCombat,'enemy inside blast takes heavy damage')
  assert.ok(combat(enemyHeavy)<heavyCombat,'enemy near rim takes falloff damage')
  assert.ok(enemyCombat-combat(enemy)>heavyCombat-combat(enemyHeavy),'damage falls off with distance')
  assert.ok(g.effects.some(e=>e.type==='boom'&&e.team===0),'emits boom effect')
  assert.ok(g.craters.length>0,'adds blast crater')

  // Cooldown prevents instant multi-bomb spam
  assert.equal(g.command(0,{type:'bomb'}),false,'bomb rejected during cooldown')
  play(g,BOMB.cooldown+0.1)
  assert.ok(g.command(0,{type:'bomb'}),'bomb allowed again after cooldown')
})

test('kamikaze drone 3D flight, over-roof clearance, kamikaze blast, recall, timeout, and lifecycle safety',()=>{
  const g=new Game([],19,[0,0,1]) // 0 + 1 allied vs 2
  const driver=own(g,0)[0]
  const otherTank=own(g,0)[1]
  const ally=own(g,1)[0]
  const enemy=own(g,2)[0]

  place(driver,3000,3000)
  driver.speed=18
  assert.ok(g.command(0,{type:'drive',id:driver.id}))
  g.sides[0].bombs=2
  g.sides[0].droneAmmo=2

  // Launch drone -> zeroes parked tank speed, blocks tank input and bomb, ally sees drone
  assert.ok(g.command(0,{type:'drone'}))
  assert.equal(g.sides[0].droneAmmo,1)
  assert.equal(driver.speed,0,'parked tank stops immediately on drone launch')
  assert.equal(g.command(0,{type:'input',aim:0,pitch:0,turn:0,throttle:1,fire:true}),false,'tank input rejected while flying')
  assert.equal(g.command(0,{type:'bomb'}),false,'bomb rejected while flying')
  const ownSnap=g.snapshot(0)
  const allySnap=g.snapshot(1)
  assert.equal(ownSnap.flying,true)
  assert.equal(ownSnap.driving,driver.id)
  assert.ok(ownSnap.drones.some(d=>d.team===0&&d.left>0),'owner sees own drone with timer')
  assert.ok(allySnap.drones.some(d=>d.team===0&&d.left===undefined),'co-op ally sees partner drone without private timer')
  assert.equal(g.command(1,{type:'droneInput',aim:0,pitch:0,throttle:1,strafe:0}),false,'ally cannot steer partner drone')

  // Malformed droneInput rejected
  assert.equal(g.command(0,{type:'droneInput',aim:NaN,pitch:0,throttle:1,strafe:0}),false)

  // 3D flight input moves, strafes, dives, and clamps to altitude & map bounds
  const startX=g.sides[0].drone.x, startZ=g.sides[0].drone.z, startY=g.sides[0].drone.y
  assert.ok(g.command(0,{type:'droneInput',aim:0,pitch:0.5,throttle:1,strafe:0}))
  play(g,0.3)
  assert.ok(g.sides[0].drone.z>startZ+8,'forward throttle moves drone forward')
  assert.ok(g.sides[0].drone.y>startY+2,'positive pitch climbs drone')
  g.sides[0].drone.x=SIZE-2; g.sides[0].drone.y=height(SIZE-4,3000)+200
  play(g,0.05)
  assert.ok(g.sides[0].drone.x<=SIZE-4,'drone x clamped to map boundary')
  assert.ok(g.sides[0].drone.y<=height(g.sides[0].drone.x,g.sides[0].drone.z)+DRONE.maxAlt+0.01,'drone altitude clamped to maxAlt')

  // 3D over-roof pass-through vs building-wall collision
  const houseIdx=terrain.houses.findIndex(([hx,hz])=>hx>500&&hx<5500&&hz>500&&hz<5500)
  const [hx,hz]=terrain.houses[houseIdx]
  g.sides[0].drone.x=hx; g.sides[0].drone.z=hz; g.sides[0].drone.y=height(hx,hz)+45
  play(g,0.15)
  assert.ok(g.sides[0].drone,'drone flying high over an intact building roof does NOT detonate')

  // Flying into an enemy unit detonates in 3D, damages enemy, spares ally, and snaps back to tank
  place(enemy,2600,2600)
  place(ally,2612,2600)
  const eHp=enemy.hp, aHp=ally.hp
  g.sides[0].drone.x=2600; g.sides[0].drone.z=2595; g.sides[0].drone.y=height(2600,2600)+3
  play(g,0.05)
  assert.equal(g.sides[0].drone,null,'kamikaze ends drone flight')
  assert.equal(g.sides[0].driving,driver.id,'control returns to parked tank')
  assert.ok(enemy.hp<eHp,'kamikaze damages enemy')
  assert.equal(ally.hp,aHp,'kamikaze does not damage co-op ally')

  // Flying into an intact building wall (y <= roofY) detonates and damages the building
  g.sides[0].droneAmmo=2
  assert.ok(g.command(0,{type:'drone'}))
  g.sides[0].drone.x=hx; g.sides[0].drone.z=hz; g.sides[0].drone.y=height(hx,hz)+4
  play(g,0.05)
  assert.equal(g.sides[0].drone,null,'flying into intact building below roof height detonates')
  assert.ok(g.ruined.has(houseIdx)||g.houseDamage.has(houseIdx),'drone impact damages building')

  // Recall via drone command -> no explosion, no refund
  assert.ok(g.command(0,{type:'drone'}))
  assert.equal(g.sides[0].droneAmmo,0)
  const boomCount=g.effects.filter(e=>e.type==='boom').length
  assert.ok(g.command(0,{type:'drone'}),'second drone command recalls airborne drone')
  assert.equal(g.sides[0].drone,null)
  assert.equal(g.sides[0].droneAmmo,0,'recall does not refund drone')
  assert.equal(g.effects.filter(e=>e.type==='boom').length,boomCount,'recall produces no blast')

  // Timeout after 16s -> no blast, no refund, returns to tank
  g.sides[0].droneAmmo=2
  assert.ok(g.command(0,{type:'drone'}))
  play(g,DRONE.duration+0.2)
  assert.equal(g.sides[0].drone,null,'drone times out after 16s')
  assert.equal(g.sides[0].driving,driver.id,'returns to parked tank on timeout')

  // Switching tanks via drive cancels active drone cleanly
  assert.ok(g.command(0,{type:'drone'}))
  assert.ok(g.command(0,{type:'drive',id:otherTank.id}))
  assert.equal(g.sides[0].drone,null,'switching driven tank cancels airborne drone')

  // Destroying parked tank while flying drops drone and leaves FPS
  g.sides[0].droneAmmo=1
  assert.ok(g.command(0,{type:'drone'}))
  otherTank.hp=0
  play(g,0.1)
  assert.equal(g.sides[0].drone,null,'losing parked tank destroys drone')
  assert.equal(g.sides[0].driving,null,'losing parked tank exits FPS')

  // Bot takeover cancels any active drone & clears driving
  const survivor=own(g,0)[0]
  assert.ok(g.command(0,{type:'drive',id:survivor.id}))
  g.sides[0].droneAmmo=1
  assert.ok(g.command(0,{type:'drone'}))
  g.sides[0].bot=true
  play(g,0.05)
  assert.equal(g.sides[0].drone,null,'bot takeover drops active drone')
  assert.equal(g.sides[0].driving,null,'bot takeover clears driving')
})

test('custom army loadouts restrict production and Vietnam Gunship flies over water with twin weapons',()=>{
  // Validation: must have 1..4 unique vehicles and at least one ground mobile unit
  assert.equal(validLoadout(['tank','scout','heavy','heli']),true)
  assert.equal(validLoadout(['heli','gun']),false,'requires at least one ground mobile unit to capture')
  assert.equal(validLoadout(['tank','scout','heavy','gun','heli']),false,'cannot exceed 4 loadout slots')
  assert.equal(validLoadout(['tank','tank']),false,'rejects duplicates')

  const g=new Game([],7,[0,1,2],[['tank','scout','heli'],null,null])
  assert.deepEqual(g.snapshot(0).loadout,['tank','scout','heli'])
  // Starting force includes a Vietnam Gunship when heli is in loadout
  const heli=own(g,0).find(u=>u.kind==='heli')
  assert.ok(heli,'army with heli loadout starts with a Vietnam Gunship')
  assert.equal(heli.alt,TYPES.heli.cruiseAlt)

  // Loadout & unit-cap enforcement: Gunship is capped at 1 per army; units outside loadout rejected
  assert.equal(g.command(0,{type:'build',kind:'heli'}),false,'cannot exceed 1 Vietnam Gunship per army')
  assert.equal(g.command(0,{type:'build',kind:'heavy'}),false,'unit outside loadout cannot be built')
  assert.equal(g.command(0,{type:'build',kind:'gun',x:BASES[0].x+80,z:BASES[0].z}),false,'bunker outside loadout cannot be built')

  // Airborne RTS movement flies directly across impassable lake water without ground A*
  const lake=[1920,2750]
  assert.ok(g.command(0,{type:'order',ids:[heli.id],x:lake[0],z:lake[1]}))
  assert.equal(heli.path.length,1,'helicopter plots direct air waypoint')

  // Airborne units do NOT capture neutral points
  const neutral=g.points[3]
  place(heli,neutral.x,neutral.z)
  play(g,2)
  assert.equal(neutral.progress,0,'airborne helicopter cannot capture ground sectors')

  // FPS helicopter piloting: flies, climbs/descends, fires chin MG & twin missile pods
  const foe=own(g,1)[0]
  place(heli,3000,3000)
  place(foe,3000,3180)
  const combat=u=>u.hp+(u.shield||0)
  const foeHpBefore=combat(foe)
  assert.ok(g.command(0,{type:'drive',id:heli.id}))
  assert.ok(g.command(0,{type:'input',aim:0,pitch:-0.075,turn:0,throttle:1,strafe:0.5,climb:1,fire:true,altFire:true}))
  play(g,0.2)
  assert.ok(heli.z>3004,'helicopter flies forward in FPS')
  assert.ok(heli.alt>TYPES.heli.cruiseAlt,'climb input raises helicopter altitude')
  assert.ok(combat(foe)<foeHpBefore,'chin MG and twin missile pods damage enemy target')
  assert.ok(g.effects.some(e=>e.type==='mg'&&e.team===0),'emits chin machine gun effect')
  assert.ok(g.effects.some(e=>e.type==='rocket'&&e.team===0),'emits twin missile pod rocket effect')
  assert.ok(heli.altReload>0,'twin missile pod enters cooldown after salvo')
})

test('Dragon Bunny has low HP, high speed, limited flutter flight, bazooka, and close-range fire breath',()=>{
  const g=new Game([],13,[0,1,2],[['tank','scout','heli','dragonbunny'],null,null])
  const db=own(g,0).find(u=>u.kind==='dragonbunny')
  assert.ok(db,'army with dragonbunny loadout spawns a Dragon Bunny')
  assert.equal(g.command(0,{type:'build',kind:'dragonbunny'}),false,'cannot exceed 1 Dragon Bunny per army')
  assert.ok(db.maxHp<TYPES.scout.hp,'Dragon Bunny has lower HP than Scout')
  assert.ok(TYPES.dragonbunny.speed>TYPES.heli.speed,'Dragon Bunny is the fastest unit')

  // Limited flutter flight: climbs with E, clamps at maxAlt (26m), gently glides back down
  place(db,3000,3000)
  assert.ok(g.command(0,{type:'drive',id:db.id}))
  for(let i=0;i<60;i++){
    g.command(0,{type:'input',aim:0,pitch:0,turn:0,throttle:1,strafe:0,climb:1,fire:false,altFire:false})
    g.tick(.05)
  }
  assert.ok(db.alt>15&&db.alt<=TYPES.dragonbunny.maxAlt,'Dragon Bunny flutters up and caps at maxAlt')
  const peakAlt=db.alt
  play(g,1.2)
  assert.ok(db.alt<peakAlt,'Dragon Bunny gently glides back down when not boosting')

  // Bazooka damages enemy at range with explosive splash; fire breath scorches close enemies
  const farFoe=own(g,1)[0]
  const closeFoe=own(g,1)[1]
  place(db,3000,3000); db.alt=0
  place(farFoe,3000,3220)
  place(closeFoe,3000,3055)
  const combat=u=>u.hp+(u.shield||0)
  const farHp=combat(farFoe), closeHp=combat(closeFoe)
  assert.ok(g.command(0,{type:'input',aim:0,pitch:0,turn:0,throttle:0,strafe:0,climb:0,fire:true,altFire:true}))
  play(g,0.2)
  assert.ok(g.effects.some(e=>e.type==='rocket'&&e.team===0),'fires bazooka rocket')
  assert.ok(g.effects.some(e=>e.type==='flame'&&e.team===0),'breathes close-range dragon fire')
  assert.ok(combat(closeFoe)<closeHp,'fire breath scorches very close enemy')

  // Autonomous RTS mode also automatically breathes fire when enemy is very close
  assert.ok(g.command(0,{type:'drive',id:null}))
  place(closeFoe,3000,3045)
  const hpBeforeAuto=combat(closeFoe)
  play(g,0.6)
  assert.ok(combat(closeFoe)<hpBeforeAuto,'autonomous Dragon Bunny breathes fire on close enemies')
})

test('medium and heavy tanks spawn with shields, scouts and bunkers do not',()=>{
  const g=new Game()
  const medium=g.units.find(u=>u.kind==='tank')
  const scout=g.units.find(u=>u.kind==='scout')
  const heavy=g.spawn(0,'heavy',BASES[0].x+40,BASES[0].z)
  const gun=g.spawn(0,'gun',BASES[0].x+80,BASES[0].z)
  assert.equal(medium.maxShield,45)
  assert.equal(medium.shield,45)
  assert.equal(heavy.maxShield,80)
  assert.equal(heavy.shield,80)
  assert.equal(scout.maxShield,0)
  assert.equal(scout.shield,0)
  assert.equal(gun.maxShield,0)
  assert.equal(gun.shield,0)
  const snap=g.snapshot(0).units.find(u=>u.id===medium.id)
  assert.equal(snap.shield,45)
  assert.equal(snap.maxShield,45)
})

test('shields absorb damage first, then regenerate after a quiet delay',()=>{
  const g=new Game()
  const medium=g.units.find(u=>u.kind==='tank'&&u.team===0)
  const scout=g.units.find(u=>u.kind==='scout'&&u.team===0)
  g.hurt(medium,20)
  assert.equal(medium.shield,25)
  assert.equal(medium.hp,medium.maxHp)
  g.hurt(medium,45)
  assert.equal(medium.shield,0)
  assert.equal(medium.hp,medium.maxHp-20)
  g.hurt(scout,16)
  assert.equal(scout.hp,scout.maxHp-16)
  play(g,3.5)
  assert.equal(medium.shield,0)
  play(g,1.2)
  assert.ok(medium.shield>0,'shield regenerates after the quiet delay')
  assert.ok(medium.shield<=45)
  // Partial fractional shield absorption must still snapshot clean integer HP
  medium.shield=0.4
  g.hurt(medium,20)
  const snap=g.snapshot(0).units.find(u=>u.id===medium.id)
  assert.ok(Number.isInteger(snap.hp),'snapshot HP stays integer after fractional shield bleed-through')
  assert.ok(snap.hp>=1&&snap.hp<medium.maxHp)
})

test('ally map markers are shared with co-op partners and hidden from enemies',()=>{
  const g=new Game([],0,[0,0,1])
  assert.ok(g.command(0,{type:'mark',kind:'rally',x:2400,z:2600}))
  assert.ok(g.command(0,{type:'mark',kind:'danger',x:3100,z:2800}))
  assert.ok(g.command(1,{type:'mark',kind:'meet',x:2200,z:2100}))
  assert.equal(g.command(0,{type:'mark',kind:'flag',x:2000,z:2000}),false)
  assert.equal(g.command(0,{type:'mark',kind:'rally',x:-10,z:2000}),false)
  const own=g.snapshot(0).markers
  const ally=g.snapshot(1).markers
  const foe=g.snapshot(2).markers
  assert.equal(own.length,3)
  assert.equal(ally.length,3)
  assert.equal(foe.length,0)
  assert.ok(own.some(m=>m.kind==='rally'&&m.team===0))
  assert.ok(ally.some(m=>m.kind==='meet'&&m.team===1))
  const rally=own.find(m=>m.kind==='rally')
  assert.ok(g.command(1,{type:'unmark',id:rally.id}),'ally can clear a shared marker')
  assert.equal(g.snapshot(0).markers.length,2)
  assert.equal(g.command(2,{type:'unmark',id:own.find(m=>m.kind==='danger').id}),false)
  for(let i=0;i<12;i++)g.command(0,{type:'mark',kind:'meet',x:1800+i*20,z:1900})
  assert.equal(g.markers.filter(m=>m.team===0).length,8)
  // Eliminated players cannot place or remove markers
  g.sides[1].out=true
  assert.equal(g.command(1,{type:'mark',kind:'rally',x:2500,z:2500}),false)
  assert.equal(g.command(1,{type:'unmark',id:own.find(m=>m.kind==='danger').id}),false)
})

test('Spy Turtle enforces 2-per-army cap, disguises as a village house with 1800m vision, and serves as a covert spawn point',()=>{
  const g=new Game([],0,[0,0,1],[['tank','scout','spyturtle','gun'],null,null])
  const turtles0=own(g,0).filter(u=>u.kind==='spyturtle')
  assert.equal(turtles0.length,1,'starts with 1 Spy Turtle when equipped in deck')
  const turtle=turtles0[0]

  // Max 2 per army (alive + queued)
  g.sides[0].cash=5000
  assert.equal(g.command(0,{type:'build',kind:'spyturtle'}),true,'can queue 2nd Spy Turtle')
  assert.equal(g.command(0,{type:'build',kind:'spyturtle'}),false,'cannot exceed 2 Spy Turtles per army')
  assert.equal(g.command(0,{type:'cancel',index:0}),true)

  // Cannot spawn from an unpacked Spy Turtle
  assert.equal(g.command(0,{type:'spawnPoint',unit:turtle.id}),false,'must be in Spy Mode to become a spawn point')

  // Move to open ground, enter Spy Mode -> stops, huge 1800m+ vision, disguised as house to enemy
  place(turtle,3000,3000)
  const normalSight=spotting(turtle)
  assert.ok(g.command(0,{type:'spy',ids:[turtle.id]}),'can enter Spy Mode')
  assert.equal(turtle.spy,true)
  assert.equal(turtle.speed,0)
  assert.ok(spotting(turtle)>=1800&&spotting(turtle)>normalSight+800,'Spy Mode dramatically expands map vision')

  // Place enemy tank 200m away (in direct enemy LOS, outside 90m reveal radius)
  const foe=own(g,2).find(u=>u.kind==='tank')
  const foeScout=own(g,2).find(u=>u.kind==='scout')
  place(foe,3000,3200)
  place(foeScout,3000,4500) // far away
  // Move other team 0/1 units far so only turtle is near foe
  for(const u of g.units)if(u.id!==turtle.id&&u.id!==foe.id&&u.id!==foeScout.id)place(u,u.team===2?5000:600,u.team===2?5000:600)

  // Verify disguised Spy House spots distant enemy tank >1100m away via massive spy vision + chimney optics
  const farFoe=own(g,2).find(u=>u.id!==foe.id&&u.id!==foeScout.id)
  if(farFoe){
    place(farFoe,3000,1900)
    assert.ok(g.sees(0,farFoe),'disguised Spy House spots distant enemies across >1km')
    assert.ok(g.sees(1,farFoe),'co-op ally shares Spy House vision')
  }

  const foeSnap=g.snapshot(2).units.find(u=>u.id===turtle.id)
  assert.ok(foeSnap,'enemy sees the disguised house silhouette in LOS')
  assert.equal(foeSnap.kind,'house','enemy sees a house instead of a Spy Turtle')
  assert.equal(foeSnap.disguised,true)
  assert.equal(foeSnap.team,-1,'no team leak while disguised')

  // Enemy tank ignores disguised Spy House and does not auto-fire
  const hpBefore=turtle.hp
  play(g,1.0)
  assert.equal(turtle.hp,hpBefore,'enemy auto-targeting ignores undetected Spy House')
  assert.equal(g.snapshot(0).units.find(u=>u.id===turtle.id).detected,undefined,'owner sees disguised status')

  // Covert forward vehicle spawning & rally from Spy House
  assert.equal(g.command(0,{type:'spawnPoint',unit:turtle.id}),true,'disguised Spy Turtle can become vehicle spawn point')
  assert.equal(g.command(0,{type:'rally',unit:turtle.id,x:3160,z:3000}),true,'can set rally point from Spy House')
  const beforeIds=new Set(own(g,0).map(u=>u.id))
  g.sides[0].cash=5000
  assert.equal(g.command(0,{type:'build',kind:'scout',unit:turtle.id}),true)
  play(g,TYPES.scout.seconds+1)
  const spawned=own(g,0).find(u=>u.kind==='scout'&&!beforeIds.has(u.id))
  assert.ok(spawned,'vehicle finishes building from Spy House')
  assert.ok(Math.hypot(spawned.x-turtle.x,spawned.z-turtle.z)<240,'spawned vehicle emerges right at the Spy House, not home base')
  assert.ok(Math.hypot(spawned.x-BASES[0].x,spawned.z-BASES[0].z)>500,'spawned far away from home factory')

  // Enemy Scout closing within 150m blows the Spy House disguise
  place(foeScout,3000,3120)
  const revealed=g.snapshot(2).units.find(u=>u.id===turtle.id)
  assert.equal(revealed.kind,'spyturtle','close enemy Scout reveals the Spy Turtle')
  assert.equal(revealed.detected,true)
  assert.equal(g.snapshot(0).units.find(u=>u.id===turtle.id).detected,true,'owner is alerted that cover is blown')

  // Issuing a move order unpacks Spy Mode and resets spawnUnit cleanly
  assert.ok(g.command(0,{type:'order',ids:[turtle.id],x:2900,z:3000}))
  assert.equal(turtle.spy,false,'moving unpacks Spy Mode')
  assert.equal(g.sides[0].spawnUnit,null,'unpacking clears Spy House as active spawn point')
})

test('woods block bot vision and bots have human target acquisition delay instead of instant sniping',()=>{
  const g=new Game([1,2],19)
  const player=own(g,0).find(u=>u.kind==='tank')
  const bot=own(g,1).find(u=>u.kind==='tank')
  for(const u of g.units)if(u.id!==player.id&&u.id!==bot.id)place(u,u.team===0?500:5500,u.team===0?500:5500)

  // Place player and bot 180m apart across dense Gödöllő forest
  place(player,4920,3200)
  place(bot,5100,3200)
  bot.yaw=bot.turret=-Math.PI/2
  assert.equal(g.sees(1,player),false,'bot cannot see player through dense woods')
  const hpForest=player.hp+(player.shield||0)
  play(g,2.0)
  assert.equal(player.hp+(player.shield||0),hpForest,'bot cannot shoot player through dense woods')

  // Even in clear open sight, bot does not insta-fire on frame 1 when player first appears
  place(player,3000,3000)
  place(bot,3000,3160)
  bot.yaw=bot.turret=Math.PI
  bot.reload=0
  bot.aimTarget=null
  const hpOpen=player.hp+(player.shield||0)
  play(g,0.4)
  assert.equal(player.hp+(player.shield||0),hpOpen,'bot pauses to acquire target rather than snapping instantly')
})

test('players can pause and resume an active battle, freezing simulation and orders while paused',()=>{
  const g=new Game([2],5)
  const u=own(g,0)[0]
  assert.ok(g.command(0,{type:'order',ids:[u.id],x:3000,z:3000}))
  play(g,0.5)
  const tBefore=g.time, xBefore=u.x, zBefore=u.z, cashBefore=g.sides[0].cash

  // Bot cannot pause; human player can
  assert.equal(g.command(2,{type:'pause'}),false,'bots cannot pause the game')
  assert.equal(g.command(0,{type:'pause'}),true,'human player can pause the game')
  assert.equal(g.snapshot(0).paused,true)
  assert.equal(g.snapshot(1).pausedBy,0)

  // Simulation time, unit positions, economy, and combat orders are frozen while paused
  play(g,3.0)
  assert.equal(g.time,tBefore,'simulation clock stays frozen while paused')
  assert.equal(u.x,xBefore,'units do not move while paused')
  assert.equal(u.z,zBefore)
  assert.equal(g.sides[0].cash,cashBefore,'economy does not tick while paused')
  assert.equal(g.command(0,{type:'build',kind:'scout'}),false,'cannot build while paused')
  assert.equal(g.command(0,{type:'order',ids:[u.id],x:2000,z:2000}),false,'cannot issue movement orders while paused')

  // Any connected human player can resume the match
  assert.equal(g.command(1,{type:'pause',paused:false}),true,'another human player can resume the battle')
  assert.equal(g.snapshot(0).paused,false)
  assert.equal(g.snapshot(0).pausedBy,null)
  play(g,0.5)
  assert.ok(g.time>tBefore,'simulation resumes cleanly after unpausing')
})

test('FPS hits emit damage popups with shield/hull breakdown, record battle stats, and produce an FPS death K/D summary',()=>{
  const g=new Game([],11)
  const driver=own(g,0).find(u=>u.kind==='tank')
  const foe=own(g,1).find(u=>u.kind==='tank') // has 45 shield + 145 HP
  for(const u of g.units)if(u.id!==driver.id&&u.id!==foe.id)place(u,u.team===0?500:5500,u.team===0?500:5500)
  place(driver,3000,2600)
  place(foe,3000,2700)
  driver.yaw=driver.turret=0
  foe.yaw=0 // facing away -> rear flank crit (+32%)

  assert.ok(g.command(0,{type:'drive',id:driver.id}))
  assert.ok(g.command(0,{type:'input',aim:0,pitch:0.03,turn:0,throttle:0,fire:true}))
  play(g,0.1)

  const snap0=g.snapshot(0)
  const snap1=g.snapshot(1)
  assert.ok(snap0.damageEvents.length>=1,'attacker receives FPS damage popup event')
  assert.equal(snap1.damageEvents.length,0,'damage popup events stay private to attacker')
  const ev=snap0.damageEvents.find(e=>!e.building)
  assert.ok(ev,'emits unit hit damage event')
  assert.ok(ev.shieldDmg>0,'medium tank hit reports shield damage')
  assert.equal(ev.crit,true,'rear flank hit flags crit')
  assert.ok(snap0.stats[0].damageDealt>0,'tracks damage dealt in battle stats')
  assert.ok(snap0.stats[1].damageTaken>0,'tracks damage taken in battle stats')

  // Finish off enemy in FPS -> increments kills & fpsKills
  foe.shield=0; foe.hp=10; driver.reload=0
  assert.ok(g.command(0,{type:'input',aim:0,pitch:0.03,turn:0,throttle:0,fire:true}))
  play(g,0.1)
  const afterKill=g.snapshot(0)
  assert.equal(afterKill.stats[0].kills,1,'records kill in army stats')
  assert.equal(afterKill.stats[0].fpsKills,1,'records FPS kill')
  assert.equal(afterKill.stats[1].deaths,1,'records enemy unit loss')

  // Destroy player's driven vehicle -> populates lastDeath K/D summary with sortie stats
  const killer=own(g,1).find(u=>u.hp>0)
  g.hurt(driver,driver.hp+(driver.shield||0)+50,1,{kind:killer.kind,weapon:'Cannon'})
  play(g,0.05)
  const afterDeath=g.snapshot(0)
  assert.equal(afterDeath.driving,null,'exits FPS driving on vehicle destruction')
  assert.ok(afterDeath.lastDeath,'emits FPS death K/D summary')
  assert.equal(afterDeath.lastDeath.kind,'tank')
  assert.equal(afterDeath.lastDeath.killerTeam,1)
  assert.equal(afterDeath.lastDeath.sortieKills,1,'death summary captures kills from this FPS run')
  assert.ok(afterDeath.lastDeath.sortieDamage>0,'death summary captures sortie damage')
  assert.equal(afterDeath.lastDeath.fpsKills,1)
  assert.equal(afterDeath.lastDeath.fpsDeaths,1)
  assert.equal(afterDeath.stats[0].fpsDeaths,1)
})

test('starting base grants 10 unit cap, command points add +3 each, and Spy Houses do not raise cap',()=>{
  const g=new Game([],17,[0,1,2],[['tank','scout','spyturtle','gun'],null,null])
  assert.equal(g.snapshot(0).unitLimit,10,'starting base grants 10 mobile unit cap')

  // Disguising a Spy Turtle as a Spy House does NOT increase unitLimit
  const turtle=own(g,0).find(u=>u.kind==='spyturtle')
  place(turtle,3000,3000)
  assert.ok(g.command(0,{type:'spy',ids:[turtle.id]}))
  play(g,0.2)
  assert.equal(g.snapshot(0).unitLimit,10,'disguised Spy Turtle house adds +0 unit cap')

  // Fill up to 10 vehicles (starts with 4 mobile units -> can build 6 more, 7th is rejected)
  g.sides[0].cash=9000
  for(let i=0;i<6;i++)assert.equal(g.command(0,{type:'build',kind:'scout'}),true,`can queue vehicle #${i+5} up to 10`)
  assert.equal(g.command(0,{type:'build',kind:'scout'}),false,'cannot exceed 10 unit cap with only home base')

  // Capture a neutral command & control point -> unitLimit rises to 13 (+3) and unlocks more production!
  const scout=own(g,0).find(u=>u.kind==='scout')
  const sector=g.points[3]
  place(scout,sector.x,sector.z)
  play(g,8)
  assert.equal(sector.owner,0,'captured neutral command & control point')
  assert.equal(g.snapshot(0).unitLimit,13,'command & control point raises unit cap from 10 to 13')
  assert.equal(g.command(0,{type:'build',kind:'scout'}),true,'can now build past 10 units after capturing point')
})
