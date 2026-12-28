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
// Bake a four-metre collision grid, independent of screen zoom.
const N=SIZE/4,mask=new Uint8Array(N*N)
export function walkable(x,z){
  return x>=4&&z>=4&&x<SIZE-4&&z<SIZE-4&&!mask[(z>>2)*N+(x>>2)]
}
function disk(x,z,r){
  for(let i=(x-r)>>2;i<=(x+r)>>2;i++)for(let j=(z-r)>>2;j<=(z+r)>>2;j++){
    if(i>=0&&i<N&&j>=0&&j<N&&(i*4+2-x)**2+(j*4+2-z)**2<=r*r)mask[j*N+i]=2
  }
}
for(const [x,z] of terrain.houses)disk(x,z,9)
for(const b of BASES)disk(b.x-34,b.z-32,22)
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
  const steps=Math.ceil(distance(a,b)/12),y0=height(a.x,a.z)+4+extra,y1=height(b.x,b.z)+3
  for(let i=1;i<steps;i++){
    const t=i/steps,x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t
    if(height(x,z)>y0+(y1-y0)*t)return false
  }
  return true
}
