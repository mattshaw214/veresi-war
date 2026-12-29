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

const map={heights,roads:[],rail:[],streams:[],water:[],woods:[],wetlands:[],fields:[],towns:[],houses:[],trees:[],labels:[]}
const buildingCenters=[]
const namedRoadSegs=new Map()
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
  if(e.center&&t.building){
    const [x,z]=xy(e.center)
    buildingCenters.push([x,z,t.building])
    continue
  }
  for(const path of polygons(e)){
    if(!path.some(([x,z])=>x>-2450&&x<8450&&z>-650&&z<6650))continue
    if(t.highway){
      const road=['primary','trunk','secondary','motorway'].includes(t.highway)?3:t.highway==='tertiary'?2:['service','track'].includes(t.highway)?0:1
      map.roads.push([road,path])
      if(road>=2&&t.name){
        if(!namedRoadSegs.has(t.name))namedRoadSegs.set(t.name,[])
        namedRoadSegs.get(t.name).push({road,path})
      }
    }else if(t.railway)map.rail.push(path)
    else if(t.waterway)map.streams.push(path)
    else if(t.natural==='water')map.water.push(path)
    else if(['wood','scrub'].includes(t.natural)||t.landuse==='forest')map.woods.push(path)
    else if(t.natural==='wetland')map.wetlands.push(path)
    else if(['residential','industrial','commercial','retail'].includes(t.landuse))map.towns.push(path)
    else map.fields.push(path)
  }
}

