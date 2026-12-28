import test from 'node:test'
import assert from 'node:assert/strict'
import {BASES,height,walkable,roadAt,lineOfSight,terrain,project} from '../public/world.js'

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
