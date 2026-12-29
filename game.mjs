import {BASES,POINTS,SIZE,terrain,clamp,distance,height,lineOfSight,walkable,roadAt,houseIndexAt,housesNear} from './public/world.js'
import {TYPES,ECON,LIMIT,MAX_UNIT_CAP,GUN_LIMIT,CAP_RADIUS,BUILD_RADIUS,AOE,COOLDOWN,PICKUP,BOMB,DRONE,DEFAULT_LOADOUT,validLoadout,SHIELD,MARK} from './public/rules.js'
import {pathTo,dry} from './navigation.mjs'

const validPoint=m=>Number.isFinite(m.x)&&Number.isFinite(m.z)&&m.x>=0&&m.z>=0&&m.x<=SIZE&&m.z<=SIZE
const delta=a=>Math.atan2(Math.sin(a),Math.cos(a))
const bearing=(a,b)=>Math.atan2(b.x-a.x,b.z-a.z)
export function spotting(u){
  const t=TYPES[u.kind]
  const base=u.spy&&t?.spySight?t.spySight:(t?.sight||760)
  const high=Math.max(0,height(u.x,u.z)-200)
  return base + high*1.25 + (u.team===2?150+high*2:0)
}
const inRange=(a,b,r)=>(a.x-b.x)**2+(a.z-b.z)**2<=r*r
const mobile=u=>!TYPES[u.kind]?.fixed
const isAir=u=>!!TYPES[u.kind]?.air
const canFly=u=>!!(TYPES[u.kind]?.air||TYPES[u.kind]?.glider)
const isSpy=u=>!!TYPES[u.kind]?.spy
const roadBoost=[1,1.07,1.13,1.2]
const round=n=>Math.round(n*100)/100
const cooldownFor=u=>TYPES[u.kind].reload

function startingRoster(loadout){
  const has=k=>loadout.includes(k)
  const uncappedGround=loadout.filter(k=>!TYPES[k].fixed&&!TYPES[k].air&&!TYPES[k].glider&&!TYPES[k].maxCount)
  const ground=uncappedGround.length?uncappedGround:loadout.filter(k=>!TYPES[k].fixed&&!TYPES[k].air&&!TYPES[k].glider)
  const primary=has('tank')?'tank':ground[0]||loadout.find(k=>!TYPES[k].fixed&&!TYPES[k].air)||'tank'
  const recon=has('scout')?'scout':(has('spyturtle')&&primary!=='spyturtle'?'spyturtle':primary)
  const specials=loadout.filter(k=>TYPES[k].air||TYPES[k].glider||TYPES[k].spy).filter(k=>k!==primary&&k!==recon).slice(0,2)
  const pick=specials.length===2?[primary,recon,specials[0],specials[1]]
    :specials.length===1?[primary,primary,recon,specials[0]]
    :[primary,primary,recon,primary]
  const counts={}
  return pick.filter(k=>{
    const cap=TYPES[k].maxCount
    if(!cap)return true
    counts[k]=(counts[k]||0)+1
    return counts[k]<=cap
  })
}

export function validGroups(g){
  if(!Array.isArray(g)||g.length!==3||!g.every(n=>Number.isInteger(n)&&n>=0&&n<=2))return false
  return new Set(g).size>=2
}