// Extract clean street labels for signature major roads inside the playable square
const majorNames=['Dózsa György út','Fő út','Szadai út','Árpád utca','Székely Bertalan út','Patak utca','Budapesti út','Mogyoródi utca','Csomádi út','Rákóczi Ferenc utca','Andrássy út','Lévai utca','Baross utca']
const allLabels=[]
for(const name of majorNames){
  const segs=namedRoadSegs.get(name)
  if(!segs)continue
  const inPlay=segs
    .map(({road,path})=>{
      const mid=path[Math.floor(path.length/2)]
      const a=path[0],b=path.at(-1)
      const len=Math.hypot(b[0]-a[0],b[1]-a[1])
      return {road,x:mid[0],z:mid[1],ang:Math.atan2(b[1]-a[1],b[0]-a[0]),len}
    })
    .filter(s=>s.x>220&&s.x<5780&&s.z>220&&s.z<5780&&s.len>60)
  // Pick well-spaced placements with no label-to-label overlaps
  const placed=[]
  for(const s of inPlay.sort((a,b)=>b.len-a.len)){
    if(placed.some(p=>Math.hypot(p.x-s.x,p.z-s.z)<1100))continue
    if(allLabels.some(p=>Math.hypot(p.x-s.x,p.z-s.z)<560))continue
    if(POINTS.some(p=>Math.hypot(p.x-s.x,p.z-s.z)<240))continue
    let ang=s.ang
    if(ang>Math.PI/2)ang-=Math.PI
    if(ang<-Math.PI/2)ang+=Math.PI
    placed.push(s)
    allLabels.push(s)
    map.labels.push([name,Math.round(s.x),Math.round(s.z),+ang.toFixed(2),s.road])
    if(placed.length>=(name==='Fő út'||name==='Dózsa György út'?2:1))break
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

const waterBoxes=map.water.map(path=>{
  const xs=path.map(p=>p[0]),zs=path.map(p=>p[1])
  return [Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs),path]
})
function inWater(x,z){
  return waterBoxes.some(([a,b,c,d,p])=>a<=x&&x<=c&&b<=z&&z<=d&&contains(p,x,z))
}
function clear(x,z,baseR=145,pointR=68){
  return x>20&&z>20&&x<5980&&z<5980&&!POINTS.some(p=>Math.hypot(p.x-x,p.z-z)<(p.base?baseR:pointR))&&!inWater(x,z)
}

// Spatial hash of road segments (sampled every 7m) for exact street orientation & clearance
const roadGrid=new Map()
const cellKey=(x,z,s)=>(Math.floor(x/s)<<12)^Math.floor(z/s)
const addGrid=(grid,x,z,s,item)=>{
  const k=cellKey(x,z,s)
  let arr=grid.get(k)
  if(!arr){arr=[];grid.set(k,arr)}
  arr.push(item)
}

for(const [tier,path] of map.roads){
  for(let i=1;i<path.length;i++){
    const [x,z]=path[i-1],[u,v]=path[i]
    if(Math.max(x,u)<-100||Math.min(x,u)>6100||Math.max(z,v)<-100||Math.min(z,v)>6100)continue
    const angle=Math.atan2(v-z,u-x)
    const n=Math.max(1,Math.ceil(Math.hypot(v-z,u-x)/7))
    for(let j=0;j<=n;j++){
      const px=x+(u-x)*j/n,pz=z+(v-z)*j/n
      addGrid(roadGrid,px,pz,40,[px,pz,angle,tier])
    }
  }
}

function nearestRoad(x,z){
  const cx=Math.floor(x/40),cz=Math.floor(z/40)
  let bestD=Infinity,bestA=0,bestT=0
  for(let i=cx-2;i<=cx+2;i++)for(let j=cz-2;j<=cz+2;j++){
    const arr=roadGrid.get((i<<12)^j)
    if(!arr)continue
    for(const r of arr){
      const d=Math.hypot(x-r[0],z-r[1])
      if(d<bestD){bestD=d;bestA=r[2];bestT=r[3]}
    }
  }
  return {d:bestD,angle:bestA,tier:bestT}
}

function roadTooClose(x,z,extraPad=0){
  const cx=Math.floor(x/40),cz=Math.floor(z/40)
  // Minimum distance from road centerline to building center by road tier:
  // tier 0 (track/service): 7m, tier 1 (residential): 10m, tier 2 (tertiary): 12.5m, tier 3 (main road): 15m
  const clearDist=[7,10,12.5,15]
  for(let i=cx-1;i<=cx+1;i++)for(let j=cz-1;j<=cz+1;j++){
    const arr=roadGrid.get((i<<12)^j)
    if(!arr)continue
    for(const r of arr){
      const lim=clearDist[r[3]]+extraPad
      if((x-r[0])**2+(z-r[1])**2<lim*lim)return true
    }
  }
  return false
}

// Classify OSM buildings into architectural kinds:
// 0..5 = Hungarian village houses, 6 = civic/commercial/school/apartments, 7 = industrial/warehouse, 8 = church
function classifyBuilding(tag){
  if(tag==='church')return 8
  if(tag==='industrial'||tag==='warehouse')return 7
  if(['commercial','retail','school','kindergarten','apartments','public','office','train_station'].includes(tag))return 6
  return Math.floor(rnd()*6)
}

const houseGrid=new Map()
function houseTooClose(x,z,minD){
  const cx=Math.floor(x/32),cz=Math.floor(z/32)
  for(let i=cx-1;i<=cx+1;i++)for(let j=cz-1;j<=cz+1;j++){
    const arr=houseGrid.get((i<<12)^j)
    if(!arr)continue
    for(const h of arr){
      const pad=(h[3]>=6?4:0)
      const lim=minD+pad
      if((x-h[0])**2+(z-h[1])**2<lim*lim)return true
    }
  }
  return false
}

// Prioritize landmark/larger buildings first, then pack real village buildings along every street
const candidates=buildingCenters.map(([x,z,tag])=>({x,z,kind:classifyBuilding(tag)}))
candidates.sort((a,b)=>(b.kind>=6?b.kind:0)-(a.kind>=6?a.kind:0))

for(const c of candidates){
  const {x,z,kind}=c
  if(!clear(x,z,145,68))continue
  const large=kind>=6
  if(roadTooClose(x,z,large?4:0))continue
  const nr=nearestRoad(x,z)
  // Keep realistic ~21m house-to-house plot spacing (26m for larger civic/industrial buildings)
  if(houseTooClose(x,z,large?26:21))continue
  const angle=nr.d<120?-nr.angle:0
  const entry=[x,z,+angle.toFixed(2),kind]
  map.houses.push(entry)
  addGrid(houseGrid,x,z,32,entry)
}

const woods=map.woods.map(path=>{
  const xs=path.map(p=>p[0]),zs=path.map(p=>p[1])
  return [Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs),path]
})
function inWoods(x,z){
  return woods.some(([a,b,c,d,p])=>a<x&&x<c&&b<z&&z<d&&contains(p,x,z))
}
function plant(x,z,size){
  if(!clear(x,z,145,68)||houseTooClose(x,z,13)||roadTooClose(x,z,-2))return
  map.trees.push([Math.round(x),Math.round(z),size])
}
// Closed canopy inside mapped OSM woods: 11 m spacing and full crowns so interiors read as thick forest.
for(let z=22;z<5978;z+=11){
  for(let x=22;x<5978;x+=11){
    const px=x+(rnd()-.5)*7,pz=z+(rnd()-.5)*7
    if(inWoods(px,pz))plant(px,pz,16+Math.round(rnd()*11))
  }
}
// Sparse smaller trees in open country.
for(let i=0;i<900;i++){
  const x=Math.floor(rnd()*6000),z=Math.floor(rnd()*6000)
  if(!inWoods(x,z))plant(x,z,7+Math.round(rnd()*10))
}

map.roads.sort((a,b)=>a[0]-b[0])
fs.writeFileSync('public/data/region.js','// OpenStreetMap contributors (ODbL), EU-DEM via Mapzen. See README.\nexport default '+JSON.stringify(map)+'\n')
console.log(Object.entries(map).map(([k,v])=>[k,v.length]))
console.log('Road labels:', map.labels)
console.log(POINTS.map(p=>[p.name,p.x,p.z,altitude(p.x,p.z)/10]))
