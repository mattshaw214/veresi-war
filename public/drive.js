import * as T from '/vendor/three.module.js'
import {BASES,height,lineOfSight,clamp} from './world.js'
import {AOE} from './rules.js'
import {vehicleModel,shoeModel,updateTracks,steps,randomSequence} from './drive-models.js'
import {landscape} from './drive-land.js'

const up=new T.Vector3(0,1,0)
const scaleFor={tank:1,scout:.805,heavy:1.168,gun:1}
const sqDist=(a,b)=>(a.x-b.x)**2+(a.z-b.z)**2
const nearShot=(e,u,t)=>e.type==='shot'&&e.team===u.team&&sqDist(e,u)<(6+26*Math.max(0,t-e.at))**2

function groundRotation(x,z) {
  const normal=new T.Vector3(height(x-2,z)-height(x+2,z),4,height(x,z-2)-height(x,z+2))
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
  }
  begin(camera) {
    this.camera=camera
    this.smoke.mesh.count=this.flash.mesh.count=this.tracers.count=0
    this.ring.visible=false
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
    const muzzle=start.clone().addScaledVector(delta,Math.min(1,5.86/dist))
    const face=this.camera.quaternion
    if(t<.25) {
      const head=Math.min((t+.03)*5.5,1),tail=Math.max(0,head-Math.min(.56,36/dist))
      this.streak(muzzle.clone().lerp(end,tail),muzzle.clone().lerp(end,head),.092,0xffdb7d)
      const p=muzzle.clone().lerp(end,head)
      this.flash.add(p.x,p.y,p.z,1.44,1.44,0xffcb58,.83,face)
    }
    if(t<.17) {
      this.flash.add(muzzle.x,muzzle.y,muzzle.z,6.2,5.87,0xffaf3a,1.47-t*8,face)
      this.flash.add(muzzle.x,muzzle.y,muzzle.z,2.4,2.4,0xffffd6,1.53-t*8,face)
    }
    const k=2+t*8
    this.smoke.add(muzzle.x+t*2,muzzle.y+t*2.7,muzzle.z,k,k*.83,0xc7b597,.58-t*1.25,face)
  }
  explosion(e,t) {
    const {x,z}=e,y=height(x,z)+1.17
    const big=e.type==='boom',r=big?1:.45
    const rnd=randomSequence(e.id*51),face=this.camera.quaternion
    for(let i=0;i<(big?11:5);i++){
      const a=i*2.36,s=rnd()*.69+.61
      const x0=x+Math.sin(a)*r*(.5+3*t)*s,z0=z+Math.cos(a)*r*(.5+3*t)*s
      const d=(2+7*Math.sqrt(t))*s*r
      const y0=y+r*(.9+7*t)*s
      this.smoke.add(x0+t*1.33,y0,z0,d,d, i%2?0x65594d:0x393631,.81*(1-t/1.39),face)
      if(t<.665){
        this.flash.add(x0,y0-.7,z0,d*1.31,d*1.47,i%3?0xff8225:0xffdb49,.98*(1-t/.665),face)
        const v=5+rnd()*17
        const pos=new T.Vector3(Math.sin(a)*v*r,(rnd()*25+6)*r,Math.cos(a)*v*r)
        const origin=new T.Vector3(x,y-14*t*t,z)
        this.streak(origin.clone().addScaledVector(pos,t),origin.addScaledVector(pos,t+.066),.084*r,0xffca53)
      }
    }
    this.flash.add(x,y+1,z,14*r,13*r,0xfff0a2,1.4-5*t,face)
  }
  finish(state) {
    for(const e of state.effects) {
      const t=Math.max(0,state.time-e.at)
      if(e.type==='shot')this.shot(e,t)
      if(e.type==='hit'||e.type==='boom')this.explosion(e,t)
      if(e.type==='warning') {
        this.ring.visible=true
        this.ring.position.set(e.x,height(e.x,e.z)+2,e.z)
        this.ring.material.opacity=.19+.13*Math.cos(t*9)
      }
    }
    this.tracers.visible=this.tracers.count>0
    if(this.tracers.visible)this.tracers.instanceMatrix.needsUpdate=this.tracers.instanceColor.needsUpdate=true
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
    if(!this.geometry.has(key))this.geometry.set(key,vehicleModel(u.kind,BASES[u.team].color,detail))
    const [body,turret,barrel]=this.geometry.get(key).map(g=>{
      const part=new T.Mesh(g,this.armor)
      part.castShadow=part.receiveShadow=true
      return part
    })
    body.scale.setScalar(scaleFor[u.kind])
    body.add(turret)
    turret.position.y=1.74
    turret.add(barrel)
    let tracks
    if(detail&&u.kind!=='gun') {
      tracks=new T.InstancedMesh(this.shoe,this.armor,steps*2)
      tracks.castShadow=tracks.receiveShadow=true
      tracks.frustumCulled=false
      body.add(tracks)
    }
    this.scene.add(body)
    const actor={body,turret,barrel,tracks,key,offset:0}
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
    const key=u.kind+'-'+u.team+'-'+detail
    let a=this.actors.get(u.id)
    if(a?.key!==key) {
      if(a)this.removeActor(u.id)
      a=this.createActor(u,key,detail)
    }
    const {body,turret,barrel,tracks}=a,scale=scaleFor[u.kind]
    if(tracks) {
      const move=(u.x-body.position.x)*Math.sin(u.yaw)+(u.z-body.position.z)*Math.cos(u.yaw)
      if(Math.abs(move)<40)a.offset+=move/scale
      updateTracks(tracks,a.offset)
    }
    const shot=state.effects.find(e=>nearShot(e,u,state.time))
    const recoil=shot?clamp(1-(state.time-shot.at)/.38,0,1):0
    body.position.set(u.x,height(u.x,u.z),u.z)
    body.quaternion.copy(groundRotation(u.x,u.z))
    body.rotateY(u.yaw)
    turret.rotation.y=u.turret-u.yaw
    barrel.position.set(0,.68,1.68-.71*recoil**2)
    const slope=Math.atan((height(u.x+Math.sin(u.turret)*2,u.z+Math.cos(u.turret)*2)
      -height(u.x-Math.sin(u.turret)*2,u.z-Math.cos(u.turret)*2))/4)
    barrel.rotation.x=own?clamp(slope-pitch-.03,-.33,.115):-.017
    this.effects.exhaust(u,body,scale,state.time,detail)
  }
  render(state,id,aimYaw,pitch=-.08,zoom=false) {
    const u=state.units.find(v=>v.id===id)
    if(!u)return []
    if(this.width===1||this.height===1)this.resize()
    const {camera}=this
    if(camera.fov!==(zoom?16:55)) {
      camera.fov=zoom?16:55
      camera.updateProjectionMatrix()
    }
    const shot=state.effects.find(e=>nearShot(e,u,state.time))
    const kick=shot?clamp(1-(state.time-shot.at)/.28,0,1)**2:0
    const s=Math.max(1,scaleFor[u.kind])
    const length=zoom?0:13.2*s+kick*.61
    const x=u.x-Math.sin(aimYaw)*length*Math.cos(pitch)
    const z=u.z-Math.cos(aimYaw)*length*Math.cos(pitch)
    const y=height(u.x,u.z)+(zoom?2.75*scaleFor[u.kind]:4.5*s)-Math.sin(pitch)*length
    camera.position.set(x,Math.max(height(x,z)+1.47,y),z)
    camera.rotation.set(pitch+kick*.014,aimYaw+Math.PI,0,'YXZ')
    camera.updateMatrixWorld()
    this.land.update(state,u,camera.position)
    this.effects.begin(camera)
    const labels=[],active=new Set(),p=new T.Vector3()
    const project=(obj,id,elevation,distance)=>{
      p.set(obj.x,height(obj.x,obj.z)+elevation,obj.z).project(camera)
      if(p.z>1||p.z< -1||Math.abs(p.x)>1||Math.abs(p.y)>1)return
      labels.push({id,distance,x:(p.x+1)*this.width/2,y:(1-p.y)*this.height/2})
    }
    for(const v of state.units) {
      const distance=Math.sqrt(sqDist(u,v)),own=v.id===id
      if(distance>1600||(own&&zoom))continue
      this.updateActor(v,own,state,pitch,distance)
      active.add(v.id)
      if(!own&&lineOfSight(u,v))project(v,v.id,3.8*scaleFor[v.kind],distance)
    }
    for(const id of this.actors.keys())if(!active.has(id))this.removeActor(id)
    state.points.forEach((v,i)=>{
      const d=Math.sqrt(sqDist(u,v))
      if(d<1600)project(v,'p'+i,16.3,d)
    })
    this.effects.finish(state)
    this.renderer.render(this.scene,camera)
    return labels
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
