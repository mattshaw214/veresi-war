import * as T from '/vendor/three.module.js'
import {BASES,terrain,height,surfaceHeight,lineOfSight,houseIndexAt,clamp} from './world.js'
import {TYPES,AOE} from './rules.js'
import {vehicleModel,spyHouseModel,shoeModel,debrisModel,updateTracks,steps,randomSequence} from './drive-models.js'
import {landscape} from './drive-land.js'

const up=new T.Vector3(0,1,0)
const scaleFor={tank:1,scout:.805,heavy:1.168,gun:1,heli:1,dragonbunny:1.12,spyturtle:1.05,house:1}
const sqDist=(a,b)=>(a.x-b.x)**2+(a.z-b.z)**2
const nearShot=(e,u,t)=>(e.type==='shot'||e.type==='mg'||e.type==='rocket')&&e.team===u.team&&sqDist(e,u)<(6+26*Math.max(0,t-e.at))**2

function groundRotation(x,z,craters=null) {
  const normal=new T.Vector3(surfaceHeight(x-2,z,craters)-surfaceHeight(x+2,z,craters),4,surfaceHeight(x,z-2,craters)-surfaceHeight(x,z+2,craters))
  return new T.Quaternion().setFromUnitVectors(up,normal.normalize())
}

// Build a soft, irregular edge once. All smoke, muzzle flashes, contact
// shadows and dust then share two transparent instanced draws.
function plumeTexture() {
  const c=document.createElement('canvas'),size=128
  c.width=c.height=size
  const ctx=c.getContext('2d')
  const rnd=randomSequence(812)
  for(let i=0;i<78;i++){
    const a=6.28*rnd(),r=41*rnd(),x=64+r*Math.cos(a),y=64+r*Math.sin(a),w=14+18*rnd()
    const g=ctx.createRadialGradient(x,y,0,x,y,w)
    g.addColorStop(0,'rgba(255,255,255,.52)')
    g.addColorStop(1,'rgba(255,255,255,0)')
    ctx.fillStyle=g
    ctx.fillRect(x-w,y-w,2*w,2*w)
  }
  return new T.CanvasTexture(c)
}

class Particles {
  constructor(scene,texture,glow=false) {
    const geometry=new T.PlaneGeometry()
    const alpha=new T.InstancedBufferAttribute(new Float32Array(512),1)
    geometry.setAttribute('strength',alpha)
    const material=new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,
      blending:glow?T.AdditiveBlending:T.NormalBlending})
    material.onBeforeCompile=shader=>{
      shader.vertexShader='attribute float strength; varying float opacityScale;\n'+shader.vertexShader
        .replace('#include <begin_vertex>','#include <begin_vertex>\nopacityScale = strength;')
      shader.fragmentShader='varying float opacityScale;\n'+shader.fragmentShader
        .replace('#include <opaque_fragment>','diffuseColor.a *= opacityScale;\n#include <opaque_fragment>')
    }
    const mesh=new T.InstancedMesh(geometry,material,alpha.count)
    mesh.frustumCulled=false
    mesh.count=0
    mesh.renderOrder=glow?5:3
    scene.add(mesh)
    this.mesh=mesh
    this.alpha=alpha
    this.matrix=new T.Matrix4()
    this.scale=new T.Vector3()
    this.position=new T.Vector3()
    this.tint=new T.Color()
  }
  add(x,y,z,w,h,tint,alpha,rotation) {
    const m=this.mesh
    if(alpha<=0||m.count===this.alpha.count)return
    this.matrix.compose(this.position.set(x,y,z),rotation,this.scale.set(w,h,1))
    m.setMatrixAt(m.count,this.matrix)
    m.setColorAt(m.count,this.tint.set(tint))
    this.alpha.setX(m.count++,alpha)
  }
  upload() {
    this.mesh.visible=this.mesh.count>0
    if(!this.mesh.visible)return
    this.mesh.instanceMatrix.needsUpdate=this.mesh.instanceColor.needsUpdate=this.alpha.needsUpdate=true
  }
}

