import terrain from './data/region.js'
import {SIZE,BASES} from './region.js'
export {terrain}
export * from './region.js'

export const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
export function height(x,z){
  const u=clamp(x/24,0,249.99999),v=clamp(z/24,0,249.99999)
  const i=Math.floor(u),j=Math.floor(v),idx=j*251+i,h=terrain.heights
  const a=u-i,b=v-j
  return ((h[idx]*(1-a)+h[idx+1]*a)*(1-b)+(h[idx+251]*(1-a)+h[idx+252]*a)*b)*.1
}

// Bake four-metre collision & road-tier grids, shared by 2D command map, A* routing, and 3D driving.
// mask: 0 = open, 1 = water, 2 = house (~7.5m roof), 3 = civic/industrial/church/factory (~11.5m roof)
const N=SIZE/4,mask=new Uint8Array(N*N),roads=new Uint8Array(N*N),forest=new Uint8Array(N*N)
const houseAtCell=new Int16Array(N*N).fill(-1)
// Spatial index of buildings (32m cells) for fast shot raycasts & blast queries
const H_CELL=32,H_N=Math.ceil(SIZE/H_CELL)
const houseBuckets=Array.from({length:H_N*H_N},()=>[])

export function houseIndexAt(x,z,ruined=null,pad=0){
  if(x<0||z<0||x>=SIZE||z>=SIZE)return -1
  const cx=Math.floor(x/H_CELL),cz=Math.floor(z/H_CELL)
  for(let j=Math.max(0,cz-1);j<=Math.min(H_N-1,cz+1);j++){
    for(let i=Math.max(0,cx-1);i<=Math.min(H_N-1,cx+1);i++){
      const arr=houseBuckets[j*H_N+i]
      for(let k=0;k<arr.length;k++){
        const idx=arr[k]
        if(ruined?.has(idx))continue
        const [hx,hz,angle=0,kind=0]=terrain.houses[idx]
        const [hw,hd]=buildingSize(kind)
        const ca=Math.cos(angle),sa=Math.sin(angle)
        const px=x-hx,pz=z-hz
        const lx=px*ca-pz*sa,lz=px*sa+pz*ca
        if(Math.abs(lx)<=hw+pad&&Math.abs(lz)<=hd+pad)return idx
      }
    }
  }
  return -1
}

export function housesNear(x,z,radius,ruined=null){
  const out=[]
  if(x<0||z<0||x>=SIZE||z>=SIZE)return out
  const span=Math.ceil((radius+16)/H_CELL)
  const cx=Math.floor(x/H_CELL),cz=Math.floor(z/H_CELL)
  const r2=radius*radius
  for(let j=Math.max(0,cz-span);j<=Math.min(H_N-1,cz+span);j++){
    for(let i=Math.max(0,cx-span);i<=Math.min(H_N-1,cx+span);i++){
      const arr=houseBuckets[j*H_N+i]
      for(let k=0;k<arr.length;k++){
        const idx=arr[k]
        if(ruined?.has(idx))continue
        const [hx,hz]=terrain.houses[idx]
        if((hx-x)**2+(hz-z)**2<=r2)out.push(idx)
      }
    }
  }
  return out
}

export function craterOffset(x,z,craters){
  if(!craters?.length)return 0
  let off=0
  for(let i=0;i<craters.length;i++){
    const c=craters[i]
    const dx=x-c.x,dz=z-c.z,r=c.r,lim=r*1.45
    const d2=dx*dx+dz*dz
    if(d2>=lim*lim)continue
    const d=Math.sqrt(d2)/r
    if(d<1){
      off-=c.depth*(1-d*d)
    }else{
      // Subtle raised earthen blast rim
      const rim=1-(d-1)/0.45
      off+=c.depth*0.18*rim*rim
    }
  }
  return off
}

export function surfaceHeight(x,z,craters=null){
  return height(x,z)+(craters?.length?craterOffset(x,z,craters):0)
}

