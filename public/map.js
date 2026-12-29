import {BASES,POINTS,SIZE,clamp,distance,walkable,terrain} from './world.js'
import {TYPES,BUILD_RADIUS,CAP_RADIUS,AOE,DRONE} from './rules.js'

const ATLAS_W=4320,ATLAS_H=2880,ATLAS_SCALE=0.4
const ATLAS_X=-960/ATLAS_SCALE,ATLAS_Z=-240/ATLAS_SCALE
const ATLAS_MW=ATLAS_W/ATLAS_SCALE,ATLAS_MH=ATLAS_H/ATLAS_SCALE

const FOG_SIZE=240
const TEAM_FILL=['#3388c2','#cf4e3c','#3a966e']
const TEAM_LIGHT=['#7cc0ec','#f29282','#7fd1aa']
export const MARK_LOOK={
  rally:{color:'#e5c27b',label:'RALLY'},
  danger:{color:'#ff5a45',label:'DANGER'},
  meet:{color:'#6ec8ff',label:'MEET'}
}

export class MapView{
  constructor(canvas){
    this.canvas=canvas
    this.ctx=canvas.getContext('2d')
    this.width=1
    this.height=1
    this.dpr=1
    this.cx=SIZE/2
    this.cz=SIZE/2
    this.zoom=0.14
    this.offsetX=0
    this.atlas=null
    this.atlasReady=false
    this.fogCanvas=document.createElement('canvas')
    this.fogCanvas.width=this.fogCanvas.height=FOG_SIZE
    this.fogCtx=this.fogCanvas.getContext('2d')
    this.pings=[]
    this.marquee=null
    this.hoverUnit=null
    this.cursorWorld=null
    this.loadAtlas()
    this.resize()
  }

  loadAtlas(){
    const img=new Image()
    img.decoding='async'
    img.src='/data/atlas.webp'
    img.onload=()=>{this.atlas=img;this.atlasReady=true}
  }

  resize(){
    const rect=this.canvas.getBoundingClientRect()
    this.width=Math.max(1,Math.round(rect.width))
    this.height=Math.max(1,Math.round(rect.height))
    this.dpr=Math.min(window.devicePixelRatio||1,2)
    this.canvas.width=Math.round(this.width*this.dpr)
    this.canvas.height=Math.round(this.height*this.dpr)
  }

  minZoom(){
    return Math.min(this.width/6900,this.height/6500)
  }

  fit(sidebarWidth=0){
    this.offsetX=sidebarWidth/2
    const availW=Math.max(240,this.width-sidebarWidth)
    this.cx=SIZE/2
    this.cz=SIZE/2
    this.zoom=Math.min(availW/6350,this.height/6350)
  }

  centerOn(x,z,zoom=null){
    this.cx=clamp(x,0,SIZE)
    this.cz=clamp(z,0,SIZE)
    if(zoom!=null)this.zoom=clamp(zoom,this.minZoom(),2.2)
  }

  zoomBy(factor,sx=this.width/2+this.offsetX,sy=this.height/2){
    const before=this.screenToWorld(sx,sy)
    this.zoom=clamp(this.zoom*factor,this.minZoom(),2.2)
    const after=this.screenToWorld(sx,sy)
    this.cx=clamp(this.cx+(before.x-after.x),-350,SIZE+350)
    this.cz=clamp(this.cz+(before.z-after.z),-350,SIZE+350)
  }

  panBy(dx,dy){
    this.cx=clamp(this.cx-dx/this.zoom,-350,SIZE+350)
    this.cz=clamp(this.cz-dy/this.zoom,-350,SIZE+350)
  }

  worldToScreen(x,z){
    return {
      x:(x-this.cx)*this.zoom+this.width/2+this.offsetX,
      y:(z-this.cz)*this.zoom+this.height/2
    }
  }

  screenToWorld(sx,sy){
    return {
      x:(sx-this.width/2-this.offsetX)/this.zoom+this.cx,
      z:(sy-this.height/2)/this.zoom+this.cz
    }
  }

  addPing(x,z,color='#e5c27b',kind='move'){
    this.pings.push({x,z,color,kind,at:performance.now()})
  }

  pickUnit(state,sx,sy,filter=null){
    if(!state)return null
    let best=null,bestD=24
    for(const u of state.units){
      if(u.disguised)continue
      if(filter&&!filter(u))continue
      const p=this.worldToScreen(u.x,u.z)
      const d=Math.hypot(p.x-sx,p.y-sy)
      if(d<bestD){bestD=d;best=u}
    }
    return best
  }

  pickMarker(state,sx,sy){
    if(!state)return null
    let best=null,bestD=20
    for(const m of state.markers||[]){
      const p=this.worldToScreen(m.x,m.z)
      const d=Math.hypot(p.x-sx,p.y-sy)
      if(d<bestD){bestD=d;best=m}
    }
    return best
  }

  pickPoint(state,sx,sy,filter=null){
    if(!state)return -1
    let best=-1,bestD=28
    for(let i=0;i<state.points.length;i++){
      const pt=state.points[i]
      if(filter&&!filter(pt,i))continue
      const p=this.worldToScreen(pt.x,pt.z)
      const d=Math.hypot(p.x-sx,p.y-sy)
      if(d<bestD){bestD=d;best=i}
    }
    return best
  }

  unitsInBox(state,team,x0,y0,x1,y1){
    if(!state)return []
    const loX=Math.min(x0,x1),hiX=Math.max(x0,x1)
    const loY=Math.min(y0,y1),hiY=Math.max(y0,y1)
    const ids=[]
    for(const u of state.units){
      if(u.disguised||u.team!==team||u.kind==='gun')continue
      const p=this.worldToScreen(u.x,u.z)
      if(p.x>=loX&&p.x<=hiX&&p.y>=loY&&p.y<=hiY)ids.push(u.id)
    }
    return ids
  }

  render({state=null,myTeam=0,selectedTeam=0,selected=new Set(),mode=null,now=performance.now()}={}){
    const ctx=this.ctx
    ctx.setTransform(this.dpr,0,0,this.dpr,0,0)
    ctx.fillStyle='#a8a878'
    ctx.fillRect(0,0,this.width,this.height)

    // World-space pass: atlas, boundary, fog, placement rings, order lines, effects
    ctx.save()
    ctx.translate(this.width/2+this.offsetX,this.height/2)
    ctx.scale(this.zoom,this.zoom)
    ctx.translate(-this.cx,-this.cz)

    if(this.atlasReady){
      ctx.drawImage(this.atlas,ATLAS_X,ATLAS_Z,ATLAS_MW,ATLAS_MH)
    }

    this.drawBoundary(ctx)

    if(state){
      const side=state.sides[myTeam]
      if(state.winner===null&&side&&!side.out){
        this.drawFog(ctx,state,myTeam)
      }
      if(mode==='gun')this.drawBuildZones(ctx,state,myTeam)
      this.drawDestruction(ctx,state)
      this.drawPointRings(ctx,state,now)
      if(!side?.out)this.drawRallyLines(ctx,state,myTeam,mode,now)
      this.drawQueuedGuns(ctx,state,myTeam)
      this.drawOrders(ctx,state,myTeam,selected)
      this.drawEffects(ctx,state)
      if(mode==='gun'&&this.cursorWorld)this.drawGunGhost(ctx,state,myTeam,this.cursorWorld)
      if(mode==='barrage'&&this.cursorWorld)this.drawBarrageCursor(ctx,this.cursorWorld,now)
    }else{
      this.drawPreviewRings(ctx,selectedTeam,now)
    }

    ctx.restore()

    // Screen-space pass: street names, crisp icons, labels, health bars, pings, marquee
    this.drawStreetLabels(ctx)
    if(state){
      this.drawPointMarkers(ctx,state,myTeam,now)
      if(!state.sides[myTeam]?.out)this.drawRallyFlags(ctx,state,myTeam,mode)
      this.drawTacticalMarkers(ctx,state,mode)
      this.drawPickupsAndDrones(ctx,state,now)
      this.drawUnits(ctx,state,myTeam,selected)
    }else{
      this.drawPreviewMarkers(ctx,selectedTeam)
    }

    this.drawPings(ctx,now)
    if(this.marquee)this.drawMarquee(ctx,this.marquee)
  }

