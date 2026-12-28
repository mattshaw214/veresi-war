import test from 'node:test'
import assert from 'node:assert/strict'
import {BASES,height,walkable,terrain,project} from '../public/world.js'

test('town spacing, ridge elevation, lake shore and buildings use the same metre grid',()=>{
  const [v,e,s] = BASES
  const gap = (a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
  for(const [a,b,d] of [[v,e,2321],[v,s,2810],[e,s,3780]]) assert.ok(Math.abs(gap(a,b)-d)<20)
  assert.ok(height(s.x,s.z)>height(v.x,v.z)+30)
  assert.ok(height(...project(47.6447091,19.3304097))>320)
  assert.ok(terrain.water.length>=3)
  assert.ok(terrain.houses.length>400)
  for(const [x,z] of terrain.houses.slice(0,20)) assert.equal(walkable(x,z),false)
  for(const b of BASES) assert.ok(walkable(b.x,b.z))
  const lake = terrain.water.toSorted((a,b)=>b.length-a.length)[0]
  assert.ok(lake.some(([x,z])=>!walkable(x+4,z+4)))
})
