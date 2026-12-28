import {walkable,roadAt,distance,clamp} from './public/world.js'

export function clear(a,b){
  const n=Math.ceil(distance(a,b)/2)
  for(let i=1;i<=n;i++)if(!walkable(a.x+(b.x-a.x)*i/n,a.z+(b.z-a.z)*i/n))return false
  return true
}
export function dry(x,z){
  x=clamp(x,10,5990);z=clamp(z,10,5990)
  if(walkable(x,z))return {x,z}
  for(let r=4;r<=600;r+=4)for(let k=0;k<32;k++){
    const a=k*Math.PI/16,u=x+r*Math.sin(a),v=z+r*Math.cos(a)
    if(walkable(u,v))return {x:u,z:v}
  }
  return null
}

// Road-aware weighted A* with building/water avoidance.
// Tanks prefer main avenues (Dózsa György út, Fő út, Szadai út) and side streets through towns.
const cell=12,N=6000/cell
const roadCost=[1.0,0.9,0.82,0.75]

function push(h,a){
  let i=h.length
  h.push(a)
  while(i>0){
    const j=(i-1)>>1
    if(h[j].f<=a.f)break
    h[i]=h[j];i=j
  }
  h[i]=a
}
function pop(h){
  const a=h[0],last=h.pop()
  if(h.length){
    let i=0
    while(i*2+1<h.length){
      let j=i*2+1
      if(j+1<h.length&&h[j+1].f<h[j].f)j++
      if(last.f<=h[j].f)break
      h[i]=h[j];i=j
    }
    h[i]=last
  }
  return a
}
const offsets=[[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]]

export function pathTo(start,goal){
  const end=dry(goal.x,goal.z)
  if(!end)return []
  // Direct shortcut only for short unobstructed hops (< 220m); longer routes consider roads & buildings
  if(distance(start,end)<220&&clear(start,end))return [end]
  const heap=[],best=new Map()
  function visit(prev,i,j){
    if(i<0||j<0||i>=N||j>=N)return
    const key=j*N+i,x=(i+.5)*cell,z=(j+.5)*cell
    if(!walkable(x,z))return
    const step=Math.hypot(x-prev.x,z-prev.z)*roadCost[roadAt(x,z)]
    const g=prev.g+step
    if((best.get(key)??Infinity)<=g)return
    const p={x,z,key,g,prev,f:g+0.92*Math.hypot(end.x-x,end.z-z)}
    if(!clear(prev,p))return
    best.set(key,g);push(heap,p)
  }
  const first={x:start.x,z:start.z,g:0}
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)visit(first,Math.floor(start.x/cell)+i,Math.floor(start.z/cell)+j)
  while(heap.length&&best.size<55000){
    const p=pop(heap)
    if(best.get(p.key)<p.g)continue
    if(distance(p,end)<36&&clear(p,end)){
      const raw=[end]
      let node=p
      while(node!==first){raw.push({x:node.x,z:node.z});node=node.prev}
      raw.push({x:start.x,z:start.z})
      raw.reverse()
      // String-pull while preserving road bends and guaranteed obstacle clearance
      const out=[]
      let anchor=0
      while(anchor<raw.length-1){
        let far=anchor+1
        for(let k=Math.min(raw.length-1,anchor+10);k>anchor+1;k--){
          if(clear(raw[anchor],raw[k])){
            // Keep road alignment if staying on a major road avoids cutting across open ground
            const mid=raw[(anchor+k)>>1]
            const midDirect={x:(raw[anchor].x+raw[k].x)/2,z:(raw[anchor].z+raw[k].z)/2}
            if(roadAt(mid.x,mid.z)>=2&&roadAt(midDirect.x,midDirect.z)<2&&distance(raw[anchor],raw[k])>70)continue
            far=k;break
          }
        }
        out.push(raw[far])
        anchor=far
      }
      return out
    }
    for(const [di,dj] of offsets)visit(p,Math.floor(p.x/cell)+di,Math.floor(p.z/cell)+dj)
  }
  return clear(start,end)?[end]:[]
}