class BattleEffects {
  constructor(scene) {
    const texture=plumeTexture()
    this.smoke=new Particles(scene,texture)
    this.flash=new Particles(scene,texture,true)
    this.tracers=new T.InstancedMesh(new T.CylinderGeometry(1,1,1,6),new T.MeshBasicMaterial({color:0xffffff}),512)
    this.tracers.frustumCulled=false
    this.tracers.count=0
    scene.add(this.tracers)
    this.ring=new T.Mesh(new T.CylinderGeometry(AOE,AOE,6,96,1,true),
      new T.MeshBasicMaterial({side:T.DoubleSide,transparent:true,depthWrite:false,color:0xff6935}))
    scene.add(this.ring)
    // Dynamic 3D tumbling debris chunks for blasted houses & shell craters
    this.debris=new T.InstancedMesh(debrisModel(),new T.MeshLambertMaterial({vertexColors:true}),384)
    this.debris.frustumCulled=false
    this.debris.count=0
    this.debris.castShadow=true
    scene.add(this.debris)
    // Ground shockwave rings for crisp visual "bang"
    const swGeo=new T.RingGeometry(0.68,1.0,28)
    swGeo.rotateX(-Math.PI/2)
    this.shockwaves=new T.InstancedMesh(swGeo,new T.MeshBasicMaterial({color:0xffd996,transparent:true,opacity:0.55,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending}),32)
    this.shockwaves.frustumCulled=false
    this.shockwaves.count=0
    this.shockwaves.renderOrder=4
    scene.add(this.shockwaves)
    // Dynamic muzzle / blast flash light
    this.light=new T.PointLight(0xffa43c,0,85,1.5)
    scene.add(this.light)
    this.tmpM=new T.Matrix4()
    this.tmpQ=new T.Quaternion()
    this.tmpE=new T.Euler()
    this.tmpV=new T.Vector3()
    this.tmpS=new T.Vector3()
    this.tmpC=new T.Color()
  }
  begin(camera) {
    this.camera=camera
    this.smoke.mesh.count=this.flash.mesh.count=this.tracers.count=this.debris.count=this.shockwaves.count=0
    this.ring.visible=false
    this.light.intensity=0
    this.lightScore=0
  }
  addLight(x,y,z,intensity,eye) {
    const d=Math.hypot(x-eye.x,z-eye.z)
    const score=intensity/(1+d*0.04)
    if(score>this.lightScore){
      this.lightScore=score
      this.light.position.set(x,y,z)
      this.light.intensity=intensity
    }
  }
  addDebris(x,y,z,rx,ry,rz,s,color) {
    if(this.debris.count>=384)return
    this.tmpQ.setFromEuler(this.tmpE.set(rx,ry,rz))
    this.tmpM.compose(this.tmpV.set(x,y,z),this.tmpQ,this.tmpS.set(s,s,s))
    this.debris.setMatrixAt(this.debris.count,this.tmpM)
    this.debris.setColorAt(this.debris.count++,this.tmpC.set(color))
  }
  addShockwave(x,y,z,radius) {
    if(this.shockwaves.count>=32)return
    this.tmpM.makeScale(radius,1,radius).setPosition(x,y,z)
    this.shockwaves.setMatrixAt(this.shockwaves.count++,this.tmpM)
  }
  streak(start,end,width,color) {
    if(this.tracers.count>=512)return
    const direction=end.clone().sub(start),length=direction.length()
    const rotation=new T.Quaternion().setFromUnitVectors(up,direction.normalize())
    const m=new T.Matrix4().compose(start.clone().lerp(end,.5),rotation,new T.Vector3(width,length,width))
    this.tracers.setMatrixAt(this.tracers.count,m)
    this.tracers.setColorAt(this.tracers.count++,new T.Color(color))
  }
  exhaust(unit,actor,scale,time,detail) {
    const {x,z,yaw,speed=0}=unit, y=actor.position.y
    const groundY=height(x,z)
    const air=!!(TYPES[unit.kind]?.air||TYPES[unit.kind]?.glider)
    if(air) {
      const flat=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-Math.PI/2)
      const shadowScale=Math.max(0.55,1-(unit.alt||0)/85)
      this.smoke.add(x,groundY+.14,z,7.2*shadowScale,8.8*shadowScale,0x1d1a14,.42*shadowScale,flat)
      const face=this.camera.quaternion
      if(unit.hp<unit.maxHp*.45)for(let k=0;k<7;k++){
        const t=(time*.65+k/7)%1
        this.smoke.add(x-Math.sin(yaw)*(2+t*6),y+2.5+t*4,z-Math.cos(yaw)*(2+t*6),1.8+t*4,1.8+t*4,0x36322d,.82*(1-t),face)
      }
      return
    }
    const tilt=actor.quaternion.clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-Math.PI/2))
    this.smoke.add(x,y+.103,z,6.37*scale,9.79*scale,0x211c14,.65,tilt)
    const face=this.camera.quaternion
    if(unit.kind!=='gun' && Math.abs(speed)>1 && detail) {
      const fx=Math.sin(yaw),fz=Math.cos(yaw)
      for(let k=0;k<14;k++) {
        const t=(k/14+time*.834)%1
        const s=(k%2?1:-1)*scale*(1.46+t*1.73)
        const d=(3.01+t*Math.abs(speed)*.97)*Math.sign(speed)
        const a=x-fx*d+fz*s,b=z-fz*d-fx*s
        this.smoke.add(a,height(a,b)+.46+t*1.1,b,1.58+4.46*t,1.25+3.46*t,0xc3ac84,.27*(1-t)*Math.min(1,Math.abs(speed)/7),face)
      }
    }
    if(unit.hp<unit.maxHp*.43)for(let k=0;k<7;k++){
      const t=(time*.48+k/7)%1
      this.smoke.add(x+2.25*t-Math.sin(yaw)*2,y+2+t*7,z-Math.cos(yaw)*2,2+t*4,2+t*4,0x3e3a32,.87*(1-t),face)
    }
  }
  shot(effect,t) {
    const {x,z,tx,tz}=effect
    const start=new T.Vector3(x,height(x,z)+2.42,z),end=new T.Vector3(tx,height(tx,tz)+1.4,tz)
    const delta=end.clone().sub(start)
    const dist=Math.max(1,delta.length())
    const dir=delta.clone().normalize()
    const side=new T.Vector3(-dir.z,0,dir.x)
    const muzzle=start.clone().addScaledVector(dir,Math.min(dist,5.86))
    const face=this.camera.quaternion
    if(t<.28) {
      const head=Math.min((t+.025)*5.8,1),tail=Math.max(0,head-Math.min(.62,48/dist))
      this.streak(muzzle.clone().lerp(end,tail),muzzle.clone().lerp(end,head),.16,0xffe48f)
      const p=muzzle.clone().lerp(end,head)
      this.flash.add(p.x,p.y,p.z,2.3,2.3,0xffcf5c,.95,face)
    }
    if(t<.18) {
      const k=1-t/.18
      this.flash.add(muzzle.x,muzzle.y,muzzle.z,9.4,8.6,0xff9e2c,1.6*k,face)
      this.flash.add(muzzle.x,muzzle.y,muzzle.z,4.2,4.2,0xffffe4,1.8*k,face)
      // Side muzzle-brake gas jets
      for(const s of [-1,1]){
        const jet=muzzle.clone().addScaledVector(side,s*(1.4+t*14))
        this.flash.add(jet.x,jet.y,jet.z,3.6,2.4,0xffb544,1.15*k,face)
      }
      this.addLight(muzzle.x,muzzle.y+1.2,muzzle.z,90*k,this.camera.position)
      this.addShockwave(muzzle.x,height(muzzle.x,muzzle.z)+0.22,muzzle.z,2.2+t*36)
    }
    // Billowing propellant blast cloud + ground dust kickup under barrel
    const k=2.8+t*13
    this.smoke.add(muzzle.x+dir.x*t*8,muzzle.y+t*3.2,muzzle.z+dir.z*t*8,k,k*.85,0xd2c3a4,.72*(1-t/.5),face)
    this.smoke.add(muzzle.x+side.x*2.4,height(muzzle.x,muzzle.z)+.9+t*2.4,muzzle.z+side.z*2.4,k*.9,k*.65,0xbda77e,.48*(1-t/.5),face)
    this.smoke.add(muzzle.x-side.x*2.4,height(muzzle.x,muzzle.z)+.9+t*2.4,muzzle.z-side.z*2.4,k*.9,k*.65,0xbda77e,.48*(1-t/.5),face)
  }
  explosion(e,t) {
    const {x,z}=e,y=height(x,z)+1.1
    const collapse=e.type==='collapse',big=e.type==='boom'||collapse
    const scMul=clamp(e.scale||1,0.8,1.9)
    const r=(collapse?1.42:big?1.18:.72)*(0.7+0.3*scMul)
    const life=collapse?2.4:1.6
    const rnd=randomSequence(e.id*51),face=this.camera.quaternion
    if(t<.28){
      const k=1-t/.28
      this.addLight(x,y+3.5,z,(collapse?140:big?120:65)*k,this.camera.position)
      this.addShockwave(x,height(x,z)+0.24,z,(3+t*(collapse?58:big?48:32))*r)
    }
    const puffs=collapse?18:big?14:8
    for(let i=0;i<puffs;i++){
      const a=i*2.36,s=rnd()*.72+.62
      const x0=x+Math.sin(a)*r*(.8+4.6*t)*s,z0=z+Math.cos(a)*r*(.8+4.6*t)*s
      const d=(2.8+9.5*Math.sqrt(t))*s*r
      const y0=y+r*(1.1+8.5*t)*s
      const smokeCol=collapse?(i%3===0?0x9e6a50:i%2?0x6c6358:0x423d37):(i%2?0x685b4d:0x36322d)
      this.smoke.add(x0+t*1.5,y0,z0,d,d,smokeCol,.9*(1-t/life),face)
      if(t<.72){
        this.flash.add(x0,y0-.6,z0,d*1.35,d*1.45,i%3?0xff7a1f:0xffdd52,1.05*(1-t/.72),face)
        const v=7+rnd()*22
        const pos=new T.Vector3(Math.sin(a)*v*r,(rnd()*26+8)*r,Math.cos(a)*v*r)
        const origin=new T.Vector3(x,y-15*t*t,z)
        this.streak(origin.clone().addScaledVector(pos,t),origin.addScaledVector(pos,t+.068),.11*r,0xffd058)
      }
    }
    // 3D tumbling masonry / terracotta / dirt chunks launched on gravity arcs
    const chunks=collapse?26:big?18:10
    const palette=collapse?[0x9c4b35,0xd9ccb2,0x6a6257,0x4c3728,0x3c3731]:[0x594836,0x3d352c,0x7d6c51,0x2c2722]
    for(let i=0;i<chunks;i++){
      const a=rnd()*6.283, spd=(5+rnd()*18)*r, vy=(9+rnd()*17)*r
      const dy=vy*t-9.8*t*t
      const px=x+Math.sin(a)*spd*t, pz=z+Math.cos(a)*spd*t
      const py=height(px,pz)+0.3+Math.max(0,dy)
      const sc=(collapse?.58+rnd()*.9:.32+rnd()*.55)*(1-t/life*.4)
      const spin=t*(4+rnd()*9)
      this.addDebris(px,py,pz,spin,spin*1.3,spin*.7,sc,palette[i%palette.length])
    }
    if(t<.34){
      this.flash.add(x,y+1.4,z,19*r,17*r,0xfff3b0,1.6*(1-t/.34),face)
    }
  }
  mgShot(effect,t,state) {
    const {x,z,tx,tz}=effect
    const shooter=state.units.find(u=>u.team===effect.team&&TYPES[u.kind]?.air&&sqDist(u,effect)<900)
    const startY=height(x,z)+(shooter?.alt?shooter.alt+0.9:17)
    const start=new T.Vector3(x,startY,z),end=new T.Vector3(tx,height(tx,tz)+1.2,tz)
    const delta=end.clone().sub(start),dist=Math.max(1,delta.length()),dir=delta.clone().normalize()
    const muzzle=start.clone().addScaledVector(dir,Math.min(dist,4.8))
    const face=this.camera.quaternion
    if(t<.22) {
      const head=Math.min((t+.02)*6.8,1),tail=Math.max(0,head-Math.min(.5,36/dist))
      this.streak(muzzle.clone().lerp(end,tail),muzzle.clone().lerp(end,head),.085,0xfff08a)
    }
    if(t<.09) {
      const k=1-t/.09
      this.flash.add(muzzle.x,muzzle.y,muzzle.z,3.4,3.4,0xffd058,1.35*k,face)
    }
  }
  rocketSalvo(effect,t,state) {
    const {x,z,tx,tz}=effect
    const shooter=state.units.find(u=>u.team===effect.team&&(TYPES[u.kind]?.air||TYPES[u.kind]?.glider)&&sqDist(u,effect)<1600)
    const isTwin=shooter?!!TYPES[shooter.kind]?.air:true
    const startY=height(x,z)+(shooter?.alt?shooter.alt+(isTwin?1.2:3.2):isTwin?17:3.2)
    const start=new T.Vector3(x,startY,z),end=new T.Vector3(tx,height(tx,tz)+1.3,tz)
    const delta=end.clone().sub(start),dist=Math.max(1,delta.length()),dir=delta.clone().normalize()
    const side=new T.Vector3(-dir.z,0,dir.x)
    const face=this.camera.quaternion
    if(t<.42) {
      const head=Math.min((t+.03)*3.2,1),tail=Math.max(0,head-Math.min(.42,42/dist))
      for(const s of (isTwin?[-2.0,2.0]:[-1.35])) {
        const s0=start.clone().addScaledVector(side,s)
        const pTail=s0.clone().lerp(end,tail),pHead=s0.clone().lerp(end,head)
        this.streak(pTail,pHead,.2,0xff9933)
        this.flash.add(pHead.x,pHead.y,pHead.z,3.1,3.1,0xffe484,1.15,face)
        this.smoke.add(pTail.x,pTail.y,pTail.z,2.3+t*4,2.3+t*4,0xd8d2c4,.58*(1-t/.45),face)
      }
    }
  }
  flameJet(effect,t,state) {
    const {x,z,tx,tz}=effect
    const shooter=state.units.find(u=>u.team===effect.team&&TYPES[u.kind]?.flameDamage&&sqDist(u,effect)<1200)
    const startY=height(x,z)+(shooter?.alt||0)+3.65
    const start=new T.Vector3(x,startY,z),end=new T.Vector3(tx,height(tx,tz)+1.6,tz)
    const dir=end.clone().sub(start)
    const dist=Math.max(12,Math.min(105,dir.length()))
    dir.normalize()
    const mouth=start.clone().addScaledVector(dir,2.1)
    const side=new T.Vector3(-dir.z,0,dir.x)
    const rnd=randomSequence(effect.id*37)
    const face=this.camera.quaternion
    const fade=clamp(1-t/0.42,0,1)
    if(fade<=0)return
    this.addLight(mouth.x+dir.x*10,mouth.y+1.2,mouth.z+dir.z*10,120*fade,this.camera.position)
    for(let i=0;i<18;i++) {
      const p=clamp((i/18+t*2.4)%1,0,1)
      const reach=p*dist
      const spread=(0.55+p*5.2)*(rnd()-0.5)*2
      const rise=p*3.2+(rnd()-0.35)*p*3.4
      const px=mouth.x+dir.x*reach+side.x*spread
      const py=mouth.y+dir.y*reach+rise
      const pz=mouth.z+dir.z*reach+side.z*spread
      const sz=(1.8+p*6.2)*(0.75+rnd()*0.5)
      const col=p<0.22?0xfff6b8:p<0.58?0xff941e:0xe83b12
      this.flash.add(px,py,pz,sz,sz,col,(1.25-p*0.75)*fade,face)
      if(p>0.48)this.smoke.add(px,py+1.2,pz,sz*1.1,sz*1.1,0x44352d,.42*(1-p)*fade,face)
    }
  }
  finish(state) {
    for(const e of state.effects) {
      const t=Math.max(0,state.time-e.at)
      if(e.type==='shot')this.shot(e,t)
      if(e.type==='mg')this.mgShot(e,t,state)
      if(e.type==='rocket')this.rocketSalvo(e,t,state)
      if(e.type==='flame')this.flameJet(e,t,state)
      if(e.type==='hit'||e.type==='boom'||e.type==='collapse')this.explosion(e,t)
      if(e.type==='warning') {
        this.ring.visible=true
        this.ring.position.set(e.x,height(e.x,e.z)+2,e.z)
        this.ring.material.opacity=.19+.13*Math.cos(t*9)
      }
    }
    this.tracers.visible=this.tracers.count>0
    if(this.tracers.visible)this.tracers.instanceMatrix.needsUpdate=this.tracers.instanceColor.needsUpdate=true
    this.debris.visible=this.debris.count>0
    if(this.debris.visible)this.debris.instanceMatrix.needsUpdate=this.debris.instanceColor.needsUpdate=true
    this.shockwaves.visible=this.shockwaves.count>0
    if(this.shockwaves.visible)this.shockwaves.instanceMatrix.needsUpdate=true
    this.smoke.upload()
    this.flash.upload()
  }
}