  drawBoundary(ctx){
    ctx.save()
    ctx.fillStyle='rgba(20,28,23,0.22)'
    ctx.beginPath()
    ctx.rect(-5000,-5000,16000,16000)
    ctx.rect(0,0,SIZE,SIZE)
    ctx.fill('evenodd')
    ctx.strokeStyle='rgba(232,216,170,0.65)'
    ctx.lineWidth=2/this.zoom
    ctx.strokeRect(0,0,SIZE,SIZE)
    ctx.restore()
  }

  updateFog(state,team){
    const fc=this.fogCtx
    const s=FOG_SIZE/SIZE
    fc.globalCompositeOperation='source-over'
    fc.clearRect(0,0,FOG_SIZE,FOG_SIZE)
    fc.fillStyle='rgba(19,29,25,0.42)'
    fc.fillRect(0,0,FOG_SIZE,FOG_SIZE)
    fc.globalCompositeOperation='destination-out'

    const reveal=(x,z,r)=>{
      const gx=x*s,gz=z*s,gr=r*s
      const grad=fc.createRadialGradient(gx,gz,gr*0.68,gx,gz,gr)
      grad.addColorStop(0,'rgba(0,0,0,1)')
      grad.addColorStop(1,'rgba(0,0,0,0)')
      fc.fillStyle=grad
      fc.beginPath()
      fc.arc(gx,gz,gr,0,Math.PI*2)
      fc.fill()
    }

    const groups=state.groups||[0,1,2]
    const isAlly=t=>t>=0&&groups[t]===groups[team]
    for(const p of state.points){
      if(isAlly(p.owner))reveal(p.x,p.z,p.base?860:470)
    }
    for(const u of state.units){
      if(isAlly(u.team))reveal(u.x,u.z,u.sight||TYPES[u.kind].sight)
    }
    for(const d of state.drones||[]){
      if(isAlly(d.team))reveal(d.x,d.z,DRONE.sight)
    }
  }

  drawFog(ctx,state,team){
    this.updateFog(state,team)
    ctx.drawImage(this.fogCanvas,0,0,SIZE,SIZE)
  }

  drawBuildZones(ctx,state,team){
    ctx.save()
    for(const p of state.points){
      if(p.owner!==team)continue
      ctx.beginPath()
      ctx.arc(p.x,p.z,BUILD_RADIUS,0,Math.PI*2)
      ctx.fillStyle='rgba(130,214,158,0.12)'
      ctx.fill()
      ctx.strokeStyle='rgba(155,235,176,0.72)'
      ctx.lineWidth=2/this.zoom
      ctx.setLineDash([10/this.zoom,7/this.zoom])
      ctx.stroke()
    }
    ctx.restore()
  }

  canPlaceGun(state,team,pt){
    if(!pt||pt.x<4||pt.z<4||pt.x>SIZE-4||pt.z>SIZE-4)return false
    if(!walkable(pt.x,pt.z))return false
    if(!state.points.some(p=>p.owner===team&&distance(p,pt)<=BUILD_RADIUS))return false
    if(state.units.some(u=>u.team===team&&u.kind==='gun'&&distance(u,pt)<=42))return false
    if(state.queue.some(q=>q.kind==='gun'&&distance(q,pt)<=42))return false
    return true
  }

  drawGunGhost(ctx,state,team,pt){
    const ok=this.canPlaceGun(state,team,pt)
    ctx.save()
    ctx.beginPath()
    ctx.arc(pt.x,pt.z,TYPES.gun.range,0,Math.PI*2)
    ctx.fillStyle=ok?'rgba(130,214,158,0.06)':'rgba(220,76,60,0.08)'
    ctx.fill()
    ctx.strokeStyle=ok?'rgba(155,235,176,0.4)':'rgba(240,100,85,0.45)'
    ctx.lineWidth=1.5/this.zoom
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(pt.x,pt.z,Math.max(24,10/this.zoom),0,Math.PI*2)
    ctx.fillStyle=ok?'rgba(120,230,150,0.55)':'rgba(235,84,72,0.55)'
    ctx.fill()
    ctx.strokeStyle='#fff'
    ctx.lineWidth=2/this.zoom
    ctx.stroke()
    ctx.restore()
  }

  drawBarrageCursor(ctx,pt,now){
    const pulse=0.5+0.5*Math.sin(now*0.008)
    ctx.save()
    ctx.beginPath()
    ctx.arc(pt.x,pt.z,AOE,0,Math.PI*2)
    ctx.fillStyle=`rgba(235,96,52,${0.16+pulse*0.1})`
    ctx.fill()
    ctx.strokeStyle='#ff8c52'
    ctx.lineWidth=2.5/this.zoom
    ctx.setLineDash([12/this.zoom,6/this.zoom])
    ctx.stroke()
    ctx.setLineDash([])
    const r=AOE*0.35
    ctx.beginPath()
    ctx.moveTo(pt.x-r,pt.z);ctx.lineTo(pt.x+r,pt.z)
    ctx.moveTo(pt.x,pt.z-r);ctx.lineTo(pt.x,pt.z+r)
    ctx.stroke()
    ctx.restore()
  }

  drawPointRings(ctx,state,now){
    for(let i=0;i<state.points.length;i++){
      const p=state.points[i]
      const col=p.owner>=0?TEAM_FILL[p.owner]:'#f7f5ed'
      ctx.save()
      ctx.beginPath()
      ctx.arc(p.x,p.z,CAP_RADIUS,0,Math.PI*2)
      ctx.fillStyle=p.owner>=0?col+'24':'rgba(245,236,204,0.14)'
      ctx.fill()
      ctx.strokeStyle=p.owner>=0?col+'aa':'rgba(245,236,204,0.6)'
      ctx.lineWidth=(p.base?2.2:1.5)/this.zoom
      ctx.setLineDash([7/this.zoom,5/this.zoom])
      ctx.stroke()
      ctx.setLineDash([])

      if(p.progress>0&&p.by>=0){
        const byCol=TEAM_FILL[p.by]
        ctx.beginPath()
        ctx.arc(p.x,p.z,CAP_RADIUS+10/this.zoom,-Math.PI/2,-Math.PI/2+Math.PI*2*clamp(p.progress,0,1))
        ctx.strokeStyle=byCol
        ctx.lineWidth=4.5/this.zoom
        ctx.stroke()
        if(p.base){
          const pulse=0.35+0.45*Math.abs(Math.sin(now*0.008))
          ctx.beginPath()
          ctx.arc(p.x,p.z,CAP_RADIUS+24/this.zoom,0,Math.PI*2)
          ctx.strokeStyle=`rgba(255,95,70,${pulse})`
          ctx.lineWidth=3/this.zoom
          ctx.stroke()
        }
      }
      ctx.restore()
    }
  }

