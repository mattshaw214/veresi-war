import * as T from '/vendor/three.module.js'
import {BASES,SIZE,height,terrain,walkable,craterOffset} from './world.js'
import {randomSequence,treeModel,houseModel,factoryModel,flagpoleModel,rubbleModel,craterModel} from './drive-models.js'

const fogColor=0xd4ded8
const sunDirection=new T.Vector3(-.69,.96,.53).normalize()
const tileSize=600, segments=48
const nearRadius=240

function canvas(size) {
  const c=document.createElement('canvas')
  c.width=c.height=size
  return c
}

function grainMap() {
  const size=512, rnd=randomSequence(831)
  const c=canvas(size), ctx=c.getContext('2d')
  const im=ctx.createImageData(size,size)
  for(let i=0;i<im.data.length;i+=4) {
    const n=rnd()
    im.data[i]=n*255
    im.data[i+1]=rnd()*255
    im.data[i+2]=rnd()*255
    im.data[i+3]=255
  }
  ctx.putImageData(im,0,0)
  const t=new T.CanvasTexture(c)
  t.wrapS=t.wrapT=T.RepeatWrapping
  return t
}

function sky(grain) {
  const material=new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{grain:{value:grain},sun:{value:sunDirection},haze:{value:new T.Color(fogColor)}},
    vertexShader:`
      varying vec3 direction;
      void main() {
        direction=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:`
      uniform vec3 haze,sun;
      uniform sampler2D grain;
      varying vec3 direction;
      float fbm(vec2 p){
        float v=0., a=.5;
        for(int i=0;i<5;i++){
          v+=texture2D(grain,(p+.5)/512.).r*a;
          p=mat2(1.67,1.3,-1.3,1.67)*p;
          a*=.5;
        }
        return v;
      }
      void main() {
        vec3 ray=normalize(direction);
        float h=clamp(ray.y,0.,1.);
        float glow=clamp(dot(ray,sun),0.,1.);
        vec3 sky=mix(haze,vec3(.118,.397,.68),1.-exp(-5.4*h));
        sky=mix(sky,vec3(.06,.206,.453),pow(h,1.25)*.76);
        vec2 p=ray.xz*2.7/(h+.08);
        float cloud=fbm(p);
        vec3 bank=mix(vec3(.71,.782,.84),vec3(1.,.992,.922),smoothstep(.41,.69,cloud));
        sky=mix(sky,bank,smoothstep(.454,.64,cloud)*smoothstep(.012,.148,h)*.81);
        sky+=vec3(1.,.883,.61)*(.34*pow(glow,12.)+.56*pow(glow,300.)+1.6*smoothstep(.9996,.99988,glow));
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }
    `
  })
  const mesh=new T.Mesh(new T.SphereGeometry(2180,40,22),material)
  mesh.renderOrder=-5
  return mesh
}

function path(ctx,points) {
  ctx.beginPath()
  for (const [x,z] of points) ctx.lineTo(x,z)
}

// The atlas stores ambient shade (red) and lake coverage (blue minus red).
// It also keeps contact shadows on distant scenery outside the shadow map.
function shadeMap() {
  const c=canvas(2048), ctx=c.getContext('2d')
  ctx.scale(c.width/SIZE,c.height/SIZE)
  ctx.fillStyle='white'
  ctx.fillRect(0,0,SIZE,SIZE)
  const smear=canvas(32), brush=smear.getContext('2d')
  const falloff=brush.createRadialGradient(16,16,2,16,16,16)
  falloff.addColorStop(0,'rgba(0,0,0,.43)')
  falloff.addColorStop(1,'rgba(0,0,0,0)')
  brush.fillStyle=falloff
  brush.fillRect(0,0,32,32)
  for(const [x,z,h] of terrain.trees) ctx.drawImage(smear,x-h*.43,z-h,h*1.54,h*1.365)
  for(const [x,z,,kind=0] of terrain.houses) {
    const s=kind>=6?1.65:1
    ctx.drawImage(smear,x-11*s,z-14*s,26*s,25*s)
  }
  for(const b of BASES) ctx.drawImage(smear,b.x-60,b.z-60,61,51)
  ctx.fillStyle='blue'
  for(const lake of terrain.water) {
    path(ctx,lake)
    ctx.fill()
  }
  return new T.CanvasTexture(c)
}

function slopeAt(x,z) {
  return new T.Vector3(height(x-2,z)-height(x+2,z),4,height(x,z-2)-height(x,z+2)).normalize()
}

// Grid vertices coincide with the elevation samples every third row.
// Continue the perimeter into haze to avoid a visible gap at map edges.
function tile(col,row,material) {
  const outside=col<0||row<0||col*tileSize>=SIZE||row*tileSize>=SIZE
  const w=outside?1800:tileSize
  const x0=col===-1?-w:col*tileSize, z0=row===-1?-w:row*tileSize
  const dx=col===-1||x0>=SIZE?w:tileSize,dz=row===-1||z0>=SIZE?w:tileSize
  const seg=outside?16:segments
  const g=new T.PlaneGeometry(dx,dz,seg,seg)
  g.rotateX(-Math.PI/2)
  g.translate(x0+dx/2,0,z0+dz/2)
  const {position,uv,normal}=g.attributes
  const baseY=outside?null:new Float32Array(position.count)
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i),z=position.getZ(i),n=slopeAt(x,z)
    const b=Math.max(-x,-z,x-SIZE,z-SIZE,0)
    const y=height(x,z)+Math.min(b*.093,88)*(1+.36*Math.cos(x*.014)+.29*Math.sin(z*.023))
    position.setY(i,y)
    if(baseY)baseY[i]=y
    normal.setXYZ(i,n.x,n.y,n.z)
    uv.setXY(i,x/SIZE,1-z/SIZE)
  }
  const mesh=new T.Mesh(g,material)
  mesh.receiveShadow=true
  mesh.userData={x0,z0,dx,dz,baseY,outside}
  return mesh
}

const roadWidths=[4.5,7,10,13.5]
function localSurface() {
  const c=canvas(1536),ctx=c.getContext('2d',{willReadFrequently:true})
  const texture=new T.CanvasTexture(c)
  texture.colorSpace=T.SRGBColorSpace
  texture.anisotropy=4
  const roads=terrain.roads.map(([kind,path])=>{
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity
    for(const [x,z] of path) {
      x0=Math.min(x,x0)
      z0=Math.min(z,z0)
      x1=Math.max(x,x1)
      z1=Math.max(z,z1)
    }
    return {kind,path,x0,z0,x1,z1}
  })
  const center=new T.Vector2(-999,-999)
  const scale=c.width/(nearRadius*2)
  function draw(x,z) {
    if(Math.hypot(center.x-x,center.y-z)<82)return
    center.set(Math.round(x),Math.round(z))
    const dx=center.x-nearRadius,dz=center.y-nearRadius
    ctx.setTransform(scale,0,0,scale,-dx*scale,-dz*scale)
    ctx.clearRect(dx,dz,nearRadius*2,nearRadius*2)
    const within=roads.filter(r=>r.x1>dx-14&&r.x0<dx+nearRadius*2+14&&r.z1>dz-14&&r.z0<dz+nearRadius*2+14)
    ctx.lineJoin=ctx.lineCap='round'
    for(const layer of [0,1,2,3]) {
      for(const r of within) {
        const {kind}=r
        if(layer===3 && kind<2)continue
        path(ctx,r.path)
        const surface=['#bca884','#9a9486','#828580','#69706f'][kind]
        ctx.lineWidth=[roadWidths[kind]+2.2,roadWidths[kind]+.3,roadWidths[kind]-.75,.24][layer]
        ctx.strokeStyle=['#b7a886',kind>1?'#efe7d6':'#c8bba2',surface,'#fff1cc'][layer]
        if(layer===3)ctx.setLineDash([4.2,5.6])
        ctx.stroke()
      }
    }
    ctx.setLineDash([])
    texture.needsUpdate=true
  }
  return {texture,center,ctx,draw,scale}
}

function earth(groundCanvas,local,grain,shade) {
  const map=new T.CanvasTexture(groundCanvas)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  const clock={value:0}
  const material=new T.MeshLambertMaterial({map})
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{
      grain:{value:grain},atlas:{value:shade},nearMap:{value:local.texture},
      nearCenter:{value:local.center},time:clock,
    })
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`
        #include <common>
        uniform sampler2D grain,atlas,nearMap;
        uniform vec2 nearCenter;
        uniform float time;
      `)
      .replace('#include <map_fragment>',`
        #include <map_fragment>
        vec2 p=vec2(vMapUv.x,1.-vMapUv.y)*${SIZE}.;
        vec2 delta=p-nearCenter;
        vec4 paint=texture2D(nearMap,vec2(delta.x,-delta.y)/${2*nearRadius}.+.5);
        float roads=paint.a*(1.-smoothstep(145.,225.,length(delta)));
        vec3 ground=mix(diffuseColor.rgb,paint.rgb,roads);
        vec3 props=texture2D(atlas,vMapUv).rgb;
        float outside=smoothstep(.0001,.008,max(max(-vMapUv.x,-vMapUv.y),max(vMapUv.x,vMapUv.y)-1.));
        ground=mix(ground,vec3(.253,.338,.145),outside);
        vec3 fleck=texture2D(grain,p/26.).rgb-.5;
        vec3 spots=texture2D(grain,p/314.).rgb-.5;
        vec3 tint=texture2D(grain,p/1873.).rgb-.5;
        float dirt=(fleck.r*.48+spots.g*.226+tint.b*.223)*(1.-roads*.62);
        ground*=vec3(1.+dirt,1.+dirt*.95,1.+dirt*.91)*mix(props.r,1.,outside);
        float lake=smoothstep(.22,.62,props.b-props.r)*(1.-outside);
        vec2 ripple=p*vec2(.021,.119);
        float wave=texture2D(grain,ripple+vec2(.01,-.016)*time).g;
        float glint=pow(max(0.,wave),6.);
        vec3 water=mix(vec3(.05,.268,.303),vec3(.27,.58,.68),1.-normalize(vViewPosition).y);
        diffuseColor.rgb=mix(ground,water+glint*.52+fleck.g*.068,lake);
      `)
  }
  return {material,clock}
}

function grassModel() {
  const p=[],tints=[],rnd=randomSequence(82)
  const toe=new T.Color(0x68793b), tip=new T.Color(0xc5c472)
  for(let i=0;i<8;i++){
    const x=(rnd()-.5)*.57,z=(rnd()-.5)*.52,a=rnd()*Math.PI
    const u=.043*Math.cos(a),v=.043*Math.sin(a)
    p.push(x-u,-.059,z-v,x+u,-.059,z+v,x+.087+(rnd()-.5)*.22,.14+rnd()*.244,z+.13*(rnd()-.5))
    tints.push(toe.r,toe.g,toe.b,toe.r,toe.g,toe.b,tip.r,tip.g,tip.b)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3))
  g.setAttribute('color',new T.Float32BufferAttribute(tints,3))
  g.computeVertexNormals()
  const m=new T.InstancedMesh(g,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}),5200)
  m.frustumCulled=false
  return m
}

function grassPatches(mesh,local,x,z) {
  const cx=Math.floor(x/16),cz=Math.floor(z/16)
  const {center,ctx,scale}=local
  const left=(cx-3)*16,top=(cz-3)*16,size=112*scale
  const mask=ctx.getImageData((left+nearRadius-center.x)*scale,(top+nearRadius-center.y)*scale,size,size).data
  let count=0
  const m=new T.Matrix4(),v=new T.Vector3()
  for(let i=cx-3;i<=cx+3;i++)for(let j=cz-3;j<=cz+3;j++){
    const rnd=randomSequence(i*71231+j*1777)
    for(let b=0;b<14;b++) {
      const px=i*16+rnd()*16,pz=j*16+rnd()*16,w=.53+rnd()*.83
      for(let q=0;q<7;q++){
        const a=px+(rnd()-.5)*2.65,c=pz+(rnd()-.5)*2.13,h=w*(.62+rnd()*.6)
        const r=rnd()
        if(!walkable(a,c)||!walkable(a+2,c)||!walkable(a-2,c)||!walkable(a,c+2)||!walkable(a,c-2))continue
        const index=Math.floor((a-left)*scale)+Math.floor((c-top)*scale)*size
        if(mask[index*4+3]>35)continue
        m.makeRotationY(r*6.28).scale(v.set(h,h,h)).setPosition(a,height(a,c),c)
        mesh.setMatrixAt(count++,m)
      }
    }
  }
  mesh.count=count
  mesh.instanceMatrix.needsUpdate=true
}

function banner() {
  const g=new T.PlaneGeometry(5.75,3.32,14,2)
  g.translate(2.94,13.412,0)
  const m=new T.MeshLambertMaterial({side:T.DoubleSide})
  const mesh=new T.Mesh(g,m)
  mesh.rotation.y=-.428
  mesh.castShadow=true
  return mesh
}

function batch(scene,geometry,mat,n,castsShadow) {
  const instances=new T.InstancedMesh(geometry,mat,Math.max(1,n))
  instances.castShadow=castsShadow
  instances.receiveShadow=castsShadow
  instances.instanceMatrix.setUsage(T.DynamicDrawUsage)
  instances.frustumCulled=false
  instances.count=0
  scene.add(instances)
  return instances
}

// Cull via a 300m spatial grid and swap detail per instance. The small exclusion zone
// between camera and hull keeps the chase view clear in woods and narrow village streets.
function scenery(scene,mat,trees) {
  const list=trees?terrain.trees:terrain.houses
  const kinds=trees?5:9,model=trees?treeModel:houseModel
  const cellSize=300,gridN=Math.ceil(SIZE/cellSize)
  const bags=Array.from({length:kinds},()=>({total:0,cells:Array.from({length:gridN*gridN},()=>[])}))
  const rnd=randomSequence(trees?737:351)
  for(let idx=0;idx<list.length;idx++) {
    const [x,z,param,explicitKind]=list[idx]
    const kind=trees?Math.floor(rnd()*kinds):(explicitKind??Math.floor(rnd()*6))
    const size=trees?param:(kind>=6?1:.92+rnd()*.14)
    const matrix=new T.Matrix4().makeRotationY(trees?rnd()*6.28:param)
    matrix.scale(new T.Vector3(size,size,size))
    matrix.setPosition(x,height(x,z),z)
    const cx=Math.max(0,Math.min(gridN-1,Math.floor(x/cellSize)))
    const cz=Math.max(0,Math.min(gridN-1,Math.floor(z/cellSize)))
    const bag=bags[kind]
    bag.total++
    bag.cells[cz*gridN+cx].push({idx,hash:(Math.imul(idx,2654435761)>>>24),x,z,matrix,tint:new T.Color().setRGB(.84+rnd()*.24,.87+rnd()*.21,.83+rnd()*.24)})
  }
  return bags.map((bag,kind)=>{
    const hiCap=Math.min(bag.total,trees?260:420)
    const loCap=Math.min(bag.total,trees?3600:bag.total)
    const hi=batch(scene,model(kind,true),mat,hiCap,true)
    const lo=batch(scene,model(kind,false),mat,loCap,false)
    const boundary=trees?145:(kind>=6?340:230)
    const maxDist=trees?1380:1620
    const blockR=trees?5:(kind>=6?11:7.8)
    let lastEx=-9999,lastEz=-9999,lastUx=-9999,lastUz=-9999,lastRuins=-1
    return (unit,eye,ruinedSet)=>{
      const ruinCount=trees?0:(ruinedSet?.size??0)
      if(ruinCount===lastRuins&&(eye.x-lastEx)**2+(eye.z-lastEz)**2<2.25&&(unit.x-lastUx)**2+(unit.z-lastUz)**2<2.25)return
      lastEx=eye.x;lastEz=eye.z;lastUx=unit.x;lastUz=unit.z;lastRuins=ruinCount
      hi.count=lo.count=0
      const span=Math.ceil(maxDist/cellSize)
      const cx0=Math.max(0,Math.floor(eye.x/cellSize)-span),cx1=Math.min(gridN-1,Math.floor(eye.x/cellSize)+span)
      const cz0=Math.max(0,Math.floor(eye.z/cellSize)-span),cz1=Math.min(gridN-1,Math.floor(eye.z/cellSize)+span)
      for(let cz=cz0;cz<=cz1;cz++)for(let cx=cx0;cx<=cx1;cx++){
        const bucket=bag.cells[cz*gridN+cx]
        for(let i=0;i<bucket.length;i++) {
          const obj=bucket[i]
          if(!trees&&ruinedSet?.has(obj.idx))continue
          const dx=obj.x-eye.x,dz=obj.z-eye.z,d2=dx*dx+dz*dz
          if(d2>maxDist*maxDist)continue
          if(trees){
            if(d2>900*900){if(obj.hash>=41)continue}
            else if(d2>460*460){if(obj.hash>=92)continue}
          }
          if(d2<24*24 && obstructs(obj,unit,eye,blockR))continue
          const useHi=d2<boundary*boundary&&hi.count<hiCap
          const mesh=useHi?hi:lo
          if(!useHi&&lo.count>=loCap)continue
          mesh.setMatrixAt(mesh.count,obj.matrix)
          mesh.setColorAt(mesh.count++,obj.tint)
        }
      }
      for(const m of [hi,lo]){
        m.visible=m.count>0
        if(m.visible) {
          m.instanceMatrix.clearUpdateRanges()
          m.instanceMatrix.addUpdateRange(0,m.count*16)
          m.instanceMatrix.needsUpdate=true
          m.instanceColor.clearUpdateRanges()
          m.instanceColor.addUpdateRange(0,m.count*3)
          m.instanceColor.needsUpdate=true
        }
      }
    }
  })
}

function obstructs(obj,unit,eye,r) {
  const dx=unit.x-eye.x,dz=unit.z-eye.z
  const t=Math.max(0,Math.min(1,((obj.x-eye.x)*dx+(obj.z-eye.z)*dz)/(dx*dx+dz*dz||1)))
  return (obj.x-eye.x-dx*t)**2+(obj.z-eye.z-dz*t)**2<r*r
}

export function landscape(scene,surface) {
  scene.background=new T.Color(fogColor)
  scene.fog=new T.Fog(fogColor,65,1610)
  const mat=new T.MeshLambertMaterial({vertexColors:true})
  const skyLight=new T.HemisphereLight(0xfffaff,0x9f907c,1.91)
  const sun=new T.DirectionalLight(0xffe6bc,2.44)
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-63,right:63,top:63,bottom:-63,near:3,far:300})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(1536,1536)
  sun.shadow.normalBias=.054
  sun.shadow.bias=-.00015
  sun.shadow.radius=1.44
  const grain=grainMap(),shade=shadeMap(),local=localSurface(),grass=grassModel()
  const dome=sky(grain)
  scene.add(skyLight,sun,sun.target,dome,grass)
  const {material,clock}=earth(surface,local,grain,shade)
  const tiles=[]
  for(let i=-1;i<=SIZE/tileSize;i++)for(let j=-1;j<=SIZE/tileSize;j++){
    const m=tile(i,j,material)
    const outside=i<0||j<0||i*tileSize>=SIZE||j*tileSize>=SIZE
    const cx=i===-1?-900:i*tileSize>=SIZE?SIZE+900:i*tileSize+tileSize/2
    const cz=j===-1?-900:j*tileSize>=SIZE?SIZE+900:j*tileSize+tileSize/2
    tiles.push({mesh:m,cx,cz,rad:outside?1450:450})
    scene.add(m)
  }
  const decor=[...scenery(scene,mat,true),...scenery(scene,mat,false)]
  // Dynamic 3D rubble piles (for demolished buildings) & sculpted shell craters
  const rubbleSmall=batch(scene,rubbleModel(false),mat,512,true)
  const rubbleLarge=batch(scene,rubbleModel(true),mat,128,true)
  const craterMat=new T.MeshLambertMaterial({vertexColors:true,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2})
  const craterMesh=batch(scene,craterModel(),craterMat,128,false)
  craterMesh.receiveShadow=true
  let lastRuinedKey='',lastCraterKey=''
  const ruinedSet=new Set()
  const tmpMat=new T.Matrix4(),tmpQuat=new T.Quaternion(),tmpPos=new T.Vector3(),tmpScale=new T.Vector3()
  const upVec=new T.Vector3(0,1,0)

  function syncDestruction(state){
    const ruined=state.ruined||[]
    const rKey=ruined.length+':'+(ruined.length?ruined[ruined.length-1]:0)
    if(rKey!==lastRuinedKey){
      lastRuinedKey=rKey
      ruinedSet.clear()
      rubbleSmall.count=rubbleLarge.count=0
      for(const idx of ruined){
        ruinedSet.add(idx)
        const h=terrain.houses[idx]
        if(!h)continue
        const [x,z,angle=0,kind=0]=h
        const target=kind>=6?rubbleLarge:rubbleSmall
        if(target.count>=target.instanceMatrix.count)continue
        tmpMat.makeRotationY(angle).setPosition(x,height(x,z),z)
        target.setMatrixAt(target.count++,tmpMat)
      }
      for(const m of [rubbleSmall,rubbleLarge]){
        m.visible=m.count>0
        if(m.visible)m.instanceMatrix.needsUpdate=true
      }
    }

    const craters=state.craters||[]
    const cKey=craters.length+':'+(craters.length?`${craters[craters.length-1].id}:${craters[craters.length-1].r}`:'')
    if(cKey!==lastCraterKey){
      lastCraterKey=cKey
      // 1. Update sculpted 3D crater bowl instances
      craterMesh.count=0
      for(const c of craters){
        if(craterMesh.count>=128)break
        const n=slopeAt(c.x,c.z)
        tmpQuat.setFromUnitVectors(upVec,n)
        tmpMat.compose(tmpPos.set(c.x,height(c.x,c.z)+0.06,c.z),tmpQuat,tmpScale.set(c.r,c.depth,c.r))
        craterMesh.setMatrixAt(craterMesh.count++,tmpMat)
      }
      craterMesh.visible=craterMesh.count>0
      if(craterMesh.visible)craterMesh.instanceMatrix.needsUpdate=true

      // 2. Physically deform playable terrain mesh vertices for any affected tile
      for(const t of tiles){
        const ud=t.mesh.userData
        if(ud.outside||!ud.baseY)continue
        const hit=craters.some(c=>c.x+c.r*1.6>=ud.x0&&c.x-c.r*1.6<=ud.x0+ud.dx&&c.z+c.r*1.6>=ud.z0&&c.z-c.r*1.6<=ud.z0+ud.dz)
        if(!hit&&!ud.deformed)continue
        const pos=t.mesh.geometry.attributes.position
        for(let i=0;i<pos.count;i++){
          pos.setY(i,ud.baseY[i]+(hit?craterOffset(pos.getX(i),pos.getZ(i),craters):0))
        }
        pos.needsUpdate=true
        t.mesh.geometry.computeVertexNormals()
        ud.deformed=hit
      }
    }
  }
  const factories=BASES.map(b=>{
    const mesh=new T.Mesh(factoryModel(b.color),mat)
    const x=b.x-34,z=b.z-32
    mesh.position.set(x,height(x,z),z)
    mesh.castShadow=mesh.receiveShadow=true
    scene.add(mesh)
    return mesh
  })
  const flags=[],pole=flagpoleModel()
  let grassX,grassZ
  function update(state,unit,eye) {
    const {x,z}=unit
    sun.target.position.set(Math.round(x),Math.round(height(x,z)),Math.round(z))
    sun.position.copy(sun.target.position).addScaledVector(sunDirection,142)
    dome.position.copy(eye)
    clock.value=state.time
    local.draw(x,z)
    if(Math.floor(x/16)!==grassX||Math.floor(z/16)!==grassZ) {
      grassX=Math.floor(x/16)
      grassZ=Math.floor(z/16)
      grassPatches(grass,local,x,z)
    }
    syncDestruction(state)
    for(const t of tiles){
      const dx=t.cx-eye.x,dz=t.cz-eye.z,lim=1650+t.rad
      t.mesh.visible=dx*dx+dz*dz<lim*lim
    }
    for(const update of decor) update(unit,eye,ruinedSet)
    for(const f of factories) {
      f.visible=f.position.distanceToSquared(eye)<1620**2&&!obstructs(f.position,unit,eye,19.5)
    }
    state.points.forEach((point,i)=>{
      if(!flags[i]) {
        const m=new T.Mesh(pole,mat)
        m.castShadow=true
        m.add(banner())
        m.position.set(point.x,height(point.x,point.z),point.z)
        scene.add(m)
        flags[i]=m
      }
      const m=flags[i]
      m.visible=m.position.distanceToSquared(eye)<1620**2&&!obstructs(m.position,unit,eye,1.8)
      if(!m.visible)return
      const flag=m.children[0],p=flag.geometry.attributes.position
      flag.material.color.set(BASES[point.owner]?.color??0xeee7d6)
      for(let j=0;j<p.count;j++){
        const x=p.getX(j)
        p.setZ(j,x*(.101*Math.sin(1.85*x-state.time*4+i)+.046*Math.sin(p.getY(j)+x-state.time*2)))
      }
      p.needsUpdate=true
      flag.geometry.computeVertexNormals()
    })
  }
  return {update,dispose(){sun.shadow.dispose();grain.dispose();shade.dispose();local.texture.dispose()}}
}