export function walkable(x,z,ruined=null){
  if(x<4||z<4||x>=SIZE-4||z>=SIZE-4)return false
  const k=(z>>2)*N+(x>>2),m=mask[k]
  if(!m)return true
  if(m>=2&&ruined?.size){
    const h=houseAtCell[k]
    if(h>=0&&ruined.has(h))return true
  }
  return false
}
export function roadAt(x,z){
  if(x<0||z<0||x>=SIZE||z>=SIZE)return 0
  return roads[(z>>2)*N+(x>>2)]
}
export function inWoodsAt(x,z){
  if(x<0||z<0||x>=SIZE||z>=SIZE)return false
  return forest[(z>>2)*N+(x>>2)]>0
}
export function obstacleAt(x,z,ruined=null){
  if(x<0||z<0||x>=SIZE||z>=SIZE)return 0
  const k=(z>>2)*N+(x>>2),m=mask[k]
  if(m>=2&&ruined?.size){
    const h=houseAtCell[k]
    if(h>=0&&ruined.has(h))return 0
  }
  return m
}

function disk(x,z,r,val=2){
  for(let i=(x-r)>>2;i<=(x+r)>>2;i++)for(let j=(z-r)>>2;j<=(z+r)>>2;j++){
    if(i>=0&&i<N&&j>=0&&j<N&&(i*4+2-x)**2+(j*4+2-z)**2<=r*r){
      const k=j*N+i
      if(mask[k]<val)mask[k]=val
      houseAtCell[k]=-1
    }
  }
}

// Oriented rectangle footprint for buildings (half-widths include ~2m tank hull clearance)
export function buildingSize(kind=0){
  if(kind===8)return [7.5,10.5] // Village church
  if(kind===7)return [11.5,8.5] // Industrial / warehouse
  if(kind===6)return [9.5,7.5]  // Civic / commercial / school / apartments
  return kind%2?[6.2,6.6]:[6.6,6.8] // Hungarian village house
}

function orientedBox(x,z,angle,hw,hd,val,idx){
  const ca=Math.cos(angle),sa=Math.sin(angle)
  const reach=Math.hypot(hw,hd)+2
  const i0=Math.max(0,(x-reach)>>2),i1=Math.min(N-1,(x+reach)>>2)
  const j0=Math.max(0,(z-reach)>>2),j1=Math.min(N-1,(z+reach)>>2)
  for(let j=j0;j<=j1;j++){
    const pz=j*4+2-z
    for(let i=i0;i<=i1;i++){
      const px=i*4+2-x
      const lx=px*ca-pz*sa
      const lz=px*sa+pz*ca
      if(Math.abs(lx)<=hw&&Math.abs(lz)<=hd){
        const k=j*N+i
        if(mask[k]<val)mask[k]=val
        houseAtCell[k]=idx
      }
    }
  }
}

function paintRoadSegment(ax,az,bx,bz,tier,halfW){
  const minX=Math.max(0,(Math.min(ax,bx)-halfW)>>2),maxX=Math.min(N-1,(Math.max(ax,bx)+halfW)>>2)
  const minZ=Math.max(0,(Math.min(az,bz)-halfW)>>2),maxZ=Math.min(N-1,(Math.max(az,bz)+halfW)>>2)
  const dx=bx-ax,dz=bz-az,len2=dx*dx+dz*dz||1,r2=halfW*halfW
  for(let j=minZ;j<=maxZ;j++){
    const pz=j*4+2
    for(let i=minX;i<=maxX;i++){
      const px=i*4+2
      const t=clamp(((px-ax)*dx+(pz-az)*dz)/len2,0,1)
      const ex=px-(ax+dx*t),ez=pz-(az+dz*t)
      if(ex*ex+ez*ez<=r2){
        const k=j*N+i
        if(roads[k]<tier)roads[k]=tier
        // Carve street carriageway clear of building edge bleed (never clear water)
        if(tier>=1&&mask[k]>=2)mask[k]=0
      }
    }
  }
}