  drawRallyLines(ctx,state,team,mode,now){
    const spUnit=state.spawnUnit!=null?state.units.find(u=>u.id===state.spawnUnit&&u.team===team&&u.spy):null
    const sp=state.spawnPoint
    const spPt=!spUnit?state.points[sp]:null
    if(spUnit){
      const pulse=0.5+0.5*Math.sin(now*0.006)
      ctx.save()
      ctx.beginPath()
      ctx.arc(spUnit.x,spUnit.z,(30+pulse*10)/this.zoom,0,Math.PI*2)
      ctx.strokeStyle='rgba(122,232,208,0.95)'
      ctx.lineWidth=2.6/this.zoom
      ctx.stroke()
      ctx.restore()
    }else if(spPt&&spPt.owner===team){
      const pulse=0.5+0.5*Math.sin(now*0.006)
      ctx.save()
      ctx.beginPath()
      ctx.arc(spPt.x,spPt.z,CAP_RADIUS+(14+pulse*10)/this.zoom,0,Math.PI*2)
      ctx.strokeStyle='rgba(246,214,126,0.92)'
      ctx.lineWidth=2.6/this.zoom
      ctx.stroke()
      ctx.restore()
    }
    const rallies=state.rallies||[]
    ctx.save()
    for(let i=0;i<rallies.length;i++){
      const r=rallies[i],pt=state.points[i]
      if(!r||!pt||pt.owner!==team)continue
      const active=!spUnit&&i===sp
      ctx.beginPath()
      ctx.moveTo(pt.x,pt.z)
      ctx.lineTo(r.x,r.z)
      ctx.strokeStyle=active?'rgba(122,232,208,0.88)':'rgba(122,232,208,0.42)'
      ctx.lineWidth=(active?2.4:1.5)/this.zoom
      ctx.setLineDash([10/this.zoom,7/this.zoom])
      ctx.stroke()
      ctx.setLineDash([])
    }
    for(const u of state.units){
      if(u.team!==team||!u.spy||!u.rally)continue
      const active=spUnit?.id===u.id
      ctx.beginPath()
      ctx.moveTo(u.x,u.z)
      ctx.lineTo(u.rally.x,u.rally.z)
      ctx.strokeStyle=active?'rgba(122,232,208,0.92)':'rgba(122,232,208,0.45)'
      ctx.lineWidth=(active?2.4:1.5)/this.zoom
      ctx.setLineDash([10/this.zoom,7/this.zoom])
      ctx.stroke()
      ctx.setLineDash([])
    }
    const activeOrigin=spUnit||(spPt&&spPt.owner===team?spPt:null)
    if(mode==='rally'&&activeOrigin&&this.cursorWorld){
      ctx.beginPath()
      ctx.moveTo(activeOrigin.x,activeOrigin.z)
      ctx.lineTo(this.cursorWorld.x,this.cursorWorld.z)
      ctx.strokeStyle='rgba(122,232,208,0.95)'
      ctx.lineWidth=2.4/this.zoom
      ctx.setLineDash([8/this.zoom,6/this.zoom])
      ctx.stroke()
      ctx.setLineDash([])
    }
    ctx.restore()
  }

  drawRallyFlags(ctx,state,team,mode){
    const rallies=state.rallies||[]
    const sp=state.spawnPoint
    const drawFlag=(x,z,label,alpha=1)=>{
      const pos=this.worldToScreen(x,z)
      ctx.save()
      ctx.globalAlpha=alpha
      ctx.beginPath()
      ctx.arc(pos.x,pos.y,6,0,Math.PI*2)
      ctx.fillStyle='rgba(18,32,28,0.9)'
      ctx.fill()
      ctx.strokeStyle='#7ae8d0'
      ctx.lineWidth=2
      ctx.stroke()
      // Pennant pole & flag
      ctx.strokeStyle='#f6efd9'
      ctx.lineWidth=2
      ctx.beginPath()
      ctx.moveTo(pos.x,pos.y);ctx.lineTo(pos.x,pos.y-18)
      ctx.stroke()
      ctx.fillStyle='#7ae8d0'
      ctx.beginPath()
      ctx.moveTo(pos.x,pos.y-18);ctx.lineTo(pos.x+13,pos.y-13);ctx.lineTo(pos.x,pos.y-8)
      ctx.closePath()
      ctx.fill()
      ctx.font='700 10px Barlow, sans-serif'
      const tw=ctx.measureText(label).width
      ctx.fillStyle='rgba(14,24,22,0.86)'
      this.roundRect(ctx,pos.x-tw/2-5,pos.y+9,tw+10,16,3)
      ctx.fill()
      ctx.fillStyle='#aef4e5'
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      ctx.fillText(label,pos.x,pos.y+17.5)
      ctx.restore()
    }
    for(let i=0;i<rallies.length;i++){
      const r=rallies[i],pt=state.points[i]
      if(!r||!pt||pt.owner!==team)continue
      drawFlag(r.x,r.z,state.spawnUnit==null&&i===sp?'RALLY':pt.name.slice(0,5).toUpperCase(),state.spawnUnit==null&&i===sp?1:0.75)
    }
    for(const u of state.units){
      if(u.team!==team||!u.spy||!u.rally)continue
      const active=state.spawnUnit===u.id
      drawFlag(u.rally.x,u.rally.z,active?'SPY RALLY':'SPY',active?1:0.78)
    }
    if(mode==='rally'&&this.cursorWorld){
      drawFlag(this.cursorWorld.x,this.cursorWorld.z,'SET RALLY',0.85)
    }
  }

  drawTacticalMarkers(ctx,state,mode){
    const drawMark=(x,z,kind,alpha=1)=>{
      const look=MARK_LOOK[kind]||MARK_LOOK.meet
      const pos=this.worldToScreen(x,z)
      ctx.save()
      ctx.globalAlpha=alpha
      ctx.beginPath()
      ctx.arc(pos.x,pos.y,7,0,Math.PI*2)
      ctx.fillStyle='rgba(16,24,20,0.92)'
      ctx.fill()
      ctx.strokeStyle=look.color
      ctx.lineWidth=2.2
      ctx.stroke()
      ctx.strokeStyle=look.color
      ctx.lineWidth=2
      ctx.beginPath()
      ctx.moveTo(pos.x,pos.y);ctx.lineTo(pos.x,pos.y-22)
      ctx.stroke()
      ctx.fillStyle=look.color
      ctx.beginPath()
      if(kind==='danger'){
        ctx.moveTo(pos.x,pos.y-24);ctx.lineTo(pos.x+8,pos.y-16);ctx.lineTo(pos.x,pos.y-8);ctx.lineTo(pos.x-8,pos.y-16)
      }else if(kind==='meet'){
        ctx.arc(pos.x,pos.y-18,6,0,Math.PI*2)
      }else{
        ctx.moveTo(pos.x,pos.y-22);ctx.lineTo(pos.x+14,pos.y-16);ctx.lineTo(pos.x,pos.y-10)
      }
      ctx.closePath()
      ctx.fill()
      ctx.font='700 10px Barlow, sans-serif'
      const tw=ctx.measureText(look.label).width
      ctx.fillStyle='rgba(14,24,22,0.86)'
      this.roundRect(ctx,pos.x-tw/2-5,pos.y+10,tw+10,16,3)
      ctx.fill()
      ctx.fillStyle=look.color
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      ctx.fillText(look.label,pos.x,pos.y+18.5)
      ctx.restore()
    }
    for(const m of state.markers||[])drawMark(m.x,m.z,m.kind)
    const preview=typeof mode==='string'&&mode.startsWith('mark-')?mode.slice(5):null
    if(preview&&this.cursorWorld)drawMark(this.cursorWorld.x,this.cursorWorld.z,preview,0.8)
  }

  drawQueuedGuns(ctx,state,team){
    for(const q of state.queue){
      if(q.kind!=='gun'||q.x==null)continue
      ctx.save()
      ctx.strokeStyle=TEAM_LIGHT[team]
      ctx.lineWidth=2/this.zoom
      ctx.setLineDash([5/this.zoom,4/this.zoom])
      ctx.beginPath()
      ctx.arc(q.x,q.z,Math.max(18,8/this.zoom),0,Math.PI*2)
      ctx.stroke()
      ctx.restore()
    }
  }

  drawStreetLabels(ctx){
    const labels=terrain.labels
    if(!labels?.length)return
    ctx.save()
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    for(const [name,x,z,ang,tier] of labels){
      if(tier<3&&this.zoom<0.24)continue
      if(tier===3&&this.zoom<0.12)continue
      const pos=this.worldToScreen(x,z)
      if(pos.x<-100||pos.y<-40||pos.x>this.width+100||pos.y>this.height+40)continue
      ctx.save()
      ctx.translate(pos.x,pos.y)
      ctx.rotate(ang)
      ctx.font=tier>=3?'700 11px Barlow, sans-serif':'600 10px Barlow, sans-serif'
      ctx.lineWidth=3.2
      ctx.strokeStyle='rgba(24,30,24,0.78)'
      ctx.strokeText(name,0,-10)
      ctx.fillStyle=tier>=3?'#fff0c2':'#eae2c5'
      ctx.fillText(name,0,-10)
      ctx.restore()
    }
    ctx.restore()
  }