export class Drive {
  constructor(canvas,groundCanvas) {
    this.canvas=canvas
    this.renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'})
    this.renderer.shadowMap.enabled=true
    this.renderer.shadowMap.type=T.PCFShadowMap
    this.scene=new T.Scene()
    this.camera=new T.PerspectiveCamera(55,1,.25,2250)
    this.land=landscape(this.scene,groundCanvas)
    this.effects=new BattleEffects(this.scene)
    this.actors=new Map()
    this.geometry=new Map()
    this.pickups=new Map()
    this.drones=new Map()
    this.markers=new Map()
    this.pickupAssets={
      coreGeo:new T.OctahedronGeometry(2.5,0),
      ringGeo:new T.TorusGeometry(3.8,0.32,8,28),
      beamGeo:new T.CylinderGeometry(0.32,1.65,38,12,1,true),
      bombMat:new T.MeshStandardMaterial({color:0xffc13b,emissive:0xe86210,emissiveIntensity:1.1,roughness:0.25,metalness:0.4}),
      bombRingMat:new T.MeshBasicMaterial({color:0xfff094,transparent:true,opacity:0.95}),
      bombBeamMat:new T.MeshBasicMaterial({color:0xffa834,transparent:true,opacity:0.34,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending}),
      droneMat:new T.MeshStandardMaterial({color:0x5ce8ff,emissive:0x149ad0,emissiveIntensity:1.1,roughness:0.2,metalness:0.45}),
      droneRingMat:new T.MeshBasicMaterial({color:0xc4faff,transparent:true,opacity:0.95}),
      droneBeamMat:new T.MeshBasicMaterial({color:0x4ce0ff,transparent:true,opacity:0.34,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending})
    }
    this.markerAssets={
      beamGeo:new T.CylinderGeometry(0.55,2.4,120,14,1,true),
      ringGeo:new T.TorusGeometry(5.4,0.38,8,28),
      tipGeo:new T.OctahedronGeometry(2.8,0),
      rallyBeam:new T.MeshBasicMaterial({color:0xe5c27b,transparent:true,opacity:0.38,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending}),
      dangerBeam:new T.MeshBasicMaterial({color:0xff5a45,transparent:true,opacity:0.4,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending}),
      meetBeam:new T.MeshBasicMaterial({color:0x6ec8ff,transparent:true,opacity:0.38,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending}),
      rallyTip:new T.MeshStandardMaterial({color:0xf0d48a,emissive:0xc8962e,emissiveIntensity:1.15,roughness:0.28,metalness:0.35}),
      dangerTip:new T.MeshStandardMaterial({color:0xff8b78,emissive:0xc43b2e,emissiveIntensity:1.2,roughness:0.28,metalness:0.3}),
      meetTip:new T.MeshStandardMaterial({color:0xb7e6ff,emissive:0x2f8fc4,emissiveIntensity:1.15,roughness:0.28,metalness:0.35})
    }
    this.markerAssets.ringGeo.rotateX(Math.PI/2)
    this.droneAssets={
      bodyGeo:new T.BoxGeometry(1.5,0.45,2.4),
      wingGeo:new T.BoxGeometry(3.4,0.14,0.6),
      rotorGeo:new T.CircleGeometry(0.85,12),
      noseGeo:new T.SphereGeometry(0.28,10,8),
      rotorMat:new T.MeshBasicMaterial({color:0xdff7ff,transparent:true,opacity:0.42,side:T.DoubleSide,depthWrite:false}),
      noseMat:new T.MeshBasicMaterial({color:0xfff078})
    }
    this.droneAssets.rotorGeo.rotateX(-Math.PI/2)
    this.heliBlurGeo=new T.CircleGeometry(5.9,24)
    this.heliBlurGeo.rotateX(-Math.PI/2)
    this.heliBlurMat=new T.MeshBasicMaterial({color:0x1f2622,transparent:true,opacity:0.22,side:T.DoubleSide,depthWrite:false})
    this.shoe=shoeModel()
    this.armor=new T.MeshStandardMaterial({vertexColors:true,metalness:.245,roughness:.693})
    this.resize()
  }
  resize() {
    const box=this.canvas.getBoundingClientRect()
    this.width=Math.max(1,Math.round(box.width))
    this.height=Math.max(1,Math.round(box.height))
    this.camera.aspect=this.width/this.height
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,Math.max(1,Math.sqrt(2350000/(this.width*this.height)))))
    this.renderer.setSize(this.width,this.height,false)
  }
  createActor(u,key,detail) {
    const isDisguisedHouse=u.kind==='house'||(u.kind==='spyturtle'&&u.spy)
    if(!this.geometry.has(key)){
      if(isDisguisedHouse){
        const ally=u.kind==='spyturtle'&&u.team>=0
        this.geometry.set(key,spyHouseModel(u.houseKind||0,ally?BASES[u.team].color:null,detail,ally))
      }else{
        this.geometry.set(key,vehicleModel(u.kind,BASES[u.team].color,detail))
      }
    }
    const raw=this.geometry.get(key)
    const meta=raw[raw.length-1]?.px!=null?raw[raw.length-1]:null
    const geos=meta?raw.slice(0,-1):raw
    const parts=geos.map(g=>{
      const part=new T.Mesh(g,this.armor)
      part.castShadow=part.receiveShadow=true
      return part
    })
    const [body,turret,barrel,mainRotor,tailRotor]=parts
    body.scale.setScalar(scaleFor[u.kind]||1)
    if(isDisguisedHouse) {
      if(turret&&meta) {
        turret.position.set(meta.px,meta.py,meta.pz)
        body.add(turret)
      }
      if(barrel) body.add(barrel)
    }else if(u.kind==='heli') {
      body.add(turret)
      turret.position.set(0,0.92,3.65)
      turret.add(barrel)
      if(mainRotor) {
        mainRotor.position.set(0,3.68,0.25)
        const blur=new T.Mesh(this.heliBlurGeo,this.heliBlurMat)
        blur.position.y=0.05
        mainRotor.add(blur)
        body.add(mainRotor)
      }
      if(tailRotor) {
        tailRotor.position.set(0.42,2.95,-7.32)
        body.add(tailRotor)
      }
    }else if(u.kind==='dragonbunny') {
      body.add(turret)
      turret.position.set(0,3.65,0.65)
      turret.add(barrel)
      if(mainRotor) {
        mainRotor.position.set(0.92,2.95,-0.35)
        body.add(mainRotor)
      }
      if(tailRotor) {
        tailRotor.position.set(-0.92,2.95,-0.35)
        body.add(tailRotor)
      }
    }else if(u.kind==='spyturtle') {
      body.add(turret)
      turret.position.set(0,2.25,2.95)
      turret.add(barrel)
      if(mainRotor) {
        mainRotor.position.set(0,2.0,0)
        body.add(mainRotor)
      }
      if(tailRotor) {
        tailRotor.position.set(0,2.0,0)
        body.add(tailRotor)
      }
    }else{
      body.add(turret)
      turret.position.y=1.74
      turret.add(barrel)
    }
    let tracks
    if(detail&&!isDisguisedHouse&&u.kind!=='gun'&&u.kind!=='heli'&&u.kind!=='dragonbunny'&&u.kind!=='spyturtle') {
      tracks=new T.InstancedMesh(this.shoe,this.armor,steps*2)
      tracks.castShadow=tracks.receiveShadow=true
      tracks.frustumCulled=false
      body.add(tracks)
    }
    this.scene.add(body)
    const actor={body,turret,barrel,mainRotor,tailRotor,tracks,key,offset:0}
    this.actors.set(u.id,actor)
    return actor
  }
  removeActor(id) {
    const actor=this.actors.get(id)
    actor.tracks?.dispose()
    this.scene.remove(actor.body)
    this.actors.delete(id)
  }
  updateActor(u,own,state,pitch,distance) {
    const detail=own||distance<46
    const isDisguisedHouse=u.kind==='house'||(u.kind==='spyturtle'&&u.spy)
    const key=isDisguisedHouse
      ?`spyhouse-${u.kind==='house'?'foe':u.team}-${u.houseKind||0}-${detail}`
      :`${u.kind}-${u.team}-${detail}`
    let a=this.actors.get(u.id)
    if(a?.key!==key) {
      if(a)this.removeActor(u.id)
      a=this.createActor(u,key,detail)
    }
    const {body,turret,barrel,mainRotor,tailRotor,tracks}=a,scale=scaleFor[u.kind]||1
    if(isDisguisedHouse) {
      body.position.set(u.x,surfaceHeight(u.x,u.z,state.craters),u.z)
      body.quaternion.identity()
      body.rotateY(u.yaw)
      if(turret)turret.rotation.y=u.turret-u.yaw
      return
    }
    if(u.kind==='spyturtle') {
      const moving=Math.abs(u.speed||0)>0.6
      const stride=moving?Math.sin(state.time*7.2+u.id):0
      const bob=moving?Math.abs(stride)*0.18:0
      body.position.set(u.x,surfaceHeight(u.x,u.z,state.craters)+bob,u.z)
      body.quaternion.copy(groundRotation(u.x,u.z,state.craters))
      body.rotateY(u.yaw)
      if(moving)body.rotateZ(stride*0.035)
      turret.rotation.y=clamp(Math.atan2(Math.sin(u.turret-u.yaw),Math.cos(u.turret-u.yaw)),-1.35,1.35)
      const shot=state.effects.find(e=>nearShot(e,u,state.time))
      const recoil=shot?clamp(1-(state.time-shot.at)/.3,0,1):0
      barrel.position.set(0,0,-0.25*recoil*recoil)
      barrel.rotation.x=own?clamp(-pitch,-0.32,0.22):0
      if(mainRotor)mainRotor.rotation.x=stride*0.32
      if(tailRotor)tailRotor.rotation.x=-stride*0.32
      this.effects.exhaust(u,body,scale,state.time,detail)
      return
    }
    if(u.kind==='heli') {
      const bob=Math.sin(state.time*2.6+u.id)*0.24
      body.position.set(u.x,surfaceHeight(u.x,u.z,state.craters)+(u.alt||18)+bob,u.z)
      body.quaternion.identity()
      body.rotateY(u.yaw)
      // Gentle forward nose dip while flying forward
      const fwdTilt=clamp((u.speed||0)/32,-1,1)*0.14
      body.rotateX(fwdTilt)
      turret.rotation.y=u.turret-u.yaw
      barrel.position.set(0,-0.08,0.22)
      barrel.rotation.x=own?clamp(-pitch,-0.45,0.9):0.2
      if(mainRotor)mainRotor.rotation.y=state.time*24+u.id
      if(tailRotor)tailRotor.rotation.x=state.time*36
      this.effects.exhaust(u,body,scale,state.time,detail)
      return
    }
    if(u.kind==='dragonbunny') {
      const alt=u.alt||0
      const moving=Math.abs(u.speed||0)>1.5
      const airborne=alt>1.2
      // Joyful bunny hop when bounding on ground, gentle glide bob when flying!
      const hop=airborne?Math.sin(state.time*4.5+u.id)*0.32:(moving?Math.abs(Math.sin(state.time*8.5+u.id))*1.35:0)
      body.position.set(u.x,surfaceHeight(u.x,u.z,state.craters)+alt+hop,u.z)
      body.quaternion.identity()
      body.rotateY(u.yaw)
      if(moving)body.rotateX(airborne?0.12:Math.sin(state.time*8.5+u.id)*0.11)
      turret.rotation.y=u.turret-u.yaw
      const shot=state.effects.find(e=>nearShot(e,u,state.time))
      const recoil=shot?clamp(1-(state.time-shot.at)/.36,0,1):0
      barrel.position.set(0,0,-0.45*recoil*recoil)
      barrel.rotation.x=own?clamp(-pitch,-0.45,0.65):0
      // Flapping dragon wings! Fast energetic beats when airborne, gentle flutter when hopping
      const flapFreq=airborne?11.5:moving?7.5:2.2
      const flapAmp=airborne?0.62:moving?0.34:0.12
      const flap=Math.sin(state.time*flapFreq+u.id)*flapAmp+(airborne?0.12:-0.25)
      if(mainRotor)mainRotor.rotation.z=flap
      if(tailRotor)tailRotor.rotation.z=-flap
      this.effects.exhaust(u,body,scale,state.time,detail)
      return
    }
    if(tracks) {
      const move=(u.x-body.position.x)*Math.sin(u.yaw)+(u.z-body.position.z)*Math.cos(u.yaw)
      if(Math.abs(move)<40)a.offset+=move/scale
      updateTracks(tracks,a.offset)
    }
    const shot=state.effects.find(e=>nearShot(e,u,state.time))
    const recoil=shot?clamp(1-(state.time-shot.at)/.42,0,1):0
    body.position.set(u.x,surfaceHeight(u.x,u.z,state.craters),u.z)
    body.quaternion.copy(groundRotation(u.x,u.z,state.craters))
    body.rotateY(u.yaw)
    if(recoil>0&&u.kind!=='gun')body.rotateX(-0.048*recoil*recoil)
    turret.rotation.y=u.turret-u.yaw
    barrel.position.set(0,.68,1.68-.98*recoil**2)
    const slope=Math.atan((surfaceHeight(u.x+Math.sin(u.turret)*2,u.z+Math.cos(u.turret)*2,state.craters)
      -surfaceHeight(u.x-Math.sin(u.turret)*2,u.z-Math.cos(u.turret)*2,state.craters))/4)
    barrel.rotation.x=own?clamp(slope-pitch-.03,-.33,.115):-.017
    this.effects.exhaust(u,body,scale,state.time,detail)
  }
  syncPickups(state) {
    const seen=new Set()
    for(const tok of state.pickups||[]) {
      seen.add(tok.id)
      let g=this.pickups.get(tok.id)
      if(!g) {
        g=new T.Group()
        const isBomb=tok.kind==='bomb'
        const core=new T.Mesh(this.pickupAssets.coreGeo,isBomb?this.pickupAssets.bombMat:this.pickupAssets.droneMat)
        const ring=new T.Mesh(this.pickupAssets.ringGeo,isBomb?this.pickupAssets.bombRingMat:this.pickupAssets.droneRingMat)
        ring.rotation.x=Math.PI/2
        const beam=new T.Mesh(this.pickupAssets.beamGeo,isBomb?this.pickupAssets.bombBeamMat:this.pickupAssets.droneBeamMat)
        beam.position.y=18.5
        g.add(core,ring,beam)
        g.userData={core,ring}
        this.scene.add(g)
        this.pickups.set(tok.id,g)
      }
      const gy=surfaceHeight(tok.x,tok.z,state.craters)
      const bob=Math.sin(state.time*3.2+tok.id)*0.85
      g.position.set(tok.x,gy+3.4+bob,tok.z)
      g.userData.core.rotation.y=state.time*2.1+tok.id
      g.userData.core.rotation.x=state.time*0.9
      g.userData.ring.rotation.z=-state.time*2.6
    }
    for(const [id,g] of this.pickups) {
      if(!seen.has(id)) {
        this.scene.remove(g)
        this.pickups.delete(id)
      }
    }
  }
  syncMarkers(state) {
    const seen=new Set()
    const look=kind=>kind==='danger'?['dangerBeam','dangerTip']:kind==='rally'?['rallyBeam','rallyTip']:['meetBeam','meetTip']
    for(const mark of state.markers||[]) {
      seen.add(mark.id)
      let g=this.markers.get(mark.id)
      if(!g) {
        const [beamKey,tipKey]=look(mark.kind)
        g=new T.Group()
        const beam=new T.Mesh(this.markerAssets.beamGeo,this.markerAssets[beamKey])
        beam.position.y=60
        const ring=new T.Mesh(this.markerAssets.ringGeo,this.markerAssets[beamKey])
        ring.position.y=0.4
        const tip=new T.Mesh(this.markerAssets.tipGeo,this.markerAssets[tipKey])
        tip.position.y=118
        g.add(beam,ring,tip)
        g.userData={tip,ring}
        this.scene.add(g)
        this.markers.set(mark.id,g)
      }
      const gy=surfaceHeight(mark.x,mark.z,state.craters)
      g.position.set(mark.x,gy,mark.z)
      g.userData.tip.rotation.y=state.time*1.6+mark.id
      g.userData.ring.rotation.z=state.time*0.8
    }
    for(const [id,g] of this.markers) {
      if(!seen.has(id)) {
        this.scene.remove(g)
        this.markers.delete(id)
      }
    }
  }
  syncDrones(state) {
    const seen=new Set()
    for(const d of state.drones||[]) {
      seen.add(d.team)
      let g=this.drones.get(d.team)
      if(!g) {
        g=new T.Group()
        const hullMat=new T.MeshStandardMaterial({color:BASES[d.team].color,roughness:0.4,metalness:0.35})
        const body=new T.Mesh(this.droneAssets.bodyGeo,hullMat)
        const wings=new T.Mesh(this.droneAssets.wingGeo,hullMat)
        const nose=new T.Mesh(this.droneAssets.noseGeo,this.droneAssets.noseMat)
        nose.position.set(0,0.05,1.25)
        const rotors=[]
        for(const [rx,rz] of [[-1.55,0.75],[1.55,0.75],[-1.55,-0.75],[1.55,-0.75]]) {
          const r=new T.Mesh(this.droneAssets.rotorGeo,this.droneAssets.rotorMat)
          r.position.set(rx,0.34,rz)
          g.add(r)
          rotors.push(r)
        }
        g.add(body,wings,nose)
        g.userData={rotors}
        this.scene.add(g)
        this.drones.set(d.team,g)
      }
      g.position.set(d.x,d.y,d.z)
      g.rotation.set(-d.pitch,d.yaw,0,'YXZ')
      for(const r of g.userData.rotors)r.rotation.y=state.time*28
    }
    for(const [team,g] of this.drones) {
      if(!seen.has(team)) {
        this.scene.remove(g)
        this.drones.delete(team)
      }
    }
  }
  render(state,id,aimYaw,pitch=-.08,zoom=false,myTeam=null) {
    const u=state.units.find(v=>v.id===id)
    const myDrone=state.flying&&myTeam!=null?(state.drones||[]).find(d=>d.team===myTeam):null
    const isHeli=!myDrone&&u&&TYPES[u.kind]?.air
    const isGlider=!myDrone&&u&&TYPES[u.kind]?.glider
    const isSpyHouse=!myDrone&&u&&u.kind==='spyturtle'&&u.spy
    const focus=myDrone||u
    if(!focus)return []
    if(this.width===1||this.height===1)this.resize()
    const {camera}=this
    const targetFov=myDrone?66:isSpyHouse?(zoom?18:64):(isHeli||isGlider)?(zoom?22:62):(zoom?16:55)
    if(camera.fov!==targetFov) {
      camera.fov=targetFov
      camera.updateProjectionMatrix()
    }
    const shot=!myDrone&&u?state.effects.find(e=>nearShot(e,u,state.time)):null
    const kick=shot?clamp(1-(state.time-shot.at)/.34,0,1)**2:0
    // Dynamic proximity camera shake from cannon recoil + nearby shell impacts & building collapses
    let shake=kick*(zoom?0.008:0.018)
    for(const e of state.effects){
      if(e.type!=='boom'&&e.type!=='collapse'&&e.type!=='hit')continue
      const age=state.time-e.at
      if(age<0||age>0.7)continue
      const d=Math.sqrt(sqDist(focus,e))
      if(d>240)continue
      const scMul=clamp(e.scale||1,0.8,1.9)
      const mag=(e.type==='collapse'?0.032:e.type==='boom'?0.026*scMul:0.014)*(1-age/0.7)/(1+d/38)
      shake+=mag
    }
    const shakeYaw=Math.sin(state.time*79)*shake
    const shakePitch=Math.cos(state.time*67)*shake
    if(myDrone) {
      const length=9.5
      const x=myDrone.x-Math.sin(aimYaw)*length*Math.cos(pitch)
      const z=myDrone.z-Math.cos(aimYaw)*length*Math.cos(pitch)
      const y=myDrone.y+2.2-Math.sin(pitch)*length
      camera.position.set(x,Math.max(surfaceHeight(x,z,state.craters)+1.5,y),z)
      camera.rotation.set(pitch+shakePitch,aimYaw+Math.PI+shakeYaw,Math.sin(state.time*53)*shake*.4,'YXZ')
    }else if(isSpyHouse){
      // Elevated rooftop/chimney spy vantage overlooking the village & countryside!
      const length=zoom?0:16.5
      const x=u.x-Math.sin(aimYaw)*length*Math.cos(pitch)
      const z=u.z-Math.cos(aimYaw)*length*Math.cos(pitch)
      const y=surfaceHeight(u.x,u.z,state.craters)+(zoom?10.8:12.4)-Math.sin(pitch)*length
      camera.position.set(x,Math.max(surfaceHeight(x,z,state.craters)+4.5,y),z)
      camera.rotation.set(pitch+shakePitch,aimYaw+Math.PI+shakeYaw,Math.sin(state.time*53)*shake*.3,'YXZ')
    }else if(isHeli||isGlider){
      const length=zoom?0:(isHeli?16.5:15.2)
      const x=u.x-Math.sin(aimYaw)*length*Math.cos(pitch)
      const z=u.z-Math.cos(aimYaw)*length*Math.cos(pitch)
      const baseY=surfaceHeight(u.x,u.z,state.craters)+(u.alt||(isHeli?18:0))
      const y=baseY+(zoom?3.8:(isHeli?4.6:6.4))-Math.sin(pitch)*length
      camera.position.set(x,Math.max(surfaceHeight(x,z,state.craters)+1.8,y),z)
      camera.rotation.set(pitch+shakePitch,aimYaw+Math.PI+shakeYaw,Math.sin(state.time*53)*shake*.35,'YXZ')
    }else{
      const s=Math.max(1,scaleFor[u.kind])
      const length=zoom?0:13.2*s+kick*1.18
      const x=u.x-Math.sin(aimYaw)*length*Math.cos(pitch)
      const z=u.z-Math.cos(aimYaw)*length*Math.cos(pitch)
      const y=surfaceHeight(u.x,u.z,state.craters)+(zoom?2.75*scaleFor[u.kind]:4.5*s)-Math.sin(pitch)*length
      camera.position.set(x,Math.max(surfaceHeight(x,z,state.craters)+1.47,y),z)
      camera.rotation.set(pitch+kick*.026+shakePitch,aimYaw+Math.PI+shakeYaw,Math.sin(state.time*53)*shake*.4,'YXZ')
    }
    camera.updateMatrixWorld()
    this.land.update(state,focus,camera.position)
    this.effects.begin(camera)
    this.syncPickups(state)
    this.syncDrones(state)
    this.syncMarkers(state)
    const labels=[],active=new Set(),p=new T.Vector3()
    const project=(obj,id,elevation,distance)=>{
      p.set(obj.x,height(obj.x,obj.z)+elevation,obj.z).project(camera)
      if(p.z>1||p.z< -1||Math.abs(p.x)>1||Math.abs(p.y)>1)return
      labels.push({id,distance,x:(p.x+1)*this.width/2,y:(1-p.y)*this.height/2})
    }
    for(const v of state.units) {
      const distance=Math.sqrt(sqDist(focus,v)),own=!myDrone&&v.id===id
      if(distance>1600||(own&&zoom))continue
      this.updateActor(v,own,state,pitch,distance)
      active.add(v.id)
      const losExtra=myDrone?Math.max(4,myDrone.y-height(myDrone.x,myDrone.z)):(isSpyHouse?24:(isHeli||isGlider?(u.alt||0):0))
      if(!own&&!v.disguised&&lineOfSight(focus,v,losExtra,null,v.alt||0))project(v,v.id,(v.alt||0)+3.8*(scaleFor[v.kind]||1),distance)
    }
    for(const aid of this.actors.keys())if(!active.has(aid))this.removeActor(aid)
    state.points.forEach((v,i)=>{
      const d=Math.sqrt(sqDist(focus,v))
      if(d<1600)project(v,'p'+i,16.3,d)
    })
    for(const tok of state.pickups||[]) {
      const d=Math.sqrt(sqDist(focus,tok))
      if(d<950)project(tok,'k'+tok.id,10.5,d)
    }
    for(const mark of state.markers||[]) {
      const d=Math.sqrt(sqDist(focus,mark))
      if(d<2200)project(mark,'m'+mark.id,clamp(d*0.22,10,108),d)
    }
    // Project recent FPS damage events to 2D screen coordinates for floating Fortnite-style hit popups
    const popups=[]
    for(const ev of state.damageEvents||[]) {
      const age=Math.max(0,state.time-ev.at)
      if(age>1.15)continue
      p.set(ev.x,ev.y,ev.z).project(camera)
      if(p.z>1||p.z< -1||Math.abs(p.x)>1.12||Math.abs(p.y)>1.12)continue
      popups.push({ev,age,x:(p.x+1)*this.width/2,y:(1-p.y)*this.height/2})
    }
    this.lastDamagePopups=popups
    // Compute exact projected 3D ballistic impact point matching server traceManualShot()
    this.lastImpact=!myDrone&&u&&!isSpyHouse?this.computeImpact(state,u,pitch,camera):null
    this.effects.finish(state)
    this.renderer.render(this.scene,camera)
    return labels
  }
  computeImpact(state,u,pitch,camera) {
    const spec=TYPES[u.kind]
    if(!spec)return null
    const maxD=spec.range
    const flyers=!!(spec.air||spec.glider)
    const fx=Math.sin(u.turret),fz=Math.cos(u.turret)
    const y0=height(u.x,u.z)+(flyers?Math.max(2.6,(u.alt||0)+2.6):2.35)
    const tanP=Math.tan(clamp(pitch??(spec.air?-0.12:-0.04),flyers?-1.05:-0.45,flyers?0.55:0.28))
    const grav=spec.air?0.00004:spec.glider?0.00009:0.00018
    const ruined=state.ruined?.length?new Set(state.ruined):null
    let ix=u.x+fx*maxD,iz=u.z+fz*maxD,iy=surfaceHeight(ix,iz,state.craters),dist=maxD,hitKind='range'
    for(let d=10;d<=maxD;d+=5){
      const x=u.x+fx*d,z=u.z+fz*d
      const rayY=y0+tanP*d-grav*d*d
      const hIdx=houseIndexAt(x,z,ruined,1.5)
      if(hIdx>=0){
        const [,,,kind=0]=terrain.houses[hIdx]
        const roofY=height(x,z)+(kind===8?16:kind>=6?10.5:7.5)
        if(rayY<=roofY){ix=x;iz=z;iy=Math.max(height(x,z)+1,rayY);dist=d;hitKind='house';break}
      }
      const gy=surfaceHeight(x,z,state.craters)
      if(rayY<=gy){ix=x;iz=z;iy=gy;dist=d;hitKind='ground';break}
    }
    const p=new T.Vector3(ix,iy,iz).project(camera)
    if(p.z>1||p.z<-1)return null
    return {
      x:(p.x+1)*this.width/2,
      y:(1-p.y)*this.height/2,
      dist:Math.round(dist),
      hitKind
    }
  }
  dispose() {
    const materials=new Set([this.armor]),geometries=new Set([this.shoe]),textures=new Set()
    this.land.dispose()
    for(const parts of this.geometry.values())for(const g of parts)geometries.add(g)
    this.scene.traverse(obj=>{
      if(obj.geometry)geometries.add(obj.geometry)
      if(obj.material)materials.add(obj.material)
      if(obj.material?.map)textures.add(obj.material.map)
      if(obj.isInstancedMesh)obj.dispose()
    })
    for(const asset of [...materials,...geometries,...textures])asset.dispose()
    this.scene.clear()
    this.geometry.clear()
    this.actors.clear()
    this.renderer.dispose()
  }
}
