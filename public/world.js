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
const N=SIZE/4,mask=new Uint8Array(N*N),roads=new Uint8Array(N*N)

export function walkable(x,z){
  return x>=4&&z>=4&&x<SIZE-4&&z<SIZE-4&&!mask[(z>>2)*N+(x>>2)]
}
export function roadAt(x,z){
  if(x<0||z<0||x>=SIZE||z>=SIZE)return 0
  return roads[(z>>2)*N+(x>>2)]
}
export function obstacleAt(x,z){
  if(x<0||z<0||x>=SIZE||z>=SIZE)return 0
  return mask[(z>>2)*N+(x>>2)]
}

function disk(x,z,r,val=2){
  for(let i=(x-r)>>2;i<=(x+r)>>2;i++)for(let j=(z-r)>>2;j<=(z+r)>>2;j++){
    if(i>=0&&i<N&&j>=0&&j<N&&(i*4+2-x)**2+(j*4+2-z)**2<=r*r){
      const k=j*N+i
      if(mask[k]<val)mask[k]=val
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

function orientedBox(x,z,angle,hw,hd,val){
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

// 1. Rasterize all buildings & factories
for(const h of terrain.houses){
  const [x,z,angle=0,kind=0]=h
  const [hw,hd]=buildingSize(kind)
  orientedBox(x,z,angle,hw,hd,kind>=6?3:2)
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

// 3. Rasterize lakes/water (always impassable)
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

export function lineOfSight(a,b,extra=0){
  const dist=distance(a,b)
  const steps=Math.ceil(dist/10),y0=height(a.x,a.z)+3.2+extra,y1=height(b.x,b.z)+2.8
  for(let i=1;i<steps;i++){
    const t=i/steps,x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t
    const obs=obstacleAt(x,z)
    const roof=obs===3?11:obs===2?7:0
    if(height(x,z)+roof>y0+(y1-y0)*t)return false
  }
  return true
}