  drawOrders(ctx,state,myTeam,selected){
    const byId=new Map(state.units.map(u=>[u.id,u]))
    ctx.save()
    for(const u of state.units){
      if(u.team!==myTeam||!u.goal)continue
      const isSel=selected.has(u.id)
      const tgt=u.target?byId.get(u.target):null
      ctx.beginPath()
      ctx.moveTo(u.x,u.z)
      if(u.path?.length){
        for(const [px,pz] of u.path)ctx.lineTo(px,pz)
      }else{
        ctx.lineTo(u.goal.x,u.goal.z)
      }
      ctx.strokeStyle=isSel?'rgba(245,214,132,0.85)':'rgba(245,214,132,0.32)'
      ctx.lineWidth=(isSel?2.2:1.2)/this.zoom
      ctx.setLineDash([8/this.zoom,6/this.zoom])
      ctx.stroke()
      ctx.setLineDash([])
      if(isSel){
        ctx.fillStyle='#f3d485'
        ctx.beginPath()
        ctx.arc(u.goal.x,u.goal.z,4/this.zoom,0,Math.PI*2)
        ctx.fill()
      }
      if(isSel&&tgt){
        ctx.beginPath()
        ctx.moveTo(u.x,u.z)
        ctx.lineTo(tgt.x,tgt.z)
        ctx.strokeStyle='rgba(255,105,82,0.75)'
        ctx.lineWidth=1.8/this.zoom
        ctx.stroke()
      }
    }
    ctx.restore()
  }

  drawDestruction(ctx,state){
    // Scorched terrain craters
    if(state.craters?.length){
      ctx.save()
      for(const c of state.craters){
        ctx.beginPath()
        ctx.arc(c.x,c.z,c.r*1.25,0,Math.PI*2)
        ctx.fillStyle='rgba(92,76,54,0.48)'
        ctx.fill()
        ctx.beginPath()
        ctx.arc(c.x,c.z,c.r*0.75,0,Math.PI*2)
        ctx.fillStyle='rgba(30,26,21,0.72)'
        ctx.fill()
      }
      ctx.restore()
    }
    // Demolished building rubble footprints
    if(state.ruined?.length){
      ctx.save()
      for(const idx of state.ruined){
        const h=terrain.houses[idx]
        if(!h)continue
        const [x,z,angle=0,kind=0]=h
        const [bw,bd]=kind===8?[11,17]:kind===7?[19,13]:kind===6?[15.5,11.5]:[10,10.5]
        ctx.save()
        ctx.translate(x,z)
        ctx.rotate(-angle)
        ctx.fillStyle='#3b352e'
        ctx.fillRect(-bw/2,-bd/2,bw,bd)
        ctx.strokeStyle='#7a6a58'
        ctx.lineWidth=1.5
        ctx.strokeRect(-bw/2,-bd/2,bw,bd)
        ctx.restore()
      }
      ctx.restore()
    }
  }

  drawEffects(ctx,state){
    for(const e of state.effects){
      const age=Math.max(0,state.time-e.at)
      if(e.type==='shot'||e.type==='mg'||e.type==='rocket'){
        const life=e.type==='mg'?0.26:e.type==='rocket'?0.6:0.45
        const k=clamp(1-age/life,0,1)
        if(k<=0)continue
        ctx.save()
        ctx.strokeStyle=e.type==='rocket'?`rgba(255,152,64,${k})`:e.type==='mg'?`rgba(255,244,160,${k*0.85})`:`rgba(255,232,148,${k})`
        ctx.lineWidth=(e.type==='rocket'?3.4:e.type==='mg'?1.5:2.3)/this.zoom
        ctx.beginPath()
        ctx.moveTo(e.x,e.z)
        ctx.lineTo(e.tx,e.tz)
        ctx.stroke()
        ctx.fillStyle=e.type==='rocket'?`rgba(255,190,90,${k})`:`rgba(255,245,190,${k})`
        ctx.beginPath()
        ctx.arc(e.x,e.z,(e.type==='mg'?3.2:5)/this.zoom,0,Math.PI*2)
        ctx.fill()
        ctx.restore()
      }else if(e.type==='flame'){
        const k=clamp(1-age/0.4,0,1)
        if(k<=0)continue
        ctx.save()
        const ang=Math.atan2(e.tz-e.z,e.tx-e.x)
        const len=Math.hypot(e.tx-e.x,e.tz-e.z)
        ctx.translate(e.x,e.z)
        ctx.rotate(ang)
        const grad=ctx.createLinearGradient(0,0,len,0)
        grad.addColorStop(0,`rgba(255,244,160,${k*0.9})`)
        grad.addColorStop(0.5,`rgba(255,140,32,${k*0.75})`)
        grad.addColorStop(1,`rgba(220,42,16,0)`)
        ctx.fillStyle=grad
        ctx.beginPath()
        ctx.moveTo(0,0)
        ctx.lineTo(len,-len*0.32)
        ctx.lineTo(len,len*0.32)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }else if(e.type==='hit'){
        const k=clamp(1-age/0.7,0,1)
        if(k<=0)continue
        ctx.save()
        ctx.strokeStyle=`rgba(255,178,76,${k})`
        ctx.lineWidth=2.2/this.zoom
        ctx.beginPath()
        ctx.arc(e.x,e.z,(8+age*45)/this.zoom,0,Math.PI*2)
        ctx.stroke()
        ctx.restore()
      }else if(e.type==='boom'||e.type==='collapse'){
        const life=e.type==='collapse'?2.4:1.6
        const k=clamp(1-age/life,0,1)
        if(k<=0)continue
        ctx.save()
        const rad=Math.max(24,(12+age*(e.type==='collapse'?52:42))/this.zoom)
        ctx.fillStyle=e.type==='collapse'?`rgba(165,112,82,${k*0.62})`:`rgba(255,122,42,${k*0.58})`
        ctx.beginPath()
        ctx.arc(e.x,e.z,rad,0,Math.PI*2)
        ctx.fill()
        ctx.strokeStyle=e.type==='collapse'?`rgba(245,216,170,${k})`:`rgba(255,220,120,${k})`
        ctx.lineWidth=2.5/this.zoom
        ctx.stroke()
        ctx.restore()
      }else if(e.type==='warning'){
        const frac=clamp(age/3,0,1)
        const pulse=0.5+0.5*Math.sin(age*14)
        ctx.save()
        ctx.beginPath()
        ctx.arc(e.x,e.z,AOE,0,Math.PI*2)
        ctx.fillStyle=`rgba(235,76,42,${0.18+pulse*0.14})`
        ctx.fill()
        ctx.strokeStyle='#ff6b3d'
        ctx.lineWidth=3/this.zoom
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(e.x,e.z,AOE*(1-frac),0,Math.PI*2)
        ctx.strokeStyle='rgba(255,235,175,0.85)'
        ctx.lineWidth=2/this.zoom
        ctx.stroke()
        ctx.restore()
      }
    }
  }

  drawPreviewRings(ctx,selectedTeam,now){
    const pulse=0.5+0.5*Math.sin(now*0.004)
    for(let i=0;i<BASES.length;i++){
      const b=BASES[i]
      const sel=i===selectedTeam
      ctx.save()
      ctx.beginPath()
      ctx.arc(b.x,b.z,sel?240+pulse*55:170,0,Math.PI*2)
      ctx.fillStyle=TEAM_FILL[i]+(sel?'2e':'18')
      ctx.fill()
      ctx.strokeStyle=sel?'#f4d58a':TEAM_FILL[i]+'cc'
      ctx.lineWidth=(sel?3.5:2)/this.zoom
      ctx.stroke()
      ctx.restore()
    }
  }

  drawPreviewMarkers(ctx,selectedTeam){
    for(let i=0;i<POINTS.length;i++){
      const p=POINTS[i]
      const pos=this.worldToScreen(p.x,p.z)
      if(p.base){
        const sel=i===selectedTeam
        this.drawBaseBadge(ctx,pos.x,pos.y,p.name,TEAM_FILL[i],sel,false)
      }else{
        this.drawSectorBadge(ctx,pos.x,pos.y,p.name,-1,0)
      }
    }
  }