export class Game{
  constructor(bots=[],seed=0,groups=[0,1,2],loadouts=null){
    this.time=0
    this.paused=false
    this.pausedBy=null
    this.winner=null
    this.winnerGroup=null
    this.uid=0
    this.cid=0
    this.seed=seed>>>0
    this.pickupSeed=(seed?(seed>>>0):0x51a7f064)>>>0
    this.groups=validGroups(groups)?[...groups]:[0,1,2]
    this.points=POINTS.map((p,i)=>({...p,owner:i<3?i:-1,by:-1,progress:0}))
    this.units=[]
    this.effects=[]
    this.damageEvents=[]
    this.ruined=new Set()
    this.houseDamage=new Map()
    this.craters=[]
    this.pickups=[]
    this.pickupRespawns=[]
    this.markers=[]
    this.sides=BASES.map((p,i)=>({
      team:i,bot:bots.includes(i),
      loadout:validLoadout(loadouts?.[i])?[...loadouts[i]]:[...DEFAULT_LOADOUT],
      cash:ECON.startReserves,storage:ECON.baseStorage,
      income:ECON.baseIncome[i],demand:0,drain:0,efficiency:1,capacity:ECON.baseCapacity[i],unitLimit:ECON.baseUnitCap,
      spawnPoint:i,spawnUnit:null,rallies:POINTS.map(()=>null),
      queue:[],out:false,driving:null,input:null,barrage:0,nextThink:4+i*1.5,objective:null,reason:'',
      bombs:0,bombCd:0,droneAmmo:0,drone:null,droneInput:null,
      stats:{kills:0,fpsKills:0,deaths:0,fpsDeaths:0,damageDealt:0,damageTaken:0,unitsBuilt:0,buildingsRazed:0,sectorsCaptured:0,pickups:0,peakArmy:0},
      sortie:null,lastDeath:null
    }))
    for(const [team,p] of BASES.entries()){
      const a=bearing(p,{x:3000,z:3000})
      const roster=startingRoster(this.sides[team].loadout)
      for(const [n,kind] of roster.entries()){
        const off=(n-1.5)*.8
        this.spawn(team,kind,p.x+Math.sin(a+off)*127,p.z+Math.cos(a+off)*127)
      }
    }
    // Place 2 bombs and 2 drones outside each village (270–680m out),
    // 1 bomb and 1 drone near each neutral supply sector, then fill the rest across the map.
    for(const b of BASES){
      this.spawnPickupNear('bomb',b,270,520)
      this.spawnPickupNear('drone',b,270,520)
      this.spawnPickupNear('bomb',b,360,680)
      this.spawnPickupNear('drone',b,360,680)
    }
    for(const p of POINTS.slice(3)){
      if(this.pickups.filter(t=>t.kind==='bomb').length<PICKUP.bombCount)this.spawnPickupNear('bomb',p,80,360)
      if(this.pickups.filter(t=>t.kind==='drone').length<PICKUP.droneCount)this.spawnPickupNear('drone',p,80,360)
    }
    while(this.pickups.filter(p=>p.kind==='bomb').length<PICKUP.bombCount)this.spawnPickup('bomb')
    while(this.pickups.filter(p=>p.kind==='drone').length<PICKUP.droneCount)this.spawnPickup('drone')
  }
  isAlly(a,b){
    return a>=0&&b>=0&&this.groups[a]===this.groups[b]
  }
  isEnemy(a,b){
    return a>=0&&b>=0&&this.groups[a]!==this.groups[b]
  }
  spawn(team,kind,x,z){
    const t=TYPES[kind]
    const p=t.air?{x:clamp(x,12,SIZE-12),z:clamp(z,12,SIZE-12)}:dry(x,z)
    const yaw=bearing(p,{x:3000,z:3000})
    const shield=t.shield||0
    const u={
      ...p,id:++this.uid,team,kind,hp:t.hp,maxHp:t.hp,shield,maxShield:shield,shieldHit:-999,yaw,turret:yaw,
      path:[],focus:null,reload:0,altReload:0,speed:0,goal:null,target:null,aimTarget:null,aimReady:0,
      alt:t.air?(t.cruiseAlt||18):0,
      ...(t.spy?{spy:false,houseKind:this.uid%6,spyRevealedUntil:-999,rally:null}:{})
    }
    this.units.push(u)
    const side=this.sides[team]
    if(side&&mobile(u)){
      const count=this.units.filter(v=>v.team===team&&v.hp>0&&mobile(v)).length
      if(count>side.stats.peakArmy)side.stats.peakArmy=count
    }
    return u
  }
  hurt(u,dmg,attackerTeam=null,meta=null){
    if(!u||u.hp<=0||!(dmg>0))return
    u.shieldHit=this.time
    if(u.spy)u.spyRevealedUntil=this.time+5
    const hadShield=u.shield>0
    let shieldDmg=0,hpDmg=0
    if(u.shield>0){
      shieldDmg=Math.min(u.shield,dmg)
      u.shield-=shieldDmg
      dmg-=shieldDmg
    }
    if(dmg>0){
      hpDmg=Math.min(u.hp,dmg)
      u.hp=Math.max(0,u.hp-dmg)
    }
    const total=shieldDmg+hpDmg
    if(total<=0)return
    const brokeShield=hadShield&&u.shield<=0
    const killed=u.hp<=0
    if(this.sides[u.team])this.sides[u.team].stats.damageTaken+=total
    if(attackerTeam!=null&&this.sides[attackerTeam]){
      const att=this.sides[attackerTeam]
      const isFps=!!meta?.fps
      u.lastHit={team:attackerTeam,kind:meta?.kind||null,weapon:meta?.weapon||null,fps:isFps}
      att.stats.damageDealt+=total
      if(isFps&&att.sortie)att.sortie.damage+=total
      if(isFps&&!att.bot){
        this.damageEvents.push({
          id:++this.uid,at:this.time,team:attackerTeam,
          x:round(u.x),y:round(height(u.x,u.z)+(u.alt||0)+3.6),z:round(u.z),
          shieldDmg:Math.round(shieldDmg),hpDmg:Math.round(hpDmg),total:Math.max(1,Math.round(total)),
          crit:!!meta?.crit,brokeShield,killed,kind:u.kind
        })
      }
    }
  }
  addEffect(type,team,x,z,tx=x,tz=z,scale=1){
    this.effects.push({id:++this.uid,type,x,z,tx,tz,at:this.time,team,...(scale!==1?{scale}:{})})
  }
  pickupRand(){
    this.pickupSeed=(Math.imul(1664525,this.pickupSeed)+1013904223)>>>0
    return this.pickupSeed/4294967296
  }
  spawnPickupNear(kind,anchor,minR,maxR){
    const toward=bearing(anchor,{x:3000,z:3000})
    const tryRing=(minSpace,attempts)=>{
      for(let k=0;k<attempts;k++){
        const ang=toward+(this.pickupRand()-0.5)*2.1
        const r=minR+this.pickupRand()*(maxR-minR)
        const x=anchor.x+Math.sin(ang)*r
        const z=anchor.z+Math.cos(ang)*r
        if(x<120||z<120||x>SIZE-120||z>SIZE-120)continue
        if(!walkable(x,z,this.ruined)||houseIndexAt(x,z,this.ruined,4)>=0)continue
        const p={x,z}
        if(BASES.some(b=>inRange(b,p,PICKUP.baseClearance)))continue
        if(this.pickups.some(t=>inRange(t,p,minSpace)))continue
        if(!lineOfSight(anchor,p,20,this.ruined))continue
        const tok={id:++this.uid,kind,x:round(x),z:round(z)}
        this.pickups.push(tok)
        return tok
      }
      return null
    }
    return tryRing(PICKUP.minSpacing,160)||tryRing(140,100)||this.spawnPickup(kind)
  }
  spawnPickup(kind){
    const margin=120
    const tryPlace=(minSpace,attempts)=>{
      for(let k=0;k<attempts;k++){
        const x=margin+this.pickupRand()*(SIZE-margin*2)
        const z=margin+this.pickupRand()*(SIZE-margin*2)
        if(!walkable(x,z,this.ruined)||houseIndexAt(x,z,this.ruined,4)>=0)continue
        const p={x,z}
        if(BASES.some(b=>inRange(b,p,PICKUP.baseClearance)))continue
        if(this.pickups.some(t=>inRange(t,p,minSpace)))continue
        const tok={id:++this.uid,kind,x:round(x),z:round(z)}
        this.pickups.push(tok)
        return tok
      }
      return null
    }
    return tryPlace(PICKUP.minSpacing,300)||tryPlace(100,150)
  }
  canUseFpsTools(team){
    const s=this.sides[team]
    if(!s||s.bot||s.out||this.winner!==null||s.driving==null)return null
    return this.units.find(u=>u.id===s.driving&&u.team===team&&u.hp>0&&mobile(u))||null
  }
  isSpyDetected(viewerTeam,u){
    if(!u?.spy)return true
    if(this.isAlly(viewerTeam,u.team))return true
    if(this.sides[viewerTeam]?.out||this.winner!==null)return true
    if(this.time<(u.spyRevealedUntil??-999))return true
    const t=TYPES[u.kind]
    const reveal=t?.spyReveal||90
    const scoutReveal=t?.spyScoutReveal||150
    if(this.units.some(v=>this.isAlly(viewerTeam,v.team)&&v.hp>0&&inRange(v,u,v.kind==='scout'?scoutReveal:reveal)))return true
    if(this.sides.some(s=>s.drone&&this.isAlly(viewerTeam,s.team)&&inRange(s.drone,u,120)))return true
    return false
  }
  isTargetable(viewerTeam,u){
    return !u?.spy||this.isSpyDetected(viewerTeam,u)
  }
  seesPos(team,pos,targetExtra=0){
    if(this.sides[team].out||this.winner!==null)return true
    if(this.points.some(p=>this.isAlly(team,p.owner)&&inRange(p,pos,p.base?860:470)&&lineOfSight(p,pos,20,this.ruined,targetExtra)))return true
    if(this.units.some(v=>this.isAlly(team,v.team)&&v.hp>0&&inRange(v,pos,spotting(v))&&(v.spy||lineOfSight(v,pos,(v.team===2?12:4)+(v.alt||0),this.ruined,targetExtra))))return true
    return this.sides.some(s=>s.drone&&this.isAlly(team,s.team)&&inRange(s.drone,pos,DRONE.sight)&&lineOfSight(s.drone,pos,Math.max(4,s.drone.y-height(s.drone.x,s.drone.z)),this.ruined,targetExtra))
  }
  sees(team,u){
    if(this.isAlly(team,u.team))return true
    return this.seesPos(team,u,(u.alt||0)+(u.spy?5:0))
  }
  addCrater(x,z,r,depth){
    const cx=Math.round(clamp(x,8,SIZE-8)),cz=Math.round(clamp(z,8,SIZE-8))
    // Avoid stacking duplicate craters on the exact same pixel
    const existing=this.craters.find(c=>(c.x-cx)**2+(c.z-cz)**2<4)
    if(existing){
      existing.r=Math.min(18,Math.max(existing.r,r)+1.2)
      existing.depth=Math.min(3.2,Math.max(existing.depth,depth)+0.35)
      return existing
    }
    const c={id:++this.cid,x:cx,z:cz,r:round(r),depth:round(depth)}
    this.craters.push(c)
    if(this.craters.length>120)this.craters.shift()
    return c
  }
  damageHouse(idx,dmg,team,isFps=false){
    if(idx<0||this.ruined.has(idx))return false
    const [hx,hz,,kind=0]=terrain.houses[idx]
    const maxHp=kind>=6?55:24
    const next=(this.houseDamage.get(idx)||0)+dmg
    this.houseDamage.set(idx,next)
    const collapsed=next>=maxHp
    if(collapsed){
      this.ruined.add(idx)
      this.houseDamage.delete(idx)
      if(team!=null&&this.sides[team])this.sides[team].stats.buildingsRazed++
      this.addEffect('collapse',team,hx,hz)
      this.addCrater(hx,hz,kind>=6?10:7.5,kind>=6?1.4:1.05)
    }
    if(isFps&&team!=null&&this.sides[team]&&!this.sides[team].bot&&dmg>=4){
      this.damageEvents.push({
        id:++this.uid,at:this.time,team,
        x:round(hx),y:round(height(hx,hz)+(kind>=6?9.5:6.5)),z:round(hz),
        shieldDmg:0,hpDmg:Math.round(dmg),total:Math.round(dmg),
        crit:false,brokeShield:false,killed:collapsed,building:true
      })
    }
    return collapsed
  }
  blastArea(team,x,z,radius,dmg,craterR,craterDepth,isFps=false){
    this.addCrater(x,z,craterR,craterDepth)
    for(const idx of housesNear(x,z,radius,this.ruined)){
      const [hx,hz]=terrain.houses[idx]
      const falloff=1-Math.min(1,Math.hypot(hx-x,hz-z)/radius)*0.5
      this.damageHouse(idx,dmg*falloff,team,isFps)
    }
  }
  traceManualShot(u,pitch,maxRange=null){
    const spec=TYPES[u.kind],maxD=maxRange||spec.range
    const fx=Math.sin(u.turret),fz=Math.cos(u.turret)
    const flyers=!!(spec.air||spec.glider)
    const y0=height(u.x,u.z)+(flyers?Math.max(2.6,(u.alt||0)+2.6):2.35)
    const tanP=Math.tan(clamp(pitch??(spec.air?-0.12:-0.04),flyers?-1.05:-0.45,flyers?0.55:0.28))
    const grav=spec.air?0.00004:spec.glider?0.00009:0.00018
    const step=4
    for(let d=10;d<=maxD;d+=step){
      const x=u.x+fx*d,z=u.z+fz*d
      if(x<4||z<4||x>SIZE-4||z>SIZE-4)return {x:clamp(x,4,SIZE-4),z:clamp(z,4,SIZE-4),kind:'ground',dist:d}
      const rayY=y0+tanP*d-grav*d*d
      const hIdx=houseIndexAt(x,z,this.ruined,1.5)
      if(hIdx>=0){
        const [,,,kind=0]=terrain.houses[hIdx]
        const roofY=height(x,z)+(kind===8?16:kind>=6?10.5:7.5)
        if(rayY<=roofY)return {x,z,kind:'house',houseIdx:hIdx,dist:d}
      }
      if(rayY<=height(x,z))return {x,z,kind:'ground',dist:d}
    }
    return {x:clamp(u.x+fx*maxD,4,SIZE-4),z:clamp(u.z+fz*maxD,4,SIZE-4),kind:'ground',dist:maxD}
  }
  command(team,m){
    const side=this.sides[team]
    if(!side||this.winner!==null||!m||typeof m!=='object')return false
    if(m.type==='pause'){
      if(side.bot)return false
      const next=typeof m.paused==='boolean'?m.paused:!this.paused
      if(next&&side.out)return false
      this.paused=next
      this.pausedBy=next?team:null
      if(next){
        for(const s of this.sides){s.input=null;s.droneInput=null}
      }
      return true
    }
    if(this.paused){
      if(m.type==='drive'&&m.id===null&&!side.bot){
        if(side.drone){side.drone=null;side.droneInput=null}
        side.driving=null;side.input=null
        return true
      }
      return false
    }
    if(side.out)return false
    const ours=this.units.filter(u=>u.team===team&&u.hp>0)
    if(m.type==='build'){
      if(typeof m.kind!=='string'||!Object.hasOwn(TYPES,m.kind)||!side.loadout.includes(m.kind)||side.queue.length>=ECON.maxQueue)return false
      this.refreshEconomy(side)
      const t=TYPES[m.kind],fixed=!!t.fixed
      if(ours.concat(side.queue).filter(u=>mobile(u)!==fixed).length>=(fixed?GUN_LIMIT:side.unitLimit))return false
      if(t.maxCount&&ours.concat(side.queue).filter(u=>u.kind===m.kind).length>=t.maxCount)return false
      if(fixed){
        if(!validPoint(m)||!walkable(m.x,m.z,this.ruined)||!this.points.some(p=>p.owner===team&&inRange(p,m,BUILD_RADIUS)))return false
        if(ours.concat(side.queue).some(g=>g.kind==='gun'&&inRange(m,g,42)))return false
      }
      const reqPt=Number.isInteger(m.point)&&this.points[m.point]?.owner===team?m.point
        :(this.points[side.spawnPoint]?.owner===team?side.spawnPoint:team)
      const reqUnitId=Number.isInteger(m.unit)?m.unit:(m.point==null?side.spawnUnit:null)
      const spUnit=!fixed&&reqUnitId!=null?ours.find(u=>u.id===reqUnitId&&isSpy(u)&&u.spy):null
      side.queue.push({kind:m.kind,spent:0,cost:t.cost,drain:t.drain,left:t.seconds,...(fixed?{x:m.x,z:m.z}:{point:reqPt,...(spUnit?{spawnUnit:spUnit.id}:{})})})
      this.refreshEconomy(side)
      return true
    }
    if(m.type==='spawnPoint'){
      if(Number.isInteger(m.unit)){
        const sp=ours.find(u=>u.id===m.unit&&isSpy(u)&&u.spy)
        if(!sp)return false
        side.spawnUnit=sp.id
        return true
      }
      if(!Number.isInteger(m.point)||this.points[m.point]?.owner!==team)return false
      side.spawnPoint=m.point
      side.spawnUnit=null
      return true
    }
    if(m.type==='rally'){
      const reqUnitId=Number.isInteger(m.unit)?m.unit:(m.point==null?side.spawnUnit:null)
      if(reqUnitId!=null){
        const sp=ours.find(u=>u.id===reqUnitId&&isSpy(u)&&u.spy)
        if(!sp)return false
        if(m.x===null||m.z===null){sp.rally=null;return true}
        if(!validPoint(m))return false
        const dest=dry(m.x,m.z)
        if(!dest)return false
        sp.rally={x:round(dest.x),z:round(dest.z)}
        return true
      }
      const ptIdx=Number.isInteger(m.point)?m.point:side.spawnPoint
      if(!Number.isInteger(ptIdx)||this.points[ptIdx]?.owner!==team)return false
      if(m.x===null||m.z===null){side.rallies[ptIdx]=null;return true}
      if(!validPoint(m))return false
      const dest=dry(m.x,m.z)
      if(!dest)return false
      side.rallies[ptIdx]={x:round(dest.x),z:round(dest.z)}
      return true
    }
    if(m.type==='spy'){
      if(side.bot)return false
      const ids=Array.isArray(m.ids)?m.ids:(side.driving!=null?[side.driving]:[])
      if(!ids.length||ids.length>MAX_UNIT_CAP)return false
      const turtles=ours.filter(u=>isSpy(u)&&ids.includes(u.id))
      if(!turtles.length)return false
      const target=typeof m.active==='boolean'?m.active:turtles.some(u=>!u.spy)
      for(const u of turtles){
        if(target){
          u.spy=true;u.path=[];u.goal=null;u.focus=null;u.target=null;u.speed=0
        }else{
          u.spy=false;u.spyRevealedUntil=-999
          if(side.spawnUnit===u.id)side.spawnUnit=null
        }
      }
      return true
    }
    if(m.type==='cancel'){
      if(!Number.isInteger(m.index)||!side.queue[m.index])return false
      const [job]=side.queue.splice(m.index,1)
      side.cash=Math.min(side.storage,side.cash+job.spent*.5)
      this.refreshEconomy(side)
      return true
    }
    if(m.type==='order'||m.type==='stop'){
      if(!Array.isArray(m.ids)||m.ids.length>MAX_UNIT_CAP+GUN_LIMIT)return false
      const group=ours.filter(u=>mobile(u)&&u.id!==side.driving&&m.ids.includes(u.id))
      if(!group.length)return false
      if(m.type==='stop'){
        for(const u of group){u.path=[];u.focus=null;u.goal=null}
        return true
      }
      if(!validPoint(m))return false
      const target=this.units.find(u=>u.id===m.enemy&&this.isEnemy(team,u.team)&&this.sees(team,u)&&this.isTargetable(team,u))
      let moved=false
      for(const [i,u] of group.entries()){
        const r=group.length===1?0:Math.min(96,27*Math.sqrt(group.length))
        const a=i*Math.PI*2/group.length
        const goal={x:clamp(m.x+r*Math.sin(a),8,SIZE-8),z:clamp(m.z+r*Math.cos(a),8,SIZE-8)}
        const path=canFly(u)?[{x:round(goal.x),z:round(goal.z)}]:pathTo(u,goal)
        if(!path.length)continue
        if(u.spy){
          u.spy=false;u.spyRevealedUntil=-999
          if(side.spawnUnit===u.id)side.spawnUnit=null
        }
        u.focus=target?.id??null;u.goal=path.at(-1);u.path=path;moved=true
      }
      return moved
    }
    if(m.type==='drive'){
      if(side.bot)return false
      const target=m.id!==null?ours.find(u=>u.id===m.id&&mobile(u)):null
      if(m.id!==null&&!target)return false
      if(side.drone){side.drone=null;side.droneInput=null}
      side.driving=m.id;side.input=null
      if(target&&side.sortie?.unitId!==target.id){
        side.sortie={unitId:target.id,kind:target.kind,startedAt:this.time,kills:0,damage:0}
      }
      return true
    }
    if(m.type==='input'){
      if(side.bot||side.driving==null||side.drone||![m.aim,m.turn,m.throttle].every(Number.isFinite))return false
      const driven=ours.find(u=>u.id===side.driving)
      const flyer=driven&&canFly(driven)
      const pitch=Number.isFinite(m.pitch)?clamp(m.pitch,flyer?-1.05:-0.55,flyer?0.55:0.35):-0.04
      const strafe=Number.isFinite(m.strafe)?clamp(m.strafe,-1,1):0
      const climb=Number.isFinite(m.climb)?clamp(m.climb,-1,1):0
      side.input={
        at:this.time,aim:delta(m.aim),pitch,
        turn:clamp(m.turn,-1,1),throttle:clamp(m.throttle,-1,1),strafe,climb,
        fire:m.fire===true,altFire:m.altFire===true
      }
      return true
    }
    if(m.type==='bomb'){
      const u=this.canUseFpsTools(team)
      if(!u||side.drone||side.bombs<=0||side.bombCd>0)return false
      side.bombs--
      side.bombCd=BOMB.cooldown
      this.blastArea(team,u.x,u.z,BOMB.radius,BOMB.houseDamage,BOMB.craterR,BOMB.craterDepth,true)
      this.addEffect('boom',team,u.x,u.z,u.x,u.z,1.85)
      for(const v of this.units){
        if(!this.isEnemy(team,v.team)||v.hp<=0||!inRange(v,u,BOMB.radius))continue
        const frac=clamp(distance(v,u)/BOMB.radius,0,1)
        this.hurt(v,Math.round(BOMB.damageMax-(BOMB.damageMax-BOMB.damageMin)*frac),team,{fps:true,kind:u.kind,weapon:'Star Fox Bomb',crit:frac<0.35})
      }
      return true
    }
    if(m.type==='drone'){
      if(side.bot)return false
      if(side.drone){
        side.drone=null
        side.droneInput=null
        return true
      }
      const u=this.canUseFpsTools(team)
      if(!u||side.droneAmmo<=0)return false
      side.droneAmmo--
      side.input=null
      u.speed=0;u.path=[];u.goal=null;u.focus=null
      side.drone={team,x:u.x,y:height(u.x,u.z)+(u.alt||0)+DRONE.launchAlt,z:u.z,yaw:u.turret,pitch:0,left:DRONE.duration}
      side.droneInput=null
      return true
    }
    if(m.type==='droneInput'){
      if(side.bot||!side.drone||![m.aim,m.pitch,m.throttle,m.strafe].every(Number.isFinite))return false
      side.droneInput={
        at:this.time,
        aim:delta(m.aim),
        pitch:clamp(m.pitch,DRONE.pitchMin,DRONE.pitchMax),
        throttle:clamp(m.throttle,-1,1),
        strafe:clamp(m.strafe,-1,1)
      }
      return true
    }
    if(m.type==='barrage'){
      if(team!==1||side.barrage>0||!validPoint(m))return false
      side.barrage=COOLDOWN
      this.addEffect('warning',team,m.x,m.z)
      return true
    }
    if(m.type==='mark'){
      if(side.bot||!MARK.kinds.includes(m.kind)||!validPoint(m))return false
      if(this.markers.filter(k=>k.team===team).length>=MARK.cap)return false
      this.markers.push({id:++this.uid,team,kind:m.kind,x:round(m.x),z:round(m.z)})
      return true
    }
    if(m.type==='unmark'){
      if(side.bot||!Number.isInteger(m.id))return false
      const i=this.markers.findIndex(k=>k.id===m.id&&this.isAlly(team,k.team))
      if(i<0)return false
      this.markers.splice(i,1)
      return true
    }
    return false
  }
  refreshEconomy(side){
    const team=side.team
    const ownedSectors=this.points.filter(p=>!p.base&&p.owner===team).length
    const extraFactories=this.points.filter((p,i)=>p.base&&i!==team&&p.owner===team).length
    side.income=ECON.baseIncome[team]+ownedSectors*ECON.sectorIncome+extraFactories*ECON.factoryIncome
    side.storage=ECON.baseStorage+ownedSectors*ECON.sectorStorage+extraFactories*ECON.factoryStorage
    side.capacity=ECON.baseCapacity[team]+ownedSectors*ECON.sectorCapacity+extraFactories*ECON.factoryCapacity
    // Starting base gives 10 units; each captured command & control point adds more (Spy Houses do not)
    side.unitLimit=ECON.baseUnitCap+ownedSectors*ECON.sectorUnitCap+extraFactories*ECON.factoryUnitCap
    side.cash=Math.min(side.storage,side.cash)
    const active=side.queue.slice(0,side.capacity)
    side.demand=active.reduce((sum,job)=>sum+job.drain,0)
    if(!side.demand){
      side.efficiency=1;side.drain=0
    }else if(side.cash>0||side.demand<=side.income){
      side.efficiency=1;side.drain=side.demand
    }else{
      side.efficiency=clamp(side.income/side.demand,0,1)
      side.drain=side.income
    }
  }
  produce(side,dt){
    const team=side.team
    this.refreshEconomy(side)
    side.barrage=Math.max(0,side.barrage-dt)
    const active=side.queue.slice(0,side.capacity)
    if(!active.length){
      side.cash=Math.min(side.storage,side.cash+side.income*dt)
      side.efficiency=1;side.drain=0
      return
    }
    const inflow=side.income*dt
    const requested=side.demand*dt
    if(requested<=inflow+side.cash){
      side.efficiency=1
      side.drain=side.demand
      side.cash=clamp(side.cash+inflow-requested,0,side.storage)
    }else{
      const available=inflow+side.cash
      side.efficiency=clamp(available/requested,0,1)
      side.drain=side.demand*side.efficiency
      side.cash=0
    }
    const done=[]
    for(const job of active){
      job.spent=Math.min(job.cost,job.spent+job.drain*side.efficiency*dt)
      const rate=job.drain*Math.max(.05,side.efficiency)
      job.left=Math.max(0,(job.cost-job.spent)/rate)
      if(job.spent>=job.cost-1e-6)done.push(job)
    }
    if(done.length){
      side.queue=side.queue.filter(j=>!done.includes(j))
      for(const job of done){
        if(job.kind==='gun'){
          this.spawn(team,job.kind,job.x,job.z)
          side.stats.unitsBuilt++
        }else{
          const spUnit=job.spawnUnit!=null?this.units.find(v=>v.id===job.spawnUnit&&v.team===team&&v.hp>0&&isSpy(v)&&v.spy):null
          const ptIdx=Number.isInteger(job.point)&&this.points[job.point]?.owner===team?job.point:team
          const p=spUnit||this.points[ptIdx]||BASES[team],a=this.uid*2.4
          const radius=spUnit?28:(p.base?83:64)
          const u=this.spawn(team,job.kind,p.x+Math.sin(a)*radius,p.z+Math.cos(a)*radius)
          side.stats.unitsBuilt++
          const rally=spUnit?spUnit.rally:side.rallies[ptIdx]
          if(rally){
            const path=canFly(u)?[{x:rally.x,z:rally.z}]:pathTo(u,rally)
            if(path.length){u.goal=path.at(-1);u.path=path}
          }
        }
      }
      this.refreshEconomy(side)
    }
  }
  fireFlame(u,enemy=null){
    const spec=TYPES[u.kind]
    if(!spec.flameDamage)return
    const range=spec.flameRange||105
    const aim=enemy?bearing(u,enemy):u.turret
    const tx=clamp(u.x+Math.sin(aim)*Math.min(range,enemy?distance(u,enemy)+12:range),4,SIZE-4)
    const tz=clamp(u.z+Math.cos(aim)*Math.min(range,enemy?distance(u,enemy)+12:range),4,SIZE-4)
    u.altReload=spec.flameReload||0.35
    this.addEffect('flame',u.team,u.x,u.z,tx,tz)
    const isFps=this.sides[u.team]?.driving===u.id
    // Scorch all enemies in the close-range fire breath cone
    for(const v of this.units){
      if(!this.isEnemy(u.team,v.team)||v.hp<=0)continue
      const d=distance(u,v)
      if(d>range)continue
      if(Math.abs(delta(bearing(u,v)-aim))>0.44)continue
      this.hurt(v,spec.flameDamage,u.team,{fps:isFps,kind:u.kind,weapon:'Fire Breath'})
    }
    // Burn buildings caught in the fire jet
    const mx=u.x+Math.sin(aim)*(range*0.52),mz=u.z+Math.cos(aim)*(range*0.52)
    for(const idx of housesNear(mx,mz,range*0.55,this.ruined)){
      const [hx,hz]=terrain.houses[idx]
      if(distance(u,{x:hx,z:hz})<=range&&Math.abs(delta(bearing(u,{x:hx,z:hz})-aim))<=0.48){
        this.damageHouse(idx,spec.flameDamage*0.9,u.team,isFps)
      }
    }
  }
  fireMissile(u,enemy,impact=null){
    const spec=TYPES[u.kind]
    if(!spec.altDamage)return
    const isFps=this.sides[u.team]?.driving===u.id
    const dist=spec.altRange||spec.range
    const x=enemy?.x??impact?.x??clamp(u.x+Math.sin(u.turret)*dist,0,SIZE)
    const z=enemy?.z??impact?.z??clamp(u.z+Math.cos(u.turret)*dist,0,SIZE)
    u.altReload=spec.altReload
    this.addEffect('rocket',u.team,u.x,u.z,x,z,1.15)
    this.addEffect('boom',u.team,x,z,x,z,1.25)
    const splash=spec.altSplash||24
    this.blastArea(u.team,x,z,splash,38,6.5,1.25,isFps)
    for(const v of this.units){
      if(!this.isEnemy(u.team,v.team)||v.hp<=0||!inRange(v,{x,z},splash))continue
      const frac=clamp(distance(v,{x,z})/splash,0,1)
      this.hurt(v,Math.round(spec.altDamage*(1-frac*0.58)),u.team,{fps:isFps,kind:u.kind,weapon:'Missile Pods',crit:frac<0.25})
    }
  }
  fire(u,enemy,impact=null){
    const spec=TYPES[u.kind],dist=spec.range
    const isFps=this.sides[u.team]?.driving===u.id
    const x=enemy?.x??impact?.x??clamp(u.x+Math.sin(u.turret)*dist,0,SIZE)
    const z=enemy?.z??impact?.z??clamp(u.z+Math.cos(u.turret)*dist,0,SIZE)
    const air=!!spec.air
    if(spec.splash){
      // Bazooka explosive rocket round (Dragon Bunny)
      u.reload=spec.reload
      this.addEffect('rocket',u.team,u.x,u.z,x,z,1.0)
      this.addEffect('boom',u.team,x,z,x,z,1.15)
      this.blastArea(u.team,x,z,spec.splash,36,6.2,1.15,isFps)
      for(const v of this.units){
        if(!this.isEnemy(u.team,v.team)||v.hp<=0||!inRange(v,{x,z},spec.splash))continue
        const frac=clamp(distance(v,{x,z})/spec.splash,0,1)
        this.hurt(v,Math.round(spec.damage*(1-frac*0.5)),u.team,{fps:isFps,kind:u.kind,weapon:'Bazooka',crit:frac<0.25})
      }
      return
    }
    this.addEffect(air?'mg':'shot',u.team,u.x,u.z,x,z)
    u.reload=spec.reload
    if(air){
      if(enemy){
        this.hurt(enemy,spec.damage,u.team,{fps:isFps,kind:u.kind,weapon:'Chin MG'})
        this.addEffect('hit',u.team,x,z,x,z,0.55)
      }else{
        this.addEffect('hit',u.team,x,z,x,z,0.5)
        if(impact?.kind==='house'&&impact.houseIdx>=0){
          this.damageHouse(impact.houseIdx,spec.damage,u.team,isFps)
        }
      }
      return
    }
    const craterR=u.kind==='heavy'?9:u.kind==='scout'?4.8:6.8
    const craterD=u.kind==='heavy'?1.7:u.kind==='scout'?0.75:1.25
    if(!enemy){
      const isHeavy=u.kind==='heavy'
      this.addEffect(isHeavy?'boom':'hit',u.team,x,z)
      if(impact?.kind==='house'&&impact.houseIdx>=0){
        this.damageHouse(impact.houseIdx,spec.damage,u.team,isFps)
      }
      if(impact){
        this.blastArea(u.team,x,z,u.kind==='heavy'?18:12,spec.damage*0.85,craterR,craterD,isFps)
        // Small splash damage if an enemy is hugging the blasted wall/ground
        for(const v of this.units){
          if(!this.isEnemy(u.team,v.team)||v.hp<=0)continue
          const d=distance(v,{x,z})
          if(d<14)this.hurt(v,Math.round(spec.damage*0.45*(1-d/14)),u.team,{fps:isFps,kind:u.kind,weapon:'Splash'})
        }
      }
      return
    }
    const flank=Math.cos(enemy.yaw-bearing(enemy,u))
    const rearCrit=enemy.kind!=='gun'&&flank<-.45
    const damage=Math.round(spec.damage*(enemy.kind==='gun'?1:rearCrit?1.32:flank<.45?1.13:1))
    this.hurt(enemy,damage,u.team,{fps:isFps,kind:u.kind,weapon:'Cannon',crit:rearCrit})
    this.addEffect(u.kind==='heavy'?'boom':'hit',u.team,x,z)
    if(u.kind==='heavy'||enemy.hp<=0){
      this.addCrater(x,z,craterR,craterD)
    }
  }
  steer(u,dt){
    const side=this.sides[u.team],t=TYPES[u.kind],air=!!t.air,glider=!!t.glider,flyer=air||glider
    u.reload=Math.max(0,u.reload-dt)
    u.altReload=Math.max(0,(u.altReload||0)-dt)
    if(side.driving===u.id){
      const input=side.input
      u.target=null
      if(!input||this.time-input.at>.45){
        u.speed=0
        if(glider){
          const minClear=walkable(u.x,u.z,this.ruined)?0:12
          u.alt=Math.max(minClear,(u.alt||0)-5*dt)
        }
        return
      }
      if(flyer){
        u.yaw=delta(u.yaw+clamp(delta(input.aim-u.yaw),-dt*(glider?4.5:3.2),dt*(glider?4.5:3.2)))
        u.turret=input.aim
        let th=input.throttle,st=input.strafe||0
        const mag=Math.hypot(th,st)
        if(mag>1){th/=mag;st/=mag}
        const fx=Math.sin(u.yaw),fz=Math.cos(u.yaw)
        const rx=-Math.cos(u.yaw),rz=Math.sin(u.yaw)
        u.x=clamp(u.x+(fx*th+rx*st)*t.speed*dt,8,SIZE-8)
        u.z=clamp(u.z+(fz*th+rz*st)*t.speed*dt,8,SIZE-8)
        u.speed=Math.hypot(th,st)*t.speed*(th<0?-1:1)
        if(glider){
          // Can flutter-fly up to 26m with E (or gentle upward pitch), and softly glides back down
          const minClear=walkable(u.x,u.z,this.ruined)?t.minAlt:12
          const climbCmd=input.climb||0
          const lift=climbCmd>0?18*climbCmd:climbCmd<0?18*climbCmd:(th>0&&input.pitch>0.12?th*Math.sin(input.pitch)*14:-3.8)
          u.alt=clamp((u.alt||0)+lift*dt,minClear,t.maxAlt)
        }else{
          const dAlt=((input.climb||0)*18+th*Math.sin(input.pitch)*14)*dt
          u.alt=clamp((u.alt||t.cruiseAlt)+dAlt,t.minAlt,t.maxAlt)
        }
        if(Math.abs(th)>0||Math.abs(st)>0){u.path=[];u.focus=null;u.goal=null}
        const findAimEnemy=(maxR,impact)=>{
          let best=null,score=Infinity
          for(const v of this.units){
            if(!this.isEnemy(u.team,v.team)||v.hp<=0)continue
            const d=distance(u,v)
            if(d>maxR||d>impact.dist+24)continue
            const error=Math.abs(delta(bearing(u,v)-u.turret))
            if(error>Math.atan2(8,d)+.03||!lineOfSight(u,v,u.alt||0,this.ruined,v.alt||0))continue
            if(error+d*.00002<score){score=error+d*.00002;best=v}
          }
          return best
        }
        if(input.fire&&!u.reload){
          const impact=this.traceManualShot(u,input.pitch,t.range)
          const best=findAimEnemy(t.range,impact)
          this.fire(u,best,best?null:impact)
        }
        if(t.flameDamage&&!u.altReload){
          const closeFoe=this.units.find(v=>this.isEnemy(u.team,v.team)&&v.hp>0&&inRange(u,v,75)&&Math.abs(delta(bearing(u,v)-u.turret))<=0.48)
          if(input.altFire||(input.fire&&closeFoe))this.fireFlame(u,input.altFire?null:closeFoe)
        }else if(input.altFire&&t.altDamage&&!u.altReload){
          const impact=this.traceManualShot(u,input.pitch,t.altRange)
          const best=findAimEnemy(t.altRange,impact)
          this.fireMissile(u,best,best?null:impact)
        }
        return
      }
      if(u.spy){
        u.speed=0;u.path=[];u.goal=null;u.focus=null
        u.turret=input.aim
        return
      }
      u.yaw=delta(u.yaw+input.turn*dt*1.53)
      u.turret=delta(u.turret+clamp(delta(input.aim-u.turret),-dt*3.1,dt*3.1))
      const boost=roadBoost[roadAt(u.x,u.z)]
      const speed=t.speed*boost*input.throttle*(input.throttle<0?.65:1)
      u.speed+=clamp(speed-u.speed,-28*dt,22*dt)
      const x=u.x+Math.sin(u.yaw)*u.speed*dt,z=u.z+Math.cos(u.yaw)*u.speed*dt
      if(walkable(x,z,this.ruined)){u.x=x;u.z=z}
      else if(walkable(x,u.z,this.ruined))u.x=x
      else if(walkable(u.x,z,this.ruined))u.z=z
      else u.speed=0
      if(Math.abs(speed)>0){u.path=[];u.focus=null;u.goal=null}
      if(input.fire&&!u.reload){
        let best=null,score=Infinity
        const impact=this.traceManualShot(u,input.pitch)
        for(const v of this.units){
          if(!this.isEnemy(u.team,v.team)||v.hp<=0)continue
          const d=distance(u,v)
          if(d>t.range||d>impact.dist+16)continue
          const error=Math.abs(delta(bearing(u,v)-u.turret))
          if(error>Math.atan2(5,d)+.022||!lineOfSight(u,v,0,this.ruined,v.alt||0))continue
          if(error+d*.00002<score){score=error+d*.00002;best=v}
        }
        this.fire(u,best,best?null:impact)
      }
      return
    }
    if(air)u.alt=clamp((u.alt||t.cruiseAlt)+(t.cruiseAlt-(u.alt||t.cruiseAlt))*Math.min(1,dt*2.5),t.minAlt,t.maxAlt)
    else if(glider){
      const clearH=walkable(u.x,u.z,this.ruined)?(u.path.length?3.2:0):13
      u.alt=clamp((u.alt||0)+(clearH-(u.alt||0))*Math.min(1,dt*4.5),0,t.maxAlt)
    }
    if(u.spy){
      u.speed=0;u.target=null;u.path=[];u.goal=null;u.focus=null
      u.turret=delta(u.turret+dt*0.45)
      return
    }
    let enemy=null,near=Infinity
    const maxWeaponRange=Math.max(t.range,t.altRange||0,t.flameRange||0)
    const maxSight=Math.min(maxWeaponRange,spotting(u))
    for(const v of this.units){
      if(!this.isEnemy(u.team,v.team)||v.hp<=0||!this.isTargetable(u.team,v)||!inRange(u,v,maxWeaponRange))continue
      const d=distance(u,v)
      // Autonomous units can only engage targets their side can actually see (or within own unobstructed sight)
      if(d>maxSight&&!this.sees(u.team,v))continue
      if((d<near||v.id===u.focus)&&lineOfSight(u,v,u.alt||0,this.ruined,v.alt||0)){
        near=d;enemy=v
        if(v.id===u.focus)break
      }
    }
    const prevTarget=u.aimTarget
    u.target=enemy?.id??null
    if(!enemy){
      u.aimTarget=null
    }else if(enemy.id!==prevTarget){
      u.aimTarget=enemy.id
      // Give bots realistic human target-acquisition time so they never insta-snipe on frame 1
      const acquire=side.bot?(flyer?0.65:1.05):0.2
      u.aimReady=Math.max(u.aimReady||0,this.time+acquire)
    }
    if(mobile(u)&&u.path.length&&(!enemy||u.focus!==enemy.id)){
      const p=u.path[0],d=distance(u,p)
      const a=bearing(u,p)
      u.yaw=delta(u.yaw+clamp(delta(a-u.yaw),-dt*(flyer?4:2),dt*(flyer?4:2)))
      u.speed=flyer?t.speed:(Math.abs(delta(a-u.yaw))<.32?t.speed*roadBoost[roadAt(u.x,u.z)]:0)
      const travel=Math.min(d,u.speed*dt)
      if(travel>=d){
        u.x=p.x;u.z=p.z;u.path.shift()
        if(!u.path.length)u.goal=null
      }else{
        u.x+=Math.sin(a)*travel;u.z+=Math.cos(a)*travel
      }
    }else u.speed=0
    const aim=enemy?bearing(u,enemy):u.yaw
    const slew=side.bot?(flyer?3.6:1.65):(flyer?5:2.4)
    u.turret=delta(u.turret+clamp(delta(aim-u.turret),-dt*slew,dt*slew))
    if(enemy&&Math.abs(delta(aim-u.turret))<.12&&this.time>=(u.aimReady||0)){
      const d=distance(u,enemy)
      const botMiss=()=>{
        if(!side.bot)return null
        const distFrac=clamp(d/Math.max(120,t.range),0,1)
        const movePen=clamp(Math.abs(enemy.speed||0)/28,0,1)*0.26
        const hitChance=clamp(0.84-distFrac*0.32-movePen,0.28,0.86)
        const roll=this.seed?this.rand():(((Math.imul(u.id*131+Math.floor(this.time*10),2654435761)>>>0)/4294967296))
        if(roll<hitChance)return null
        const ang=roll*6.283
        const off=11+distFrac*14
        return {x:clamp(enemy.x+Math.sin(ang)*off,8,SIZE-8),z:clamp(enemy.z+Math.cos(ang)*off,8,SIZE-8),kind:'ground',dist:d}
      }
      if(t.flameDamage&&u.altReload===0&&d<=t.flameRange)this.fireFlame(u,enemy)
      if(t.altDamage&&u.altReload===0&&d<=t.altRange){
        const miss=botMiss()
        this.fireMissile(u,miss?null:enemy,miss)
        if(side.bot)u.altReload*=1.25
      }
      if(u.reload===0&&d<=t.range){
        const miss=botMiss()
        this.fire(u,miss?null:enemy,miss)
        if(side.bot)u.reload*=1.28
      }
    }
  }
  eliminate(team,reason){
    const s=this.sides[team]
    s.out=true;s.driving=null;s.input=null;s.drone=null;s.droneInput=null;s.spawnUnit=null;s.reason=reason;s.queue=[]
    this.units=this.units.filter(u=>u.team!==team)
    for(const p of this.points)if(p.owner===team){p.owner=-1;p.by=-1;p.progress=0}
  }
  capture(dt){
    for(const [i,p] of this.points.entries()){
      const present=this.units.filter(u=>mobile(u)&&!isAir(u)&&!u.spy&&(u.alt||0)<=6&&inRange(p,u,CAP_RADIUS))
      const groupsHere=new Set(present.map(u=>this.groups[u.team]))
      if(groupsHere.size===1){
        const [grp]=groupsHere
        const alreadyAllied=p.owner>=0&&this.groups[p.owner]===grp
        if(!alreadyAllied){
          const team=present.find(u=>u.team===p.by)?.team??present[0].team
          if(p.by!==team){p.by=team;p.progress=0}
          p.progress+=dt/(p.base?18:7)
          if(p.progress>=1){
            const prevOwner=p.owner
            if(prevOwner>=0&&prevOwner!==team){
              this.sides[prevOwner].rallies[i]=null
              if(this.sides[prevOwner].spawnPoint===i)this.sides[prevOwner].spawnPoint=prevOwner
            }
            if(p.base&&p.owner===i)this.eliminate(i,'Factory captured')
            p.owner=team;p.by=-1;p.progress=0
            if(this.sides[team]){
              this.sides[team].stats.sectorsCaptured++
              this.refreshEconomy(this.sides[team])
            }
            if(prevOwner>=0&&prevOwner!==team&&this.sides[prevOwner]){
              this.refreshEconomy(this.sides[prevOwner])
            }
          }
          continue
        }
      }
      if(p.progress>0){
        p.progress=Math.max(0,p.progress-dt*.12)
        if(!p.progress)p.by=-1
      }
    }
  }
  rand(){
    if(!this.seed)return 0.5
    this.seed=(Math.imul(1664525,this.seed)+1013904223)>>>0
    return this.seed/4294967296
  }
  gunSite(team,anchor){
    const existing=this.units.concat(this.sides[team].queue).filter(u=>u.kind==='gun'&&(u.team==null||u.team===team))
    const toward=bearing(anchor,{x:3000,z:3000})
    for(const rad of [135,195,95,250]){
      for(const off of [0,.55,-.55,1.1,-1.1,1.7,-1.7,Math.PI]){
        const x=Math.round(anchor.x+Math.sin(toward+off)*rad)
        const z=Math.round(anchor.z+Math.cos(toward+off)*rad)
        if(x<20||z<20||x>SIZE-20||z>SIZE-20||!walkable(x,z))continue
        if(existing.some(g=>inRange({x,z},g,75)))continue
        return {x,z}
      }
    }
    return null
  }
  think(s){
    const team=s.team,base=this.points[team]
    const allOurs=this.units.filter(u=>u.team===team&&u.hp>0)
    const ours=allOurs.filter(mobile)
    const guns=allOurs.filter(u=>u.kind==='gun')
    const queuedGuns=s.queue.filter(q=>q.kind==='gun').length
    const scouts=ours.filter(u=>u.kind==='scout')
    const heavies=ours.filter(u=>u.kind==='heavy')
    const visibleEnemies=this.units.filter(v=>this.isEnemy(team,v.team)&&v.hp>0&&this.sees(team,v)&&this.isTargetable(team,v))

    // 1. Faction-aware streaming production (respects side.loadout & dynamic sector-scaled unitLimit)
    const maxBotQueue=Math.min(s.capacity,4)
    const botMobileCap=s.unitLimit
    const canSustain=s.demand<s.income*0.95||s.cash>s.storage*.62
    const hasLoadout=k=>s.loadout.includes(k)
    if(s.queue.length<maxBotQueue&&canSustain&&s.efficiency>=.8&&ours.length+s.queue.filter(mobile).length<botMobileCap){
      const wantGuns=team===0?(ours.length>=8?2:1):1
      const wantScouts=team===2?2:1
      const heavyRatio=team===0?.22:team===2?.28:.25
      const helis=ours.filter(u=>u.kind==='heli')
      let kind=null
      if(hasLoadout('gun')&&ours.length>=5&&guns.length+queuedGuns<wantGuns){
        const site=this.gunSite(team,base)
        if(site)this.command(team,{type:'build',kind:'gun',x:site.x,z:site.z})
      }else if(hasLoadout('scout')&&scouts.length+s.queue.filter(q=>q.kind==='scout').length<wantScouts){
        kind='scout'
      }else if(hasLoadout('heli')&&ours.length>=5&&helis.length+s.queue.filter(q=>q.kind==='heli').length<(TYPES.heli.maxCount||1)){
        kind='heli'
      }else if(hasLoadout('heavy')&&(team!==0||ours.length>=6)&&heavies.length/Math.max(1,ours.length)<heavyRatio){
        kind='heavy'
      }else{
        kind=hasLoadout('tank')?'tank':s.loadout.find(k=>!TYPES[k].fixed&&!TYPES[k].air&&!TYPES[k].maxCount)||s.loadout[0]
      }
      if(kind)this.command(team,{type:'build',kind})
    }

    // 2. Erdőkertes artillery barrage: target best cluster or base threat (strictly respecting fog)
    if(team===1&&s.barrage<=0&&visibleEnemies.length){
      let best=null,bestScore=0
      for(const e of visibleEnemies){
        let score=0
        for(const o of visibleEnemies)if(inRange(e,o,AOE))score+=o.kind==='heavy'?1.5:o.kind==='gun'?1.3:1
        if(inRange(base,e,900))score+=2
        if(e.speed<2)score+=0.5
        if(score>bestScore){bestScore=score;best=e}
      }
      if(best&&(bestScore>=2||this.time>180)){
        this.command(team,{type:'barrage',x:best.x,z:best.z})
      }
    }

    if(!ours.length)return

    // 2b. Evade visible incoming enemy artillery warnings
    const evadingIds=new Set()
    for(const w of this.effects){
      if(w.type!=='warning'||!this.isEnemy(team,w.team))continue
      for(const u of ours){
        if(!inRange(u,w,AOE+35))continue
        evadingIds.add(u.id)
        const away=bearing(w,u)
        const escape=dry(w.x+Math.sin(away)*(AOE+95),w.z+Math.cos(away)*(AOE+95))
        if(escape)this.command(team,{type:'order',ids:[u.id],x:escape.x,z:escape.z})
      }
    }

    // 3. Proportional home defense (never abandon an entire offensive for a single scout)
    const threats=visibleEnemies.filter(v=>inRange(base,v,950))
    const defendedIds=new Set(evadingIds)
    if(threats.length||base.progress>0){
      const primary=threats.sort((a,b)=>distance(base,a)-distance(base,b))[0]
      const needed=base.progress>0?ours.length:Math.min(ours.length,Math.max(2,threats.length+1))
      const defenders=[...ours].sort((a,b)=>distance(base,a)-distance(base,b)).slice(0,needed)
      for(const u of defenders)defendedIds.add(u.id)
      const dest=primary||{x:base.x,z:base.z}
      const toSend=defenders.filter(u=>!u.goal||distance(u.goal,dest)>130)
      if(toSend.length){
        this.command(team,{type:'order',ids:toSend.map(u=>u.id),x:dest.x,z:dest.z,...(primary?{enemy:primary.id}:{})})
      }
    }

    const free=ours.filter(u=>!defendedIds.has(u.id))
    if(!free.length)return

    // 4. Independent early recon / high-ground scout (especially for Szada)
    const leadScout=free.find(u=>u.kind==='scout')
    const sectors=this.points.filter(p=>!p.base&&!this.isAlly(team,p.owner))
    if(leadScout&&sectors.length){
      const scoreSector=p=>{
        const d=distance(leadScout,p)
        const ridgeBonus=team===2&&height(p.x,p.z)>220?-700:0
        const westBonus=team===0&&p.x<2800?-650:0
        const jitter=this.seed?(this.rand()-0.5)*260:0
        return d+ridgeBonus+westBonus+jitter
      }
      const scoutGoal=[...sectors].sort((a,b)=>scoreSector(a)-scoreSector(b))[0]
      if(scoutGoal&&(!leadScout.goal||distance(leadScout.goal,scoutGoal)>140)){
        this.command(team,{type:'order',ids:[leadScout.id],x:scoutGoal.x,z:scoutGoal.z})
      }
    }

    // 5. Select objective (early sectors -> enemy factories; keep one home guard if healthy)
    const combat=free.filter(u=>u!==leadScout||!sectors.length)
    if(!combat.length)return

    let goal=s.objective
    const goalIdx=goal?this.points.indexOf(goal):-1
    if(!goal||this.isAlly(team,goal.owner)||(goal.base&&goalIdx>=0&&this.sides[goalIdx].out)){
      const factories=this.points.slice(0,3).filter((p,i)=>this.isEnemy(team,i)&&!this.sides[i].out)
      const ownedSectors=this.points.filter(p=>!p.base&&p.owner===team).length
      const wantSectors=(this.time<140||ownedSectors<2)&&sectors.length
      const pool=wantSectors?sectors:factories
      if(pool.length){
        const anchor=combat[0]
        const rank=p=>{
          let score=distance(anchor,p)
          if(team===2&&!p.base&&height(p.x,p.z)>220)score-=550
          if(team===0&&!p.base&&p.x<2800)score-=650
          if(this.seed)score+=(this.rand()-0.5)*(p.base?1800:450)
          return score
        }
        goal=[...pool].sort((a,b)=>rank(a)-rank(b))[0]
        s.objective=goal
      }
    }
    if(!goal)return

    // Pick closest owned point to objective as forward production station when pushing
    const ownedPts=this.points.map((p,i)=>({p,i})).filter(({p})=>p.owner===team)
    if(ownedPts.length){
      const bestSpawn=ownedPts.sort((a,b)=>distance(a.p,goal)-distance(b.p,goal))[0].i
      if(s.spawnPoint!==bestSpawn)this.command(team,{type:'spawnPoint',point:bestSpawn})
    }

    // 6. Rally & wave grouping: hold newly spawned units near rally point until a decisive wave forms
    const towardGoal=bearing(base,goal)
    const rally=dry(base.x+Math.sin(towardGoal)*240,base.z+Math.cos(towardGoal)*240)||base
    const atBase=combat.filter(u=>inRange(base,u,480)&&!u.goal)
    const waveSize=combat.length>=9?5:combat.length>=6?4:3
    const activeAttackers=combat.filter(u=>!inRange(base,u,480)||(u.goal&&distance(u.goal,goal)<180))

    // Leave 1 home guard at base once healthy (commit all when near unit cap to finish matches)
    const guards=new Set(combat.length>=4&&combat.length<11?combat.filter(u=>inRange(base,u,520)).slice(0,1).map(u=>u.id):[])
    const readyAtBase=atBase.filter(u=>!guards.has(u.id))

    if(readyAtBase.length>=waveSize||(activeAttackers.length===0&&combat.length-guards.size>=3)||combat.length>=11){
      const raw=combat.length>=11?combat:readyAtBase.length?readyAtBase:combat.filter(u=>!guards.has(u.id))
      const wave=raw.filter(u=>!inRange(goal,u,140)&&(!u.goal||distance(u.goal,goal)>160))
      if(wave.length)this.command(team,{type:'order',ids:wave.map(u=>u.id),x:goal.x,z:goal.z})
    }else if(readyAtBase.length){
      const needRally=readyAtBase.filter(u=>!inRange(rally,u,130))
      if(needRally.length)this.command(team,{type:'order',ids:needRally.map(u=>u.id),x:rally.x,z:rally.z})
    }

    // Re-direct idle forward troops to the current objective
    const idleForward=combat.filter(u=>!guards.has(u.id)&&!inRange(base,u,460)&&!inRange(goal,u,135)&&(!u.goal||distance(u.goal,goal)>160))
    if(idleForward.length){
      this.command(team,{type:'order',ids:idleForward.map(u=>u.id),x:goal.x,z:goal.z})
    }
  }
  detonateDrone(side,d){
    this.blastArea(side.team,d.x,d.z,DRONE.blastRadius,DRONE.houseDamage,DRONE.craterR,DRONE.craterDepth,true)
    this.addEffect('boom',side.team,d.x,d.z,d.x,d.z,1.35)
    for(const v of this.units){
      if(!this.isEnemy(side.team,v.team)||v.hp<=0||!inRange(v,d,DRONE.blastRadius))continue
      const frac=clamp(distance(v,d)/DRONE.blastRadius,0,1)
      this.hurt(v,Math.round(DRONE.damageMax-(DRONE.damageMax-DRONE.damageMin)*frac),side.team,{fps:true,kind:'drone',weapon:'Kamikaze Drone',crit:frac<0.35})
    }
    side.drone=null
    side.droneInput=null
  }
  stepDrones(dt){
    for(const s of this.sides){
      const d=s.drone
      if(!d)continue
      const hostAlive=!s.bot&&!s.out&&s.driving!=null&&this.units.some(u=>u.id===s.driving&&u.team===s.team&&u.hp>0&&mobile(u))
      if(!hostAlive){s.drone=null;s.droneInput=null;continue}
      d.left-=dt
      if(d.left<=0){s.drone=null;s.droneInput=null;continue}
      const inp=s.droneInput
      if(inp&&this.time-inp.at<=0.45){
        d.yaw=inp.aim
        d.pitch=inp.pitch
        let th=inp.throttle,st=inp.strafe
        const mag=Math.hypot(th,st)
        if(mag>1){th/=mag;st/=mag}
        const fx=Math.sin(d.yaw),fz=Math.cos(d.yaw)
        const rx=-Math.cos(d.yaw),rz=Math.sin(d.yaw)
        d.x=clamp(d.x+(fx*th+rx*st)*DRONE.speed*dt,4,SIZE-4)
        d.z=clamp(d.z+(fz*th+rz*st)*DRONE.speed*dt,4,SIZE-4)
        d.y+=th*DRONE.speed*Math.sin(d.pitch)*dt
      }
      const ground=height(d.x,d.z)
      d.y=clamp(d.y,ground+DRONE.minAlt,ground+DRONE.maxAlt)
      let hit=false
      for(const v of this.units){
        if(!this.isEnemy(s.team,v.team)||v.hp<=0)continue
        const dy=height(v.x,v.z)+2-d.y
        if((v.x-d.x)**2+(v.z-d.z)**2+dy*dy<=DRONE.hitRadius**2){hit=true;break}
      }
      if(!hit){
        const hIdx=houseIndexAt(d.x,d.z,this.ruined,DRONE.buildingPad)
        if(hIdx>=0){
          const [,,,kind=0]=terrain.houses[hIdx]
          const roofY=height(d.x,d.z)+(kind===8?16:kind>=6?10.5:7.5)
          if(d.y<=roofY)hit=true
        }
      }
      if(hit)this.detonateDrone(s,d)
    }
  }
  stepPickups(){
    if(this.pickupRespawns.length){
      const due=[]
      this.pickupRespawns=this.pickupRespawns.filter(r=>{
        if(r.at<=this.time){due.push(r.kind);return false}
        return true
      })
      for(const kind of due)this.spawnPickup(kind)
    }
    if(!this.pickups.length)return
    for(const s of this.sides){
      if(s.bot||s.out||s.driving==null||s.drone)continue
      const u=this.units.find(v=>v.id===s.driving&&v.team===s.team&&v.hp>0&&mobile(v))
      if(!u||u.spy)continue
      this.pickups=this.pickups.filter(tok=>{
        if(!inRange(u,tok,PICKUP.collectRadius))return true
        if(isAir(u)&&(u.alt||0)>16)return true
        if(tok.kind==='bomb'&&s.bombs<BOMB.cap){
          s.bombs++
          s.stats.pickups++
          this.pickupRespawns.push({kind:'bomb',at:this.time+PICKUP.respawn})
          return false
        }
        if(tok.kind==='drone'&&s.droneAmmo<DRONE.cap){
          s.droneAmmo++
          s.stats.pickups++
          this.pickupRespawns.push({kind:'drone',at:this.time+PICKUP.respawn})
          return false
        }
        return true
      })
    }
  }
  tick(dt){
    if(this.winner!==null||this.paused)return
    this.time+=dt
    for(const s of this.sides){
      s.bombCd=Math.max(0,s.bombCd-dt)
      if(s.bot){
        if(s.driving!=null){s.driving=null;s.input=null}
        if(s.drone){s.drone=null;s.droneInput=null}
      }else if(s.out&&s.drone){
        s.drone=null;s.droneInput=null
      }
    }
    for(const w of this.effects){
      if(w.type==='warning'&&this.time-w.at>=3){
        w.type='boom';w.at=this.time;w.scale=1.75
        this.blastArea(w.team,w.x,w.z,AOE*0.55,80,15,2.3)
        for(const v of this.units)if(this.isEnemy(w.team,v.team)&&inRange(v,w,AOE)){
          this.hurt(v,Math.round(92-35*distance(v,w)/AOE),w.team,{kind:'barrage',weapon:'Artillery Barrage'})
          this.addEffect('boom',w.team,v.x,v.z)
        }
      }
    }
    this.effects=this.effects.filter(e=>e.type==='warning'||this.time-e.at<(e.type==='mg'?.28:e.type==='flame'?.42:e.type==='shot'?.5:e.type==='rocket'?.65:e.type==='collapse'?2.4:1.6))
    this.damageEvents=this.damageEvents.filter(e=>this.time-e.at<1.25)
    for(const u of this.units){
      if(u.hp<=0)continue
      if(u.maxShield>0&&u.shield<u.maxShield&&this.time-u.shieldHit>=SHIELD.delay){
        u.shield=Math.min(u.maxShield,u.shield+SHIELD.regen*dt)
      }
      this.steer(u,dt)
    }
    this.stepDrones(dt)
    this.stepPickups()
    const died=[]
    this.units=this.units.filter(u=>{
      if(u.hp>0)return true
      died.push(u)
      return false
    })
    for(const u of died){
      const owner=this.sides[u.team]
      owner.stats.deaths++
      if(u.lastHit?.team!=null&&this.isEnemy(u.team,u.lastHit.team)){
        const killer=this.sides[u.lastHit.team]
        killer.stats.kills++
        if(u.lastHit.fps){
          killer.stats.fpsKills++
          if(killer.sortie)killer.sortie.kills++
        }
      }
      if(owner.driving===u.id){
        owner.stats.fpsDeaths++
        const remainingMobiles=this.units.filter(v=>v.team===u.team&&v.hp>0&&mobile(v)).length
        owner.lastDeath={
          id:++this.uid,at:round(this.time),kind:u.kind,
          killerTeam:u.lastHit?.team??null,killerKind:u.lastHit?.kind??null,killerWeapon:u.lastHit?.weapon??null,
          sortieKills:owner.sortie?.kills||0,sortieDamage:Math.round(owner.sortie?.damage||0),
          sortieTime:round(Math.max(0,this.time-(owner.sortie?.startedAt??this.time))),
          fpsKills:owner.stats.fpsKills,fpsDeaths:owner.stats.fpsDeaths,
          totalKills:owner.stats.kills,totalDeaths:owner.stats.deaths,
          totalDamage:Math.round(owner.stats.damageDealt),remainingMobiles
        }
        owner.driving=null;owner.input=null;owner.drone=null;owner.droneInput=null;owner.sortie=null
      }
      if(owner.spawnUnit===u.id)owner.spawnUnit=null
      this.addEffect('boom',u.team,u.x,u.z,u.x,u.z,u.kind==='heavy'?1.35:1.1)
    }
    for(const s of this.sides)if(!s.out&&!this.units.some(u=>u.team===s.team&&mobile(u)))this.eliminate(s.team,'All tanks lost')
    this.capture(dt)
    const alive=this.sides.filter(s=>!s.out)
    const aliveGroups=new Set(alive.map(s=>this.groups[s.team]))
    if(aliveGroups.size<=1){
      this.winner=alive[0]?.team??-1
      this.winnerGroup=alive[0]?this.groups[alive[0].team]:-1
      return
    }
    for(const s of alive){
      this.produce(s,dt)
      if(s.bot&&s.nextThink<=this.time){s.nextThink=this.time+8;this.think(s)}
    }
  }
  snapshot(team){
    const s=this.sides[team]
    const visible=this.units.filter(u=>this.sees(team,u))
    const pickups=this.pickups.filter(p=>this.seesPos(team,p,0)).map(({id,kind,x,z})=>({id,kind,x,z}))
    const drones=[]
    for(const o of this.sides){
      const d=o.drone
      if(!d)continue
      const targetExtra=Math.max(0,d.y-height(d.x,d.z)-2.8)
      if(this.isAlly(team,o.team)||this.seesPos(team,d,targetExtra)){
        drones.push({
          team:o.team,x:round(d.x),y:round(d.y),z:round(d.z),yaw:d.yaw,pitch:d.pitch,
          ...(o.team===team?{left:round(d.left)}:{})
        })
      }
    }
    const effects=this.effects.filter(e=>this.isAlly(team,e.team)||e.type==='warning'||s.out||
      visible.some(v=>inRange(v,e,e.type==='collapse'||e.type==='boom'?450:220)||inRange(v,{x:e.tx,z:e.tz},220))||
      drones.some(d=>inRange(d,e,450)))
    return {time:round(this.time),paused:this.paused,pausedBy:this.pausedBy,winner:this.winner,winnerGroup:this.winnerGroup,groups:this.groups,
      points:this.points,driving:s.driving,flying:!!s.drone,loadout:s.loadout,
      bombs:s.bombs,bombCooldown:round(s.bombCd),droneAmmo:s.droneAmmo,
      pickups,drones,
      markers:this.markers.filter(k=>this.isAlly(team,k.team)).map(({id,team,kind,x,z})=>({id,team,kind,x,z})),
      supply:Math.floor(s.cash),storage:s.storage,income:round(s.income),
      demand:round(s.demand),drain:round(s.drain),efficiency:round(s.efficiency),capacity:s.capacity,unitLimit:s.unitLimit,
      spawnPoint:s.spawnPoint,spawnUnit:s.spawnUnit,rallies:s.rallies,
      queue:s.queue.map((q,i)=>({
        kind:q.kind,spent:Math.round(q.spent),cost:q.cost,drain:q.drain,left:round(q.left),active:i<s.capacity,
        ...(q.point!=null?{point:q.point}:{}),...(q.spawnUnit!=null?{spawnUnit:q.spawnUnit}:{}),...(q.x!=null?{x:q.x,z:q.z}:{})
      })),barrage:s.barrage,
      sides:this.sides.map(({bot,out,reason})=>({bot,out,reason})),effects,
      damageEvents:this.damageEvents.filter(e=>e.team===team),
      lastDeath:s.lastDeath,
      stats:this.sides.map(o=>({
        ...o.stats,
        damageDealt:Math.round(o.stats.damageDealt),
        damageTaken:Math.round(o.stats.damageTaken),
        alive:this.units.filter(u=>u.team===o.team&&u.hp>0&&mobile(u)).length
      })),
      ruined:[...this.ruined],craters:this.craters,
      units:visible.map(u=>{
        const ally=this.isAlly(team,u.team)
        if(u.spy&&!ally&&!this.isSpyDetected(team,u)){
          return {
            id:u.id,x:round(u.x),z:round(u.z),team:-1,kind:'house',houseKind:u.houseKind||0,
            yaw:u.yaw,turret:u.yaw,disguised:true,hp:1,maxHp:1,shield:0,maxShield:0,reload:0,speed:0,sight:0
          }
        }
        const detected=u.spy?(ally?this.sides.some((o,oi)=>!o.out&&this.isEnemy(u.team,oi)&&this.isSpyDetected(oi,u)):true):false
        return {
          id:u.id,x:round(u.x),z:round(u.z),team:u.team,kind:u.kind,yaw:u.yaw,turret:u.turret,
          hp:u.hp>0?Math.max(1,Math.round(u.hp)):0,maxHp:u.maxHp,shield:round(u.shield||0),maxShield:u.maxShield||0,reload:round(u.reload),speed:round(u.speed),sight:Math.round(spotting(u)),
          ...(u.alt?{alt:round(u.alt)}:{}),
          ...(isSpy(u)?{spy:!!u.spy,houseKind:u.houseKind||0,...(u.spy&&detected?{detected:true}:{}),...(u.team===team&&u.rally?{rally:u.rally}:{})}:{}),
          ...(TYPES[u.kind].altDamage||TYPES[u.kind].flameDamage?{altReload:round(u.altReload||0)}:{}),
          ...(u.team===team?{goal:u.goal,target:u.target,path:u.path.length?u.path.slice(0,18).map(p=>[Math.round(p.x),Math.round(p.z)]):undefined}:{})
        }
      })}
  }
}
