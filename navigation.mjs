import {walkable,distance,clamp} from './public/world.js'

export function clear(a,b){
  const n=Math.ceil(distance(a,b)/2)
  for(let i=1;i<=n;i++)if(!walkable(a.x+(b.x-a.x)*i/n,a.z+(b.z-a.z)*i/n))return false
  return true
}
export function dry(x,z){
  x=clamp(x,10,5990);z=clamp(z,10,5990)
  if(walkable(x,z))return {x,z}
  for(let r=6;r<=600;r+=6)for(let k=0;k<32;k++){
    const a=k*Math.PI/16,u=x+r*Math.sin(a),v=z+r*Math.cos(a)
    if(walkable(u,v))return {x:u,z:v}
  }
  return null
}
// Weighted A* with direct shortcuts. Search only for obstructed orders.
const cell=16,N=6000/cell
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
  if(clear(start,end))return [end]
  const heap=[],best=new Map()
  function visit(prev,i,j){
    const key=j*N+i, x=(i+.5)*cell,z=(j+.5)*cell
    if(!walkable(x,z))return
    const g=prev.g+Math.hypot(x-prev.x,z-prev.z)
    if((best.get(key)??Infinity)<=g)return
    const p={x,z,key,g,prev,f:g+1.15*Math.hypot(end.x-x,end.z-z)}
    if(!clear(prev,p))return
    best.set(key,g);push(heap,p)
  }
  const first={x:start.x,z:start.z,g:0}
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)visit(first,Math.floor(start.x/cell)+i,Math.floor(start.z/cell)+j)
  while(heap.length&&best.size<28000){
    const p=pop(heap)
    if(best.get(p.key)<p.g)continue
    if(distance(p,end)<40&&clear(p,end)){
      const path=[end]
      let node=p
      while(node!==first){
        if(!clear(node.prev,path.at(-1)))path.push({x:node.x,z:node.z})
        node=node.prev
      }
      return path.reverse()
    }
    for(const [di,dj] of offsets)visit(p,Math.floor(p.x/cell)+di,Math.floor(p.z/cell)+dj)
  }
  return []
}
