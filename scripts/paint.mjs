import {chromium} from 'playwright'
import {startServer} from '../server.mjs'
import {writeFile} from 'node:fs/promises'

const host=await startServer({port:0})
const browser=await chromium.launch({channel:'chrome'})
try{
 const page=await browser.newPage()
 await page.route(host.url+'/paint',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}))
 await page.goto(host.url+'/paint')
 for(const mode of ['ground','atlas']){
 const data=await page.evaluate(async({mode})=>{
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
  for(const p of t.wetlands||[]){
    fill(p,atlas?'#6d8458':'#5c784c')
    stroke(p,atlas?'rgba(58,82,52,.42)':'rgba(46,70,48,.34)',4)
    c.save();path(p);c.clip()
    c.strokeStyle=atlas?'rgba(78,98,48,.38)':'rgba(62,86,46,.3)'
    c.lineWidth=1.5
    const [ox,oz]=p[0]
    for(let i=-40;i<80;i++){
      const x=ox+((i*37)%220)-40,z=oz+((i*53)%220)-40
      c.beginPath();c.moveTo(x,z);c.lineTo(x+2,z-9-r()*6);c.stroke()
    }
    c.restore()
  }
  for(const p of t.towns)fill(p,atlas?'#c7bc93':'#aba976')
  for(const p of t.woods){
    fill(p,atlas?'#3f5a30':'#345028')
    const xs=p.map(q=>q[0]),zs=p.map(q=>q[1])
    const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs)
    c.save();path(p);c.clip()
    const step=atlas?16:22
    for(let z=minZ;z<maxZ;z+=step)for(let x=minX;x<maxX;x+=step){
      const a=x+(r()-.5)*step,b=z+(r()-.5)*step,s=step*(.55+r()*.45)
      dot(a,b,s,pick(atlas?['#4a6736','#54703c','#3d582c','#5b7840']:['#3f5c2c','#486834','#355026','#4e6e38']))
    }
    c.restore()
  }
  for(const [x,z,size] of t.trees){
    const crowns=atlas?8:5
    for(let j=0;j<crowns;j++){
      const a=x+(r()-.5)*size*1.15,b=z+(r()-.5)*size*1.15,s=(.72+r()*.7)*size*(atlas?1.05:.82)
      dot(a+4,b+6,s,'rgba(28,42,24,.38)')
      dot(a,b,s,pick(['#5d7a3c','#6b8844','#4e6c34','#3f5c2c','#73904a']))
      dot(a-s*.22,b-s*.28,s*.48,'rgba(168,184,96,.2)')
    }
  }
  for(const p of t.streams)stroke(p,atlas?'#749e98':'#558878',atlas?6:2.5)
  for(const p of t.water){
    if(atlas){stroke(p,'#e1d09e',23);stroke(p,'#607e72',14)}
    fill(p,atlas?'#609ca2':'#518d93')
    if(atlas)stroke(p,'#93b7ac',6)
  }
  if(atlas)for(const p of t.rail){
    stroke(p,'#d7c7a2',19);stroke(p,'#6f6148',9)
    c.setLineDash([12,10]);stroke(p,'#f1deb3',4);c.setLineDash([])
  }

  // Draw road network in two clean passes (casings first, then fills) so intersections join seamlessly
  // and major avenues (Szada Dózsa György út, Veresegyház/Erdőkertes Fő út, Szadai út) stand out unmistakably.
  if(atlas){
    for(const [s,p] of t.roads){
      if(s===0)stroke(p,'#b9ab81',5.5)
      else stroke(p,['','#8f8161','#7c6442','#654b2b'][s],[0,12.5,18.5,27][s])
    }
    for(const [s,p] of t.roads){
      stroke(p,['#d8caa0','#f2e6c8','#fae3a1','#f8c866'][s],[4,8.5,13,19.5][s])
    }
    c.setLineDash([18,16])
    for(const [s,p] of t.roads){
      if(s===3)stroke(p,'rgba(255,248,220,.72)',2.2)
    }
    c.setLineDash([])
  }else{
    const widths=[4.5,7,10,13.5]
    for(const [s,p] of t.roads){
      stroke(p,s>1?'#dcd2bc':'#b3a27a',widths[s]+2.6)
    }
    for(const [s,p] of t.roads){
      stroke(p,['#bca882','#8f8b80','#7b7f7a','#656d6c'][s],widths[s])
    }
    c.setLineDash([7,9])
    for(const [s,p] of t.roads){
      if(s>=2)stroke(p,'rgba(255,244,212,.68)',1.2)
    }
    c.setLineDash([])
  }

  // Draw the EXACT collidable & 3D buildings from terrain.houses (100% unified 2D/3D/collision geometry!)
  const houseRoofs=['#a6583a','#954834','#6c5e54','#8c4e3a','#b86440','#845147']
  for(const [x,z,angle=0,kind=0] of t.houses){
    const dims=kind===8?[10.5,16.5]:kind===7?[18.5,12.8]:kind===6?[15,11]:(kind%2?[9,9.8]:[9.6,10.2])
    const [bw,bd]=dims
    c.save()
    c.translate(x,z)
    c.rotate(-angle)
    if(atlas){
      c.fillStyle='rgba(38,34,24,.46)'
      c.fillRect(-bw/2+2.5,-bd/2+3.5,bw,bd)
      const col=kind===8?'#d7d2be':kind===7?'#647072':kind===6?'#b8714a':houseRoofs[kind%6]
      c.fillStyle=col
      c.fillRect(-bw/2,-bd/2,bw,bd)
      // Lit roof pitch half
      c.fillStyle=kind===8?'#f7f3e4':kind===7?'#828f91':kind===6?'#d99568':'rgba(255,222,180,.28)'
      c.fillRect(-bw/2,-bd/2,bw,bd/2)
      c.strokeStyle='rgba(36,28,20,.55)'
      c.lineWidth=1.4
      c.strokeRect(-bw/2,-bd/2,bw,bd)
      if(kind===8){
        // Church tower marker
        c.fillStyle='#465b55'
        c.fillRect(-2.4,bd/2-4.4,4.8,4.4)
      }
    }else{
      // Subtle gravel/courtyard pad beneath each 3D building
      c.fillStyle='rgba(155,146,120,.58)'
      c.fillRect(-bw/2-2,-bd/2-2,bw+4,bd+4)
    }
    c.restore()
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
    const paper=(r()-.5)*14+noise(i*.03,j*.03)*13+noise(i*.14,j*.14)*10+noise(i*.005,j*.005)*15
    let l=paper
    if(atlas){
      const X=6000-Math.abs(6000-Math.abs(x)),Z=6000-Math.abs(6000-Math.abs(z))
      const y=height(X,Z),a=height(X+28,Z+28)-height(X-28,Z-28)
      const grad=Math.min(1,Math.hypot(height(X+24,Z)-y,height(X,Z+24)-y)/2.3)
      l+=clamp(a*1.38,-26,23)+clamp((height(X+90,Z+90)-height(X-90,Z-90))*.55,-17,17)
      const k=Math.abs(y-Math.round(y/10)*10)
      if(k<.34*grad)l-=18*grad
      if(Math.abs(y-Math.round(y/50)*50)<.66*grad)l-=11*grad
    }
    for(let q=0;q<3;q++)raw[n+q]+=l
  }
  c.putImageData(pixels,0,0)
  return canvas.toDataURL('image/webp',atlas?.94:.89).split(',')[1]
 },{mode})
 await writeFile('public/data/'+mode+'.webp',Buffer.from(data,'base64'))
 console.log(mode,Math.round(data.length*.75/1024)+'KB')
 }
} finally {await browser.close();host.close()}
