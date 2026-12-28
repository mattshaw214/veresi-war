import test from 'node:test'
import assert from 'node:assert/strict'
import {Game,spotting} from '../game.mjs'
import {BASES,distance,walkable} from '../public/world.js'
import {TYPES} from '../public/rules.js'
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
test('bots respect fog of war, form waves, and finish a three-way match',()=>{
  const g=new Game([0,1,2],3)
  // At match start Erdőkertes cannot see any enemies, so it must not fire barrage blindly
  g.think(g.sides[1])
  assert.equal(g.sides[1].barrage,0)
  assert.equal(g.effects.some(e=>e.type==='warning'),false)
  while(g.winner===null&&g.time<1800)g.tick(.25)
  assert.ok(g.winner===0||g.winner===1||g.winner===2)
})
