import {chromium} from 'playwright'
import {startServer} from '../server.mjs'
import {writeFile,readFile} from 'node:fs/promises'
import {project} from '../public/region.js'
const host=await startServer({port:0})
const browser=await chromium.launch({channel:'chrome'})
const homes=JSON.parse(await readFile('.cache/features.json')).elements.filter(e=>e.center&&e.tags?.building).map(e=>project(e.center.lat,e.center.lon))
try{
 const page=await browser.newPage()
 await page.route(host.url+'/paint',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}))
 await page.goto(host.url+'/paint')
 for(const mode of ['ground','atlas']){
 const data=await page.evaluate(async({mode,homes})=>{
  const {terrain:t,height,clamp}=await import('/world.js')
  const atlas=mode==='atlas'
  const scale=atlas?.4:.512
  const w=atlas?4320:3072,h=atlas?2880:3072
  const canvas=document.createElement('canvas')
  canvas.width=w;canvas.height=h
  const c=canvas.getContext('2d',{willReadFrequently:true})
  const dx=w/2-3000*scale,dz=h/2-3000*scale
  c.setTransform(scale,0,0,scale,dx,dz)
  let seed=2126
  const r=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const pick=a=>a[Math.floor(r()*a.length)]
  const path=p=>{c.beginPath();for(const [x,z] of p)c.lineTo(x,z)}
  const fill=(p,col)=>{path(p);c.fillStyle=col;c.fill()}
  const stroke=(p,col,width)=>{path(p);c.strokeStyle=col;c.lineWidth=width;c.stroke()}
  const dot=(x,z,r,col)=>{c.fillStyle=col;c.beginPath();c.arc(x,z,r,0,Math.PI*2);c.fill()}
  c.lineCap=c.lineJoin='round'
  c.fillStyle=atlas?'#b6b781':'#a7ad67';c.fillRect(-2500,-650,11000,7400)
  const cols=atlas?['#c5bf8c','#b3bc83','#c6b67a','#9fa66e','#acb681','#ddd09b','#c0b27a']:['#c2b56c','#b4ae66','#999d58','#bbb86f','#96a55e','#b6ad78']
  for(let i=0;i<600;i++){
    const x=r()*11000-2500,z=r()*7300-650
    c.save();c.translate(x,z);c.rotate(Math.round((x+1.4*z)/640)*.31)
    const a=80+r()*390,b=110+r()*400
    c.globalAlpha=atlas?.48:.35
    c.fillStyle=pick(cols);c.fillRect(-a/2,-b/2,a,b)
    c.globalAlpha=.065;c.fillStyle='#594821'
    for(let n=0;n<a;n+=11)c.fillRect(n-a/2,-b/2,2,b)
    c.restore()
  }
  for(const p of t.fields){
    fill(p,pick(cols));stroke(p,'rgba(108,96,59,.25)',5)
    c.save();path(p);c.clip();c.translate(...p[0]);c.rotate(r()*3)
    c.fillStyle='rgba(104,83,42,.083)'
    for(let i=-2000;i<2000;i+=12)c.fillRect(i,-2600,3,5200)
    c.restore()
  }
  for(const p of t.towns)fill(p,atlas?'#c5b88c':'#adab75')
  for(const p of t.woods)fill(p,atlas?'#788e59':'#697f46')
  if(atlas){
    for(const [x,z,size] of t.trees){
      for(let j=0;j<7;j++){
        const a=x+(r()-.5)*95,b=z+(r()-.5)*95,s=(.55+r())*size*1.35
        dot(a+6,b+8,s,'rgba(44,59,39,.32)')
        dot(a,b,s,pick(['#7e915b','#899962','#718754','#667e4b','#859760']))
        dot(a-s*.26,b-s*.32,s*.55,'rgba(194,197,122,.24)')
      }
    }
  }
  for(const p of t.streams)stroke(p,atlas?'#749e98':'#558878',atlas?6:2)
  for(const p of t.water){
    if(atlas){stroke(p,'#e1d09e',23);stroke(p,'#607e72',14)}
    fill(p,atlas?'#609ca2':'#518d93')
    if(atlas)stroke(p,'#93b7ac',6)
  }
  if(atlas)for(const p of t.rail){
    stroke(p,'#d7c7a2',19);stroke(p,'#6f6148',9)
    c.setLineDash([12,10]);stroke(p,'#f1deb3',4);c.setLineDash([])
  }
  for(const [s,p] of t.roads){
    if(atlas){
      if(s>0)stroke(p,['','#a79873','#a58b60','#92734d'][s],[2,11,18,24][s])
      stroke(p,['#d8caa0','#eddeb5','#f8e1ae','#f3cd81'][s],[5,7,12,17][s])
    }else{
      const width=[4,6,8,11][s]
      stroke(p,'#b3a073',width+2.5)
      stroke(p,s?'#848078':'#bca77d',width)
    }
  }
  if(atlas){
    for(const [x,z] of homes){
      if(r()>.65)continue
      const a=7+r()*10,b=a*.64
      c.save();c.translate(x,z);c.rotate(r()>.5?.54:-.73)
      c.fillStyle='rgba(68,61,40,.44)';c.fillRect(1,4,a+1,b+3)
      c.fillStyle=pick(['#997358','#b98d62','#95826b','#ab8159','#a86549']);c.fillRect(0,0,a,b)
      c.fillStyle='#d2aa84';c.fillRect(0,0,a,b/2)
      c.restore()
    }
  }
  const pixels=c.getImageData(0,0,w,h),raw=pixels.data
  const grid=Float32Array.from({length:512*512},()=>r()-.5)
  function noise(x,z){
    const i=Math.floor(x),j=Math.floor(z),u=x-i,v=z-j
    const a=(i&511),b=(j&511)*512,d=((j+1)&511)*512,e=(i+1)&511
    return (grid[b+a]*(1-u)+grid[b+e]*u)*(1-v)+(grid[d+a]*(1-u)+grid[d+e]*u)*v
  }
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const n=(j*w+i)*4,x=(i-dx)/scale,z=(j-dz)/scale
    const paper=(r()-.5)*17+noise(i*.03,j*.03)*15+noise(i*.14,j*.14)*12+noise(i*.005,j*.005)*18
    let l=paper
    if(atlas){
      const X=6000-Math.abs(6000-Math.abs(x)),Z=6000-Math.abs(6000-Math.abs(z))
      const y=height(X,Z),a=height(X+28,Z+28)-height(X-28,Z-28)
      const grad=Math.min(1,Math.hypot(height(X+24,Z)-y,height(X,Z+24)-y)/2.3)
      l+=clamp(a*1.42,-27,24)+clamp((height(X+90,Z+90)-height(X-90,Z-90))*.58,-18,18)
      const k=Math.abs(y-Math.round(y/10)*10)
      if(k<.34*grad)l-=19*grad
      if(Math.abs(y-Math.round(y/50)*50)<.66*grad)l-=12*grad
    }
    for(let q=0;q<3;q++)raw[n+q]+=l
  }
  c.putImageData(pixels,0,0)
  return canvas.toDataURL('image/webp',atlas?.94:.89).split(',')[1]
 },{mode,homes})
 await writeFile('public/data/'+mode+'.webp',Buffer.from(data,'base64'))
 console.log(mode,Math.round(data.length*.75/1024)+'KB')
 }
} finally {await browser.close();host.close()}
