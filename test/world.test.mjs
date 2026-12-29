import test from 'node:test'
import assert from 'node:assert/strict'
import {BASES,height,walkable,roadAt,lineOfSight,terrain,project} from '../public/world.js'

function contains(path,x,z){
  let inside=false
  for(let i=0,j=path.length-1;i<path.length;j=i++){
    const [a,b]=path[i],[c,d]=path[j]
    if((b>z)!==(d>z)&&x<(c-a)*(z-b)/(d-b)+a)inside=!inside
  }
  return inside
}
const inWater=(x,z)=>terrain.water.some(p=>contains(p,x,z))
const inWood=(x,z)=>terrain.woods.some(p=>contains(p,x,z))
const treesNear=(x,z,r)=>terrain.trees.filter(([tx,tz])=>Math.hypot(tx-x,tz-z)<r).length

test('town spacing, ridge elevation, lake shore and buildings use the same metre grid',()=>{
  const [v,e,s] = BASES
  const gap = (a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
  for(const [a,b,d] of [[v,e,2321],[v,s,2810],[e,s,3780]]) assert.ok(Math.abs(gap(a,b)-d)<20)
  assert.ok(height(s.x,s.z)>height(v.x,v.z)+30)
  assert.ok(height(...project(47.6447091,19.3304097))>320)
  assert.ok(terrain.water.length>=3)
  assert.ok(terrain.houses.length>5000)
  for(const [x,z] of terrain.houses.slice(0,50)) assert.equal(walkable(x,z),false)
  for(const b of BASES) assert.ok(walkable(b.x,b.z))
  const lake = terrain.water.toSorted((a,b)=>b.length-a.length)[0]
  assert.ok(lake.some(([x,z])=>!walkable(x+4,z+4)))
  // Verify iconic main roads (Szada Dózsa György út, Veresegyház/Erdőkertes Fő út) are mapped and passable
  assert.ok(terrain.labels.some(([name])=>name==='Dózsa György út'))
  assert.ok(terrain.labels.some(([name])=>name==='Fő út'))
  const mainRoadPt = terrain.roads.find(([tier,path])=>tier===3&&path.some(([x,z])=>x>1000&&x<5000&&z>1000&&z<5000))[1].find(([x,z])=>x>1000&&x<5000&&z>1000&&z<5000)
  assert.equal(roadAt(mainRoadPt[0],mainRoadPt[1]),3)
  assert.equal(walkable(mainRoadPt[0],mainRoadPt[1]),true)
  // Verify buildings block low-angle line of sight
  const [hx,hz] = terrain.houses[10]
  assert.equal(lineOfSight({x:hx-28,z:hz},{x:hx+28,z:hz},0),false)
})

test('Veresegyház lake chain and local ponds stay water where OSM places them',()=>{
  const lakes=[
    ['Öreg-tó',1330,3476],
    ['Ivacsi-tó',1020,3950],
    ['Pamut-tó',1200,4500],
    ['Álomhegyi-tó',400,5200],
    ['Horgásztó',3270,1470],
    ['Csurgó-tó',1400,410]
  ]
  for(const [name,x,z] of lakes){
    assert.equal(inWater(x,z),true,`${name} should be water at ${x},${z}`)
    assert.equal(walkable(x,z),false,`${name} should block tanks`)
  }
  for(const b of BASES) assert.equal(inWater(b.x,b.z),false)
})

test('OSM wetlands around the lake chain are kept as marsh, not farmland',()=>{
  assert.ok(Array.isArray(terrain.wetlands), 'terrain.wetlands should exist')
  assert.ok(terrain.wetlands.length>=15, `expected lake-chain wetlands, got ${terrain.wetlands.length}`)
  const floatingFen=project(47.649,19.279)
  assert.ok(terrain.wetlands.some(p=>contains(p,...floatingFen))||inWater(...floatingFen))
})

test('mapped forests carry a dense tree canopy at the real wood locations',()=>{
  const forests=[
    ['Gödöllő hills east of Margita',5000,3200,220],
    ['north of Erdőkertes',2500,500,140],
    ['Fenyves south of the lake chain',1800,4600,180]
  ]
  for(const [name,x,z,need] of forests){
    assert.equal(inWood(x,z),true,`${name} should be forest`)
    const nearby=terrain.trees.filter(([tx,tz])=>Math.hypot(tx-x,tz-z)<120)
    assert.ok(nearby.length>=need,`${name} needs a thick canopy, got ${nearby.length} trees`)
    const avg=nearby.reduce((sum,[, ,size])=>sum+size,0)/nearby.length
    assert.ok(avg>=16,`${name} trees should be full-crowned, average size ${avg.toFixed(1)}`)
  }
  assert.equal(inWood(BASES[0].x,BASES[0].z),false)
  // Dense mapped woods block ground-level line of sight beyond 42m, while close range and high altitude stay clear
  assert.equal(lineOfSight({x:4920,z:3200},{x:5080,z:3200},0),false,'160m of dense forest blocks ground LOS')
  assert.equal(lineOfSight({x:4990,z:3200},{x:5020,z:3200},0),true,'close-quarters 30m inside woods stays visible')
  assert.equal(lineOfSight({x:4920,z:3200},{x:5080,z:3200},28,null,28),true,'high-altitude aircraft see above forest canopy')
})