  drawPointMarkers(ctx,state,myTeam,now){
    for(let i=0;i<state.points.length;i++){
      const p=state.points[i]
      const pos=this.worldToScreen(p.x,p.z)
      if(p.base){
        const out=state.sides[i]?.out
        const col=p.owner>=0?TEAM_FILL[p.owner]:'#6e746a'
        const warn=i===myTeam&&p.progress>0
        this.drawBaseBadge(ctx,pos.x,pos.y,p.name,col,i===myTeam,out,warn,p.progress,now)
      }else{
        this.drawSectorBadge(ctx,pos.x,pos.y,p.name,p.owner,p.progress)
      }
    }
  }

  drawBaseBadge(ctx,x,y,name,color,highlight,out=false,warn=false,progress=0,now=0){
    ctx.save()
    const r=highlight?11:9
    ctx.beginPath()
    ctx.arc(x,y,r+3,0,Math.PI*2)
    ctx.fillStyle=warn&&Math.sin(now*0.012)>0?'#d93b2b':'rgba(18,28,24,0.88)'
    ctx.fill()

    ctx.beginPath()
    ctx.arc(x,y,r,0,Math.PI*2)
    ctx.fillStyle=out?'#555c55':color
    ctx.fill()
    ctx.strokeStyle=highlight?'#f6d98c':'#f4eed8'
    ctx.lineWidth=highlight?2.4:1.6
    ctx.stroke()

    // Factory emblem inside circle
    ctx.fillStyle='#fff6dc'
    if(out){
      ctx.strokeStyle='#fff6dc'
      ctx.lineWidth=2
      ctx.beginPath()
      ctx.moveTo(x-4,y-4);ctx.lineTo(x+4,y+4)
      ctx.moveTo(x+4,y-4);ctx.lineTo(x-4,y+4)
      ctx.stroke()
    }else{
      ctx.fillRect(x-4.5,y-1,9,5)
      ctx.fillRect(x-3.5,y-5,2.5,4)
      ctx.fillRect(x+1,y-4,2.5,3)
    }

    const label=progress>0?`${name} (${Math.round(progress*100)}%)`:name
    ctx.font='700 13px Barlow, sans-serif'
    const tw=ctx.measureText(label).width
    const px=x-tw/2-8,py=y+r+7
    ctx.fillStyle=warn?'rgba(148,38,28,0.92)':'rgba(18,28,24,0.88)'
    ctx.strokeStyle=highlight?'#e5c27b':'rgba(232,220,180,0.45)'
    ctx.lineWidth=1
    this.roundRect(ctx,px,py,tw+16,22,4)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle='#f8f1dc'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.fillText(label,x,py+11.5)
    ctx.restore()
  }

  drawSectorBadge(ctx,x,y,name,owner,progress){
    ctx.save()
    const col=owner>=0?TEAM_FILL[owner]:'#f8f6ee'
    ctx.translate(x,y)
    ctx.rotate(Math.PI/4)
    ctx.fillStyle='rgba(18,28,24,0.85)'
    ctx.fillRect(-7,-7,14,14)
    ctx.fillStyle=col
    ctx.fillRect(-5,-5,10,10)
    ctx.strokeStyle='#f8f1dc'
    ctx.lineWidth=1.3
    ctx.strokeRect(-5,-5,10,10)
    ctx.restore()

    ctx.save()
    const label=progress>0?`${name} ${Math.round(progress*100)}%`:name
    ctx.font='600 11.5px Barlow, sans-serif'
    const tw=ctx.measureText(label).width
    ctx.fillStyle='rgba(18,28,24,0.78)'
    this.roundRect(ctx,x-tw/2-6,y+11,tw+12,18,3)
    ctx.fill()
    ctx.fillStyle='#ebe4ce'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.fillText(label,x,y+20.5)
    ctx.restore()
  }

