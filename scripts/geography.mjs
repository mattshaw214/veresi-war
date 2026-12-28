// Convert just the local region into metre coordinates. No network calls at game time.
import fs from 'node:fs'
import {PNG} from 'pngjs'
import {project,POINTS} from '../public/region.js'
const input=JSON.parse(fs.readFileSync('.cache/features.json'))
const tiles={}
for(const x of [2267,2268])for(const y of [1429,1430]){
  tiles[x+'-'+y]=PNG.sync.read(fs.readFileSync('.cache/'+x+'-'+y+'.png')).data
}
function altitude(x,z){
  const u=(19.301+(x-3000)/75130+180)*4096/360
  const v=(1-Math.asinh(Math.tan((47.653-(z-3000)/111185)*Math.PI/180))/Math.PI)*2048
  const data=tiles[Math.floor(u)+'-'+Math.floor(v)]
  const i=((Math.floor(v*256)%256)*256+Math.floor(u*256)%256)*4
  return Math.round((data[i]*256+data[i+1]+data[i+2]/256-32768)*10)
}
const heights=[]
for(let j=0;j<=250;j++)for(let i=0;i<=250;i++)heights.push(altitude(24*i,24*j))
const map={heights,roads:[],rail:[],streams:[],water:[],woods:[],fields:[],towns:[],houses:[],trees:[]}
const centers=[]
const xy=p=>project(p.lat,p.lon)
const eq=(a,b)=>a[0]===b[0]&&a[1]===b[1]
function polygons(e){
  if(e.geometry)return [e.geometry.map(xy)]
  const parts=e.members.filter(m=>m.role!=='inner'&&m.geometry?.length).map(m=>m.geometry.map(xy))
  const rings=[]
  while(parts.length){
    const chain=parts.pop()
    while(!eq(chain[0],chain.at(-1))){
      const i=parts.findIndex(p=>eq(p[0],chain.at(-1))||eq(p.at(-1),chain.at(-1)))
      if(i<0)break
      const next=parts.splice(i,1)[0]
      if(eq(next.at(-1),chain.at(-1)))next.reverse()
      chain.push(...next.slice(1))
    }
    if(eq(chain[0],chain.at(-1)))rings.push(chain)
  }
  return rings
}
for(const e of input.elements){
  const t=e.tags
  if(e.type==='node'||!t)continue
  if(e.center){centers.push(xy(e.center));continue}
  for(const path of polygons(e)){
    if(!path.some(([x,z])=>x>-350&&x<6350&&z>-350&&z<6350))continue
    if(t.highway){
      const road=['primary','trunk','secondary','motorway'].includes(t.highway)?3:t.highway==='tertiary'?2:['service','track'].includes(t.highway)?0:1
      map.roads.push([road,path])
    }else if(t.railway)map.rail.push(path)
    else if(t.waterway)map.streams.push(path)
    else if(t.natural==='water')map.water.push(path)
    else if(['wood','scrub'].includes(t.natural)||t.landuse==='forest')map.woods.push(path)
    else if(['residential','industrial','commercial','retail'].includes(t.landuse))map.towns.push(path)
    else map.fields.push(path)
  }
}
function contains(path,x,z){
  let inside=false
  for(let i=0,j=path.length-1;i<path.length;j=i++){
    const [a,b]=path[i],[c,d]=path[j]
    if((b>z)!==(d>z)&&x<(c-a)*(z-b)/(d-b)+a)inside=!inside
  }
  return inside
}
let seed=441
const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
function clear(x,z){
  return x>16&&z>16&&x<5984&&z<5984&&!POINTS.some(p=>Math.hypot(p.x-x,p.z-z)<(p.base?180:80))&&!map.water.some(p=>contains(p,x,z))
}
const roads=[]
for(const [size,path] of map.roads)for(let i=1;i<path.length;i++){
  const [x,z]=path[i-1],[u,v]=path[i]
  const angle=Math.atan2(v-z,u-x)
  const n=Math.ceil(Math.hypot(v-z,u-x)/10)
  for(let j=0;j<n;j++)roads.push([x+(u-x)*j/n,z+(v-z)*j/n,angle,size])
}
for(const [x,z] of centers){
  if(rnd()>.14||!clear(x,z)||map.houses.some(([a,b])=>(x-a)**2+(z-b)**2<43**2))continue
  let near=100**2,angle=0
  for(const [a,b,r] of roads){
    const d=(x-a)**2+(z-b)**2
    if(d<near){near=d;angle=-r}
  }
  if(near>140)map.houses.push([x,z,+angle.toFixed(2)])
}
const woods=map.woods.map(path=>{
  const xs=path.map(p=>p[0]),zs=path.map(p=>p[1])
  return [Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs),path]
})
for(let i=0;i<32000;i++){
  const x=Math.floor(rnd()*6000),z=Math.floor(rnd()*6000)
  if(rnd()>.023&&!woods.some(([a,b,c,d,p])=>a<x&&x<c&&b<z&&z<d&&contains(p,x,z)))continue
  if(!clear(x,z)||map.houses.some(([a,b])=>(x-a)**2+(z-b)**2<140))continue
  if(roads.some(([a,b,,s])=>(x-a)**2+(z-b)**2<(s*2+4)**2))continue
  map.trees.push([x,z,7+Math.round(rnd()*10)])
}
map.roads.sort((a,b)=>a[0]-b[0])
fs.writeFileSync('public/data/region.js','// OpenStreetMap contributors (ODbL), EU-DEM via Mapzen. See README.\nexport default '+JSON.stringify(map)+'\n')
console.log(Object.entries(map).map(([k,v])=>[k,v.length]))
console.log(POINTS.map(p=>[p.name,p.x,p.z,altitude(p.x,p.z)/10]))
