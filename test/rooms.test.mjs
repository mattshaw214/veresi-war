import test from 'node:test'
import assert from 'node:assert/strict'
import {startServer} from '../server.mjs'
import {WebSocket} from 'ws'
import {once} from 'node:events'

test('three distinct seats, host permissions, bot seats and resume over local sockets',{timeout:10000},async t=>{
  const host=await startServer({port:0})
  const sockets=[]
  t.after(()=>{sockets.forEach(s=>s.terminate());host.close()})
  async function connect(){
    let s=new WebSocket(host.url.replace('http','ws')+'/ws')
    sockets.push(s)
    const messages=[]
    const errors=[]
    s.on('message',m=>{const p=JSON.parse(m);if(p.type==='error')errors.push(p);messages.push(p);s.emit('update')})
    s.errors=errors
    s.expect=async type=>{
      while(!messages.some(m=>m.type===type))await once(s,'update')
      return messages.splice(messages.findIndex(m=>m.type===type),1)[0]
    }
    await once(s,'open')
    s.say=m=>s.send(JSON.stringify(m))
    return s
  }
  const [a,b,c]=await Promise.all([connect(),connect(),connect()])
  a.say({type:'create',team:1})
  const room=await a.expect('seat')
  assert.equal(room.team,1)
  b.say({type:'join',code:room.code,team:1})
  assert.ok((await b.expect('error')).message)
  b.say({type:'join',code:room.code,team:0})
  const blue=await b.expect('seat')
  assert.equal(blue.team,0)
  c.say({type:'join',code:room.code,team:2})
  assert.equal((await c.expect('seat')).team,2)
  b.say({type:'start'})
  assert.ok((await b.expect('error')).message)
  a.say({type:'start'})
  for(const s of [a,b,c]){
    const {state}=await s.expect('state')
    assert.ok(state.sides.every(v=>!v.bot))
  }
  b.close()
  await once(b,'close')
  const d=await connect()
  d.say({type:'resume',code:room.code,token:blue.token})
  assert.equal((await d.expect('seat')).team,0)
  const {state}=await d.expect('state')
  assert.ok(state.units.every(u=>u.team===0))
  const solo=await connect()
  solo.say({type:'create',team:2,solo:true})
  const single=await solo.expect('state')
  assert.deepEqual(single.state.sides.map(s=>s.bot),[true,true,false])
  assert.equal((await fetch(host.url+'/server.mjs')).status,404)
  assert.equal((await fetch(host.url+'/vendor/three.module.js')).status,200)
})

test('host transfer on leave, occupied port fallback, and LAN bind',{timeout:10000},async t=>{
  const first=await startServer({port:0})
  const second=await startServer({port:first.port})
  const lanHost=await startServer({port:0,lan:true})
  const sockets=[]
  t.after(()=>{
    sockets.forEach(s=>s.terminate())
    first.close();second.close();lanHost.close()
  })
  assert.notEqual(second.port,first.port)
  assert.equal((await fetch(second.url+'/')).status,200)
  assert.equal((await fetch(lanHost.url+'/')).status,200)
  if(lanHost.lanUrl){
    assert.ok(!lanHost.lanUrl.includes('0.0.0.0'))
    assert.equal((await fetch(lanHost.lanUrl+'/')).status,200)
  }

  async function connect(baseUrl){
    const s=new WebSocket(baseUrl.replace('http','ws')+'/ws')
    sockets.push(s)
    const messages=[]
    const errors=[]
    s.on('message',m=>{const p=JSON.parse(m);if(p.type==='error')errors.push(p);messages.push(p);s.emit('update')})
    s.errors=errors
    s.expect=async (type,pred=()=>true)=>{
      while(!messages.some(m=>m.type===type&&pred(m)))await once(s,'update')
      return messages.splice(messages.findIndex(m=>m.type===type&&pred(m)),1)[0]
    }
    await once(s,'open')
    s.say=m=>s.send(JSON.stringify(m))
    return s
  }

  const [hostSock,guestSock]=await Promise.all([connect(first.url),connect(first.url)])
  hostSock.say({type:'create',team:0,groups:[0,0,1]})
  const seatA=await hostSock.expect('seat')
  // Inspecting a Co-op room includes its alliance groups
  guestSock.say({type:'inspect',code:seatA.code})
  const info=await guestSock.expect('info')
  assert.deepEqual(info.groups,[0,0,1])
  // Guest joins team 2 (originally Solo) -> server auto-allies the 2 humans (0 & 2) vs the 1 Bot (1)!
  guestSock.say({type:'join',code:seatA.code,team:2})
  await guestSock.expect('seat')
  const autoCoop=await guestSock.expect('lobby')
  assert.deepEqual(autoCoop.groups,[0,1,0])

  // Guest cannot change mode; host switching to mode:'coop' ALWAYS pairs the 2 humans vs the 1 bot
  guestSock.say({type:'mode',groups:[0,0,1]})
  assert.ok((await guestSock.expect('error')).message)
  hostSock.say({type:'mode',mode:'ffa'})
  const ffaLobby=await guestSock.expect('lobby',m=>new Set(m.groups).size===3)
  assert.deepEqual(ffaLobby.groups,[0,1,2])
  // Even if client passes stale groups [0,0,1], mode:'coop' authoritatively pairs humans 0 & 2 vs bot 1
  hostSock.say({type:'mode',mode:'coop',groups:[0,0,1]})
  const coopLobby=await guestSock.expect('lobby',m=>m.groups?.[0]===m.groups?.[2]&&m.groups?.[1]!==m.groups?.[0])
  assert.deepEqual(coopLobby.groups,[0,1,0])

  // Host leaves -> host transfers to team 2
  hostSock.say({type:'leave'})
  const transferred=await guestSock.expect('lobby',m=>m.host===2)
  assert.equal(transferred.host,2)
  // Player customizes army loadout in lobby before battle starts
  guestSock.say({type:'loadout',loadout:['heli','gun']})
  assert.ok((await guestSock.expect('error')).message,'rejects loadout without ground mobile unit')
  guestSock.say({type:'loadout',loadout:['tank','scout','heavy','heli']})
  const decked=await guestSock.expect('lobby',m=>m.loadouts?.[2]?.includes('heli'))
  assert.deepEqual(decked.loadouts[2],['tank','scout','heavy','heli'])
  guestSock.say({type:'start'})
  const started=await guestSock.expect('state')
  assert.equal(started.host,2)
  assert.deepEqual(started.state.groups,[0,1,0])
  assert.deepEqual(started.state.loadout,['tank','scout','heavy','heli'])
  assert.ok(started.state.units.some(u=>u.team===2&&u.kind==='heli'),'match spawns selected helicopter')
  assert.deepEqual(started.state.sides.map(s=>s.bot),[true,true,false])

  // Empty bomb/drone & stale droneInput must be silently ignored (no 'Order unavailable.' error spam)
  const errsBefore=guestSock.errors.length
  guestSock.say({type:'bomb'})
  guestSock.say({type:'drone'})
  guestSock.say({type:'droneInput',aim:0,pitch:0,throttle:1,strafe:0})
  guestSock.say({type:'droneInput',aim:NaN,pitch:0,throttle:1,strafe:0})
  // Follow with a valid state tick and confirm zero error packets were emitted
  const nextState=await guestSock.expect('state')
  assert.equal(guestSock.errors.length,errsBefore,'no error toasts emitted for ignored FPS pickup/drone commands')
  assert.equal(nextState.state.flying,false)
  assert.equal(nextState.state.bombs,0)
  assert.equal(nextState.state.droneAmmo,0)
})