  drawUnits(ctx,state,myTeam,selected){
    const driven=state.driving
    const groups=state.groups||[0,1,2]
    for(const u of state.units){
      const pos=this.worldToScreen(u.x,u.z)
      if(pos.x<-40||pos.y<-40||pos.x>this.width+40||pos.y>this.height+40)continue
      // Enemy undetected Spy Turtle disguised as an innocent Hungarian village house!
      if(u.disguised||u.kind==='house'){
        const rw=Math.max(5.5,10*this.zoom),rd=Math.max(6,10.8*this.zoom)
        ctx.save()
        ctx.translate(pos.x,pos.y)
        ctx.rotate(-u.yaw)
        ctx.fillStyle=['#b65837','#9b4835','#695a52','#8e4e3a','#c16842','#855047'][u.houseKind||0]
        ctx.fillRect(-rw/2,-rd/2,rw,rd)
        ctx.strokeStyle='rgba(36,24,18,0.65)'
        ctx.lineWidth=1
        ctx.strokeRect(-rw/2,-rd/2,rw,rd)
        ctx.strokeStyle='rgba(255,232,200,0.32)'
        ctx.beginPath();ctx.moveTo(0,-rd/2+1);ctx.lineTo(0,rd/2-1);ctx.stroke()
        ctx.restore()
        continue
      }
      const isSel=selected.has(u.id)
      const isHover=this.hoverUnit===u.id
      const isDriven=driven===u.id
      const isCoopAlly=u.team!==myTeam&&groups[u.team]===groups[myTeam]
      const baseScale=clamp(this.zoom*3.6,0.85,1.65)
      const sz=(u.kind==='heavy'?10.5:u.kind==='scout'?7.5:u.kind==='gun'?9:9)*baseScale
      const fill=TEAM_FILL[u.team]
      const light=TEAM_LIGHT[u.team]

      ctx.save()
      ctx.translate(pos.x,pos.y)

      // Selection / driven / co-op ally halo
      if(isSel||isDriven){
        ctx.beginPath()
        ctx.arc(0,0,sz+6,0,Math.PI*2)
        ctx.strokeStyle=isDriven?'#fff4c2':'#e5c27b'
        ctx.lineWidth=isDriven?2.6:2
        ctx.stroke()
        if(isDriven){
          ctx.beginPath()
          ctx.arc(0,0,sz+10,0,Math.PI*2)
          ctx.strokeStyle='rgba(255,240,170,0.55)'
          ctx.lineWidth=1.3
          ctx.stroke()
        }
      }else if(isCoopAlly){
        ctx.save()
        ctx.beginPath()
        ctx.arc(0,0,sz+5,0,Math.PI*2)
        ctx.strokeStyle='rgba(126,226,154,0.85)'
        ctx.lineWidth=1.7
        ctx.setLineDash([4,3])
        ctx.stroke()
        ctx.restore()
      }else if(isHover){
        ctx.beginPath()
        ctx.arc(0,0,sz+4,0,Math.PI*2)
        ctx.strokeStyle='rgba(255,255,255,0.65)'
        ctx.lineWidth=1.4
        ctx.stroke()
      }

      // Drop shadow
      ctx.fillStyle='rgba(10,16,12,0.42)'
      ctx.beginPath()
      ctx.arc(1.5,2.5,sz+1,0,Math.PI*2)
      ctx.fill()

      // Hull
      if(u.kind==='spyturtle'){
        if(u.spy){
          // Massive spy vision ring when selected or hovered (for owner/allies)
          if((isSel||isHover)&&(u.team===myTeam||isCoopAlly)){
            ctx.save()
            ctx.beginPath()
            ctx.arc(0,0,(u.sight||1800)*this.zoom,0,Math.PI*2)
            ctx.strokeStyle='rgba(124,234,248,0.45)'
            ctx.lineWidth=1.8
            ctx.setLineDash([8,6])
            ctx.stroke()
            ctx.restore()
          }
          // Disguised Hungarian village house roof with sneaky spy emblem for allies!
          ctx.save()
          ctx.rotate(-u.yaw)
          const hw=sz*1.35,hd=sz*1.5
          ctx.fillStyle='#b65837'
          ctx.strokeStyle=u.detected?'#ff5a45':fill
          ctx.lineWidth=2.3
          ctx.fillRect(-hw/2,-hd/2,hw,hd)
          ctx.strokeRect(-hw/2,-hd/2,hw,hd)
          // Terracotta roof ridge
          ctx.strokeStyle='#f6d99a'
          ctx.lineWidth=1.4
          ctx.beginPath();ctx.moveTo(0,-hd/2+1.5);ctx.lineTo(0,hd/2-1.5);ctx.stroke()
          // Tiny spy-glasses badge on roof
          ctx.fillStyle='#162024'
          ctx.beginPath()
          ctx.arc(-sz*0.24,0,sz*0.22,0,Math.PI*2)
          ctx.arc(sz*0.24,0,sz*0.22,0,Math.PI*2)
          ctx.fill()
          ctx.fillStyle='#8eeeff'
          ctx.beginPath()
          ctx.arc(-sz*0.24,0,sz*0.12,0,Math.PI*2)
          ctx.arc(sz*0.24,0,sz*0.12,0,Math.PI*2)
          ctx.fill()
          ctx.restore()
          // Status pill under disguised Spy House
          const badge=u.detected?'SPOTTED!':(state.spawnUnit===u.id&&u.team===myTeam?'SPY SPAWN':'SPY HOUSE')
          ctx.save()
          ctx.font='700 9.5px Barlow, sans-serif'
          const tw=ctx.measureText(badge).width
          ctx.fillStyle=u.detected?'rgba(168,38,28,0.92)':'rgba(14,24,22,0.88)'
          this.roundRect(ctx,-tw/2-4,sz+5,tw+8,14,3)
          ctx.fill()
          ctx.fillStyle=u.detected?'#fff2e8':(state.spawnUnit===u.id&&u.team===myTeam?'#7ae8d0':'#e5c27b')
          ctx.textAlign='center';ctx.textBaseline='middle'
          ctx.fillText(badge,0,sz+12.5)
          ctx.restore()
        }else{
          ctx.save()
          ctx.rotate(-u.yaw)
          // Four cute turtle legs poking out
          ctx.fillStyle='#7ea458'
          ctx.strokeStyle='#131c18'
          ctx.lineWidth=1.3
          for(const [lx,ly] of [[-sz*0.72,sz*0.48],[sz*0.72,sz*0.48],[-sz*0.72,-sz*0.48],[sz*0.72,-sz*0.48]]){
            ctx.beginPath();ctx.ellipse(lx,ly,sz*0.26,sz*0.22,0,0,Math.PI*2);ctx.fill();ctx.stroke()
          }
          // Domed green turtle shell with geometric panel + team accent
          ctx.fillStyle='#557840'
          ctx.strokeStyle='#131c18'
          ctx.lineWidth=1.6
          ctx.beginPath();ctx.ellipse(0,-sz*0.05,sz*0.72,sz*0.92,0,0,Math.PI*2);ctx.fill();ctx.stroke()
          ctx.strokeStyle=light
          ctx.lineWidth=1.2
          ctx.beginPath();ctx.ellipse(0,-sz*0.05,sz*0.38,sz*0.5,0,0,Math.PI*2);ctx.stroke()
          // Friendly head with spy hat & glinting glasses out front (+Y)
          ctx.fillStyle='#7ea458'
          ctx.strokeStyle='#131c18'
          ctx.lineWidth=1.4
          ctx.beginPath();ctx.arc(0,sz*0.92,sz*0.38,0,Math.PI*2);ctx.fill();ctx.stroke()
          // Dark spy fedora top & team hatband
          ctx.fillStyle='#242c34'
          ctx.beginPath();ctx.arc(0,sz*0.86,sz*0.28,0,Math.PI*2);ctx.fill()
          ctx.strokeStyle=fill
          ctx.lineWidth=1.3
          ctx.stroke()
          ctx.restore()
        }
      }else if(u.kind==='dragonbunny'){
        // Airborne shadow when fluttering/gliding
        if((u.alt||0)>1){
          ctx.save()
          ctx.translate(5,6)
          ctx.fillStyle='rgba(12,18,15,0.3)'
          ctx.beginPath()
          ctx.arc(0,0,sz*0.85,0,Math.PI*2)
          ctx.fill()
          ctx.restore()
        }
        ctx.save()
        ctx.rotate(-u.yaw)
        // Dragon wings
        ctx.fillStyle=fill
        ctx.strokeStyle='#131c18'
        ctx.lineWidth=1.5
        ctx.beginPath()
        ctx.moveTo(0,-sz*0.1);ctx.lineTo(-sz*1.35,-sz*0.55);ctx.lineTo(-sz*0.85,-sz*1.05);ctx.closePath()
        ctx.moveTo(0,-sz*0.1);ctx.lineTo(sz*1.35,-sz*0.55);ctx.lineTo(sz*0.85,-sz*1.05);ctx.closePath()
        ctx.fill();ctx.stroke()
        // Curled dragon tail
        ctx.strokeStyle='#f0923c'
        ctx.lineWidth=3.2
        ctx.lineCap='round'
        ctx.beginPath()
        ctx.moveTo(0,-sz*0.5);ctx.quadraticCurveTo(sz*0.5,-sz*1.1,-sz*0.2,-sz*1.55)
        ctx.stroke()
        // Fluffy cream bunny body & head
        ctx.fillStyle='#f6efd9'
        ctx.strokeStyle='#131c18'
        ctx.lineWidth=1.6
        ctx.beginPath()
        ctx.arc(0,sz*0.1,sz*0.72,0,Math.PI*2)
        ctx.fill();ctx.stroke()
        // Two long bunny ears pointing forward/out
        ctx.beginPath()
        ctx.ellipse(-sz*0.42,sz*0.95,sz*0.22,sz*0.52,-0.25,0,Math.PI*2)
        ctx.ellipse(sz*0.46,sz*0.9,sz*0.22,sz*0.52,0.38,0,Math.PI*2)
        ctx.fill();ctx.stroke()
        // Team collar accent
        ctx.beginPath()
        ctx.arc(0,sz*0.2,sz*0.3,0,Math.PI*2)
        ctx.fillStyle=fill
        ctx.fill()
        ctx.restore()
      }else if(u.kind==='heli'){
        // Airborne shadow offset below the gunship
        ctx.save()
        ctx.translate(6,8)
        ctx.rotate(-u.yaw)
        ctx.fillStyle='rgba(12,18,15,0.34)'
        ctx.beginPath()
        ctx.ellipse(0,0,sz*0.65,sz*1.35,0,0,Math.PI*2)
        ctx.fill()
        ctx.restore()

        // Fuselage + stub missile wings + tail boom
        ctx.save()
        ctx.rotate(-u.yaw)
        ctx.fillStyle=fill
        ctx.strokeStyle='#131c18'
        ctx.lineWidth=1.6
        // Stub missile wings
        ctx.fillRect(-sz*1.25,-sz*0.1,sz*2.5,sz*0.42)
        ctx.strokeRect(-sz*1.25,-sz*0.1,sz*2.5,sz*0.42)
        // Tail boom & stabilizer
        ctx.fillRect(-sz*0.18,-sz*1.55,sz*0.36,sz*1.3)
        ctx.fillRect(-sz*0.6,-sz*1.48,sz*1.2,sz*0.22)
        // Rounded Huey fuselage
        ctx.beginPath()
        ctx.ellipse(0,sz*0.28,sz*0.58,sz*0.95,0,0,Math.PI*2)
        ctx.fill()
        ctx.stroke()
        // Cockpit canopy
        ctx.fillStyle='#213b44'
        ctx.beginPath()
        ctx.ellipse(0,sz*0.72,sz*0.36,sz*0.34,0,0,Math.PI*2)
        ctx.fill()
        // Spinning overhead main rotor blades
        const rot=(performance.now()*0.018+u.id)%(Math.PI*2)
        ctx.rotate(rot)
        ctx.strokeStyle='rgba(246,239,217,0.82)'
        ctx.lineWidth=2.1
        ctx.beginPath()
        ctx.moveTo(-sz*1.55,0);ctx.lineTo(sz*1.55,0)
        ctx.stroke()
        ctx.strokeStyle='rgba(246,239,217,0.22)'
        ctx.lineWidth=1.2
        ctx.beginPath()
        ctx.arc(0,0,sz*1.5,0,Math.PI*2)
        ctx.stroke()
        ctx.restore()
      }else if(u.kind==='gun'){
        ctx.beginPath()
        for(let k=0;k<6;k++){
          const a=k*Math.PI/3
          const gx=Math.cos(a)*sz,gy=Math.sin(a)*sz
          if(k===0)ctx.moveTo(gx,gy);else ctx.lineTo(gx,gy)
        }
        ctx.closePath()
        ctx.fillStyle='#5f6257'
        ctx.fill()
        ctx.strokeStyle='#151d1a'
        ctx.lineWidth=1.8
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(0,0,sz*0.64,0,Math.PI*2)
        ctx.fillStyle=fill
        ctx.fill()
        ctx.strokeStyle='#f5edd3'
        ctx.lineWidth=1.2
        ctx.stroke()
      }else{
        ctx.save()
        // Heading uses (sin yaw, cos yaw) in (x,z)
        ctx.rotate(-u.yaw)
        const w=sz*(u.kind==='heavy'?1.28:u.kind==='scout'?0.98:1.12)
        const l=sz*(u.kind==='heavy'?1.56:u.kind==='scout'?1.34:1.44)
        // Tracks
        ctx.fillStyle='#1d2420'
        ctx.fillRect(-w*0.62,-l*0.52,w*0.24,l*1.04)
        ctx.fillRect(w*0.38,-l*0.52,w*0.24,l*1.04)
        // Hull body
        ctx.fillStyle=fill
        ctx.strokeStyle='#131c18'
        ctx.lineWidth=1.6
        if(u.kind==='scout'){
          ctx.beginPath()
          ctx.moveTo(0,l*0.56)
          ctx.lineTo(w*0.48,0)
          ctx.lineTo(w*0.36,-l*0.5)
          ctx.lineTo(-w*0.36,-l*0.5)
          ctx.lineTo(-w*0.48,0)
          ctx.closePath()
          ctx.fill()
          ctx.stroke()
        }else{
          this.roundRect(ctx,-w*0.48,-l*0.48,w*0.96,l*0.96,2.2)
          ctx.fill()
          ctx.stroke()
        }
        ctx.restore()
      }

      // Turret & barrel (skip tank turret draw for helicopter, dragon bunny & spy turtle)
      if(u.kind!=='heli'&&u.kind!=='dragonbunny'&&u.kind!=='spyturtle'){
      ctx.save()
      ctx.rotate(-u.turret)
      const barrelLen=sz*(u.kind==='heavy'?1.35:u.kind==='scout'?0.95:1.15)
      ctx.strokeStyle='#131c18'
      ctx.lineWidth=u.kind==='heavy'?4.4:3.2
      ctx.lineCap='round'
      ctx.beginPath()
      ctx.moveTo(0,0);ctx.lineTo(0,barrelLen)
      ctx.stroke()
      ctx.strokeStyle='#f3ebd1'
      ctx.lineWidth=u.kind==='heavy'?2.2:1.5
      ctx.beginPath()
      ctx.moveTo(0,0);ctx.lineTo(0,barrelLen)
      ctx.stroke()

      ctx.beginPath()
      ctx.arc(0,0,sz*0.44,0,Math.PI*2)
      ctx.fillStyle=light
      ctx.fill()
      ctx.strokeStyle='#131c18'
      ctx.lineWidth=1.4
      ctx.stroke()
      ctx.restore()
      }

      // Health bar if damaged or selected; shield sits just above it
      const showHp=u.hp<u.maxHp||isSel||isHover
      const showShield=(u.maxShield||0)>0&&((u.shield??u.maxShield)<u.maxShield||isSel||isHover)
      if(showHp||showShield){
        const bw=Math.max(22,sz*2.3),bh=4
        let by=-sz-11
        if(showHp){
          const frac=clamp(u.hp/u.maxHp,0,1)
          ctx.fillStyle='rgba(14,20,17,0.85)'
          ctx.fillRect(-bw/2-1,by-1,bw+2,bh+2)
          ctx.fillStyle=frac>0.5?'#6cd07d':frac>0.25?'#e8b84b':'#e25241'
          ctx.fillRect(-bw/2,by,bw*frac,bh)
          by-=7
        }
        if(showShield){
          const frac=clamp((u.shield||0)/u.maxShield,0,1)
          ctx.fillStyle='rgba(14,20,17,0.85)'
          ctx.fillRect(-bw/2-1,by-1,bw+2,bh+2)
          ctx.fillStyle='#6ec8ff'
          ctx.fillRect(-bw/2,by,bw*frac,bh)
        }
      }

      ctx.restore()
    }
  }