// 1. Rasterize all buildings & factories + populate spatial lookup
for(let idx=0;idx<terrain.houses.length;idx++){
  const [x,z,angle=0,kind=0]=terrain.houses[idx]
  const [hw,hd]=buildingSize(kind)
  orientedBox(x,z,angle,hw,hd,kind>=6?3:2,idx)
  const cx=clamp(Math.floor(x/H_CELL),0,H_N-1),cz=clamp(Math.floor(z/H_CELL),0,H_N-1)
  houseBuckets[cz*H_N+cx].push(idx)
}
for(const b of BASES)disk(b.x-34,b.z-32,22,3)

// 2. Rasterize road network (stores road tier & ensures every paved street stays passable)
const roadHalf=[2.5,4.2,5.6,7.2]
for(const [tier,path] of terrain.roads){
  const hw=roadHalf[tier]
  for(let i=1;i<path.length;i++){
    const [ax,az]=path[i-1],[bx,bz]=path[i]
    if(Math.max(ax,bx)<0||Math.min(ax,bx)>SIZE||Math.max(az,bz)<0||Math.min(az,bz)>SIZE)continue
    paintRoadSegment(ax,az,bx,bz,tier,hw)
  }
}

// 3. Rasterize lakes/water (always impassable) & mapped woods (conceals ground vision)
for(const path of terrain.water){
  for(let row=0;row<N;row++){
    const z=row*4+2, xs=[]
    for(let i=0,k=path.length-1;i<path.length;k=i++){
      const a=path[i],b=path[k]
      if((a[1]>z)!==(b[1]>z))xs.push(a[0]+(b[0]-a[0])*(z-a[1])/(b[1]-a[1]))
    }
    xs.sort((a,b)=>a-b)
    for(let i=1;i<xs.length;i+=2){
      const start=clamp(Math.floor(xs[i-1]/4),0,N),end=clamp(Math.ceil(xs[i]/4),0,N)
      mask.fill(1,row*N+start,row*N+end)
    }
  }
}
for(const path of terrain.woods||[]){
  let minZ=Infinity,maxZ=-Infinity
  for(const p of path){if(p[1]<minZ)minZ=p[1];if(p[1]>maxZ)maxZ=p[1]}
  const r0=clamp(Math.floor(minZ/4),0,N-1),r1=clamp(Math.ceil(maxZ/4),0,N-1)
  for(let row=r0;row<=r1;row++){
    const z=row*4+2, xs=[]
    for(let i=0,k=path.length-1;i<path.length;k=i++){
      const a=path[i],b=path[k]
      if((a[1]>z)!==(b[1]>z))xs.push(a[0]+(b[0]-a[0])*(z-a[1])/(b[1]-a[1]))
    }
    xs.sort((a,b)=>a-b)
    for(let i=1;i<xs.length;i+=2){
      const start=clamp(Math.floor(xs[i-1]/4),0,N),end=clamp(Math.ceil(xs[i]/4),0,N)
      for(let c=start;c<end;c++){
        const k=row*N+c
        if(!roads[k]&&!mask[k])forest[k]=1
      }
    }
  }
}

export function lineOfSight(a,b,extra=0,ruined=null,targetExtra=0){
  const dist=distance(a,b)
  const steps=Math.ceil(dist/10),y0=height(a.x,a.z)+3.2+extra,y1=height(b.x,b.z)+2.8+targetExtra
  const stepLen=steps>0?dist/steps:0
  let woodDepth=0
  for(let i=1;i<steps;i++){
    const t=i/steps,x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t
    const groundY=height(x,z)
    const rayY=y0+(y1-y0)*t
    const obs=obstacleAt(x,z,ruined)
    const roof=obs===3?11:obs===2?7:0
    if(groundY+roof>rayY)return false
    // Dense forest canopy (~18m tall) blocks sightlines once passing through >=42m of woods
    if(forest[(z>>2)*N+(x>>2)]&&rayY<groundY+18){
      woodDepth+=stepLen
      if(woodDepth>=42)return false
    }
  }
  return true
}