  drawPings(ctx,now){
    this.pings=this.pings.filter(p=>now-p.at<650)
    for(const p of this.pings){
      const t=(now-p.at)/650
      const pos=this.worldToScreen(p.x,p.z)
      ctx.save()
      ctx.strokeStyle=p.color
      ctx.globalAlpha=1-t
      ctx.lineWidth=2.2
      ctx.beginPath()
      ctx.arc(pos.x,pos.y,6+t*26,0,Math.PI*2)
      ctx.stroke()
      ctx.restore()
    }
  }

  drawMarquee(ctx,m){
    const x=Math.min(m.x0,m.x1),y=Math.min(m.y0,m.y1)
    const w=Math.abs(m.x1-m.x0),h=Math.abs(m.y1-m.y0)
    ctx.save()
    ctx.fillStyle='rgba(229,194,123,0.16)'
    ctx.strokeStyle='#e5c27b'
    ctx.lineWidth=1.5
    ctx.fillRect(x,y,w,h)
    ctx.strokeRect(x,y,w,h)
    ctx.restore()
  }

  drawPickupsAndDrones(ctx,state,now){
    const pulse=0.5+0.5*Math.sin(now*0.007)
    for(const tok of state.pickups||[]){
      const pos=this.worldToScreen(tok.x,tok.z)
      if(pos.x<-24||pos.y<-24||pos.x>this.width+24||pos.y>this.height+24)continue
      const isBomb=tok.kind==='bomb'
      ctx.save()
      ctx.translate(pos.x,pos.y)
      ctx.save()
      ctx.rotate(Math.PI/4)
      ctx.fillStyle=isBomb?'#ffae2b':'#47ddff'
      ctx.strokeStyle='#151f1b'
      ctx.lineWidth=2
      const r=7.5+pulse*1.2
      ctx.fillRect(-r,-r,r*2,r*2)
      ctx.strokeRect(-r,-r,r*2,r*2)
      ctx.restore()
      ctx.font='800 10px Barlow, sans-serif'
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      ctx.fillStyle='#131c18'
      ctx.fillText(isBomb?'B':'D',0,0.5)
      ctx.restore()
    }
    for(const d of state.drones||[]){
      const pos=this.worldToScreen(d.x,d.z)
      if(pos.x<-24||pos.y<-24||pos.x>this.width+24||pos.y>this.height+24)continue
      ctx.save()
      ctx.translate(pos.x,pos.y)
      ctx.rotate(-d.yaw)
      ctx.beginPath()
      ctx.moveTo(0,9)
      ctx.lineTo(7,-6)
      ctx.lineTo(0,-3)
      ctx.lineTo(-7,-6)
      ctx.closePath()
      ctx.fillStyle=TEAM_LIGHT[d.team]||'#6be9ff'
      ctx.strokeStyle='#111a16'
      ctx.lineWidth=2
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
  }

  renderRadar(radarCanvas,state,myTeam,drivenId,aimYaw){
    if(!radarCanvas||!state)return
    const ctx=radarCanvas.getContext('2d')
    const w=radarCanvas.width,h=radarCanvas.height
    const driven=state.units.find(u=>u.id===drivenId)||null
    const myDrone=state.flying?(state.drones||[]).find(d=>d.team===myTeam):null
    const center=myDrone||driven
    // Auto-zoom minimap (~2.7x tactical window) around the controlled drone or tank
    const span=center?2200:SIZE
    const x0=center?clamp(center.x-span/2,0,SIZE-span):0
    const z0=center?clamp(center.z-span/2,0,SIZE-span):0
    this.radarView={x0,z0,span}
    const s=w/span
    const rx=x=>(x-x0)*s
    const rz=z=>(z-z0)*s

    ctx.clearRect(0,0,w,h)
    ctx.fillStyle='#969a6f'
    ctx.fillRect(0,0,w,h)
    if(this.atlasReady){
      // Playable 0..6000m maps to (960, 240, 2400, 2400) in atlas.webp (0.4 px/m)
      ctx.drawImage(this.atlas,960+x0*ATLAS_SCALE,240+z0*ATLAS_SCALE,span*ATLAS_SCALE,span*ATLAS_SCALE,0,0,w,h)
    }

    // Fog on radar (updated live while driving, cropped to zoomed view)
    const side=state.sides[myTeam]
    if(state.winner===null&&side&&!side.out){
      this.updateFog(state,myTeam)
      const fs=FOG_SIZE/SIZE
      ctx.drawImage(this.fogCanvas,x0*fs,z0*fs,span*fs,span*fs,0,0,w,h)
    }

    // Effects (warning circles & explosions)
    for(const e of state.effects){
      if(e.type==='warning'){
        ctx.save()
        ctx.beginPath()
        ctx.arc(rx(e.x),rz(e.z),AOE*s,0,Math.PI*2)
        ctx.fillStyle='rgba(240,86,44,0.34)'
        ctx.fill()
        ctx.strokeStyle='#ff7440'
        ctx.lineWidth=3
        ctx.stroke()
        ctx.restore()
      }
    }

    // Points
    ctx.save()
    ctx.font='700 13px Barlow, sans-serif'
    ctx.textAlign='center'
    for(const p of state.points){
      const px=rx(p.x),pz=rz(p.z)
      if(px<-20||pz<-20||px>w+20||pz>h+20)continue
      ctx.beginPath()
      ctx.arc(px,pz,p.base?10:7,0,Math.PI*2)
      ctx.fillStyle=p.owner>=0?TEAM_FILL[p.owner]:'#f8f6ee'
      ctx.fill()
      ctx.strokeStyle='#16201c'
      ctx.lineWidth=2.5
      ctx.stroke()
      if(center){
        ctx.lineWidth=3.5
        ctx.strokeStyle='rgba(14,22,18,0.85)'
        ctx.strokeText(p.name,px,pz+21)
        ctx.fillStyle='#f6efd9'
        ctx.fillText(p.name,px,pz+21)
      }
    }
    ctx.restore()

    for(const m of state.markers||[]){
      const mx=rx(m.x),mz=rz(m.z)
      if(mx<-14||mz<-14||mx>w+14||mz>h+14)continue
      const look=MARK_LOOK[m.kind]||MARK_LOOK.meet
      ctx.save()
      ctx.translate(mx,mz)
      ctx.fillStyle=look.color
      ctx.strokeStyle='#111a16'
      ctx.lineWidth=2
      ctx.beginPath()
      ctx.moveTo(0,-8);ctx.lineTo(7,0);ctx.lineTo(0,8);ctx.lineTo(-7,0)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }

    // Visible pickup tokens on radar
    for(const tok of state.pickups||[]){
      const tx=rx(tok.x),tz=rz(tok.z)
      if(tx<-14||tz<-14||tx>w+14||tz>h+14)continue
      const isBomb=tok.kind==='bomb'
      ctx.save()
      ctx.translate(tx,tz)
      ctx.save()
      ctx.rotate(Math.PI/4)
      ctx.fillStyle=isBomb?'#ffae2b':'#47ddff'
      ctx.strokeStyle='#111a16'
      ctx.lineWidth=2.2
      ctx.fillRect(-7,-7,14,14)
      ctx.strokeRect(-7,-7,14,14)
      ctx.restore()
      ctx.font='800 11px Barlow, sans-serif'
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      ctx.fillStyle='#111a16'
      ctx.fillText(isBomb?'B':'D',0,0.5)
      ctx.restore()
    }

    // Other units first so controlled tank/drone always draws cleanly on top
    for(const u of state.units){
      if(u.disguised)continue
      if(u.id===drivenId&&!myDrone)continue
      const ux=rx(u.x),uz=rz(u.z)
      if(ux<-12||uz<-12||ux>w+12||uz>h+12)continue
      ctx.beginPath()
      ctx.arc(ux,uz,u.id===drivenId?7:5.5,0,Math.PI*2)
      ctx.fillStyle=u.id===drivenId?'#ffe636':(u.spy?'#b65837':TEAM_FILL[u.team])
      ctx.fill()
      ctx.strokeStyle=u.spy?'#7ae8d0':'#111a16'
      ctx.lineWidth=2
      ctx.stroke()
    }

    // Other visible airborne drones
    for(const d of state.drones||[]){
      if(myDrone&&d.team===myTeam)continue
      const dx=rx(d.x),dz=rz(d.z)
      if(dx<-12||dz<-12||dx>w+12||dz>h+12)continue
      ctx.save()
      ctx.translate(dx,dz)
      ctx.rotate(-d.yaw)
      ctx.beginPath()
      ctx.moveTo(0,9);ctx.lineTo(7,-6);ctx.lineTo(0,-3);ctx.lineTo(-7,-6);ctx.closePath()
      ctx.fillStyle=TEAM_LIGHT[d.team]||'#6be9ff'
      ctx.strokeStyle='#111a16'
      ctx.lineWidth=2
      ctx.fill();ctx.stroke()
      ctx.restore()
    }

    // Controlled / observed vehicle or active drone: unmistakable beacon, FOV cone & chevron
    if(center){
      const ux=rx(center.x),uz=rz(center.z)
      const pulse=0.5+0.5*Math.sin(performance.now()*0.008)
      const beaconFill=myDrone?'#52e6ff':'#ffe636'
      const coneFill=myDrone?'rgba(82,230,255,0.26)':'rgba(255,232,64,0.28)'
      const coneStroke=myDrone?'rgba(140,244,255,0.78)':'rgba(255,236,96,0.72)'
      const ringStroke=myDrone?`rgba(82,230,255,${0.88-pulse*0.45})`:`rgba(255,230,56,${0.88-pulse*0.45})`

      ctx.save()
      ctx.translate(ux,uz)
      ctx.rotate(-aimYaw)
      ctx.beginPath()
      ctx.moveTo(0,0)
      ctx.lineTo(-44,110)
      ctx.lineTo(44,110)
      ctx.closePath()
      ctx.fillStyle=coneFill
      ctx.fill()
      ctx.strokeStyle=coneStroke
      ctx.lineWidth=1.8
      ctx.stroke()
      ctx.restore()

      ctx.save()
      ctx.beginPath()
      ctx.arc(ux,uz,15+pulse*7,0,Math.PI*2)
      ctx.strokeStyle=ringStroke
      ctx.lineWidth=3
      ctx.stroke()

      ctx.translate(ux,uz)
      ctx.rotate(-center.yaw)
      ctx.beginPath()
      ctx.moveTo(0,14)
      ctx.lineTo(10,-9)
      ctx.lineTo(0,-5)
      ctx.lineTo(-10,-9)
      ctx.closePath()
      ctx.fillStyle=beaconFill
      ctx.strokeStyle='#121915'
      ctx.lineWidth=3.5
      ctx.stroke()
      ctx.fill()

      ctx.beginPath()
      ctx.arc(0,1,3.2,0,Math.PI*2)
      ctx.fillStyle='#fffef0'
      ctx.fill()
      ctx.restore()
    }
  }

  roundRect(ctx,x,y,w,h,r){
    ctx.beginPath()
    ctx.moveTo(x+r,y)
    ctx.arcTo(x+w,y,x+w,y+h,r)
    ctx.arcTo(x+w,y+h,x,y+h,r)
    ctx.arcTo(x,y+h,x,y,r)
    ctx.arcTo(x,y,x+w,y,r)
    ctx.closePath()
  }
}
