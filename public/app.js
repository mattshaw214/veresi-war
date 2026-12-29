import {BASES,SIZE,clamp,distance,height} from './world.js'
import {TYPES,ECON,LIMIT,GUN_LIMIT,BOMB,DRONE,LOADOUT_SLOTS,DEFAULT_LOADOUT,RECOMMENDED_LOADOUT,VEHICLE_ORDER,validLoadout,MARK} from './rules.js'
import {icon,shield,vehicle} from './art.js'
import {MapView} from './map.js'
import {Drive} from './drive.js'

const $=id=>document.getElementById(id)
const SEAT_KEY='veresi.seat'
const LOADOUT_KEY='veresi.loadout'
const BONUS=[
  '115/s base income · 3 build lines',
  'Warned area artillery barrage',
  'High-ground long-range spotting'
]
const SHORT_NAME=Object.fromEntries(VEHICLE_ORDER.map(k=>[k,TYPES[k].shortName||TYPES[k].name]))
const TEAM_COLOR=['#418fc1','#dc6047','#4da27b']
const MARK_COLOR={rally:'#e5c27b',danger:'#ff5a45',meet:'#6ec8ff'}
const MARK_LABEL={rally:'RALLY',danger:'DANGER',meet:'MEET HERE'}
const markKindOf=mode=>typeof mode==='string'&&mode.startsWith('mark-')?mode.slice(5):null
const vitalBars=u=>{
  const hpFrac=clamp(u.hp/Math.max(1,u.maxHp),0,1)
  const hpClass=hpFrac>0.5?'':hpFrac>0.25?' mid':' low'
  const shield=u.maxShield>0
    ?`<div class="vital shield"><span>Shield</span><i><b style="width:${Math.round(clamp((u.shield||0)/u.maxShield,0,1)*100)}%"></b></i><em>${Math.round(u.shield||0)}/${u.maxShield}</em></div>`
    :''
  return `<div class="vitals"><div class="vital hp${hpClass}"><span>HP</span><i><b style="width:${Math.round(hpFrac*100)}%"></b></i><em>${Math.round(u.hp)}/${u.maxHp}</em></div>${shield}</div>`
}

const delta=a=>Math.atan2(Math.sin(a),Math.cos(a))
const lerpAngle=(a,b,t)=>delta(a+delta(b-a)*t)
const fmtTime=s=>{
  const total=Math.max(0,Math.floor(s||0))
  const h=Math.floor(total/3600)
  const m=Math.floor((total%3600)/60)
  const r=total%60
  return h>0
    ?`${h}:${String(m).padStart(2,'0')}:${String(r).padStart(2,'0')}`
    :`${String(m).padStart(2,'0')}:${String(r).padStart(2,'0')}`
}

// Hydrate declarative icon placeholders from art.js
for(const el of document.querySelectorAll('i[data-i]')){
  el.outerHTML=icon(el.dataset.i)
}

// Powerful stereo Web Audio SFX engine: full-scale noise, psychoacoustic bass, valley reverb & limiter
class Sound{
  constructor(){
    this.enabled=true
    this.ctx=null
    this.master=null
    this.reverb=null
    this.seen=new Set()
  }
  initBus(){
    const ctx=this.ctx
    if(!ctx||this.master)return
    // Master safety limiter (lets blasts hit full loudness without harsh digital clipping)
    const comp=ctx.createDynamicsCompressor()
    comp.threshold.value=-2.5
    comp.knee.value=6
    comp.ratio.value=12
    comp.attack.value=0.002
    comp.release.value=0.14
    const out=ctx.createGain()
    out.gain.value=1.0
    comp.connect(out).connect(ctx.destination)
    this.master=comp

    // Procedural stereo outdoor valley impulse response (~2.0s), peak-normalized
    const sr=ctx.sampleRate,len=Math.floor(sr*2.0)
    const ir=ctx.createBuffer(2,len,sr)
    for(let ch=0;ch<2;ch++){
      const d=ir.getChannelData(ch)
      let lp=0,peak=0
      for(let i=0;i<len;i++){
        const p=i/len
        const env=Math.pow(1-p,2.4)*(i<sr*0.025?i/(sr*0.025):1)
        const w=Math.random()*2-1
        const a=0.35*(1-p*0.65)
        lp+=a*(w-lp)
        d[i]=lp*env
        if(Math.abs(d[i])>peak)peak=Math.abs(d[i])
      }
      for(const [ms,amp] of [[85,0.28],[170,0.2],[290,0.14]]){
        const idx=Math.floor(sr*(ms+(ch?13:0))/1000)
        if(idx<len){
          d[idx]+=amp*peak
          if(Math.abs(d[idx])>peak)peak=Math.abs(d[idx])
        }
      }
      const norm=peak>0?0.75/peak:1
      for(let i=0;i<len;i++)d[i]*=norm
    }
    const conv=ctx.createConvolver()
    conv.buffer=ir
    const revLp=ctx.createBiquadFilter()
    revLp.type='lowpass'
    revLp.frequency.value=1400
    const revGain=ctx.createGain()
    revGain.gain.value=0.52
    conv.connect(revLp).connect(revGain).connect(comp)
    this.reverb=conv

    // Pre-generate full-scale peak-normalized stereo white, pink & brown noise buffers (3s)
    const nLen=Math.floor(sr*3.0)
    this.whiteBuf=ctx.createBuffer(2,nLen,sr)
    this.pinkBuf=ctx.createBuffer(2,nLen,sr)
    this.brownBuf=ctx.createBuffer(2,nLen,sr)
    for(let ch=0;ch<2;ch++){
      const white=this.whiteBuf.getChannelData(ch)
      const pink=this.pinkBuf.getChannelData(ch)
      const brown=this.brownBuf.getChannelData(ch)
      let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0,br=0
      let pPeak=0,bPeak=0
      for(let i=0;i<nLen;i++){
        const w=Math.random()*2-1
        white[i]=w
        b0=0.99886*b0+w*0.0555179
        b1=0.99332*b1+w*0.0750759
        b2=0.96900*b2+w*0.1538520
        b3=0.86650*b3+w*0.3104856
        b4=0.55000*b4+w*0.5329522
        b5=-0.7616*b5-w*0.0168980
        const pv=b0+b1+b2+b3+b4+b5+b6+w*0.5362
        b6=w*0.115926
        pink[i]=pv
        if(Math.abs(pv)>pPeak)pPeak=Math.abs(pv)
        br=(br+0.045*w)/1.045
        brown[i]=br
        if(Math.abs(br)>bPeak)bPeak=Math.abs(br)
      }
      const pn=pPeak>0?0.98/pPeak:1
      const bn=bPeak>0?0.98/bPeak:1
      for(let i=0;i<nLen;i++){pink[i]*=pn;brown[i]*=bn}
    }
    const curve=new Float32Array(256)
    for(let i=0;i<256;i++){const x=i*2/255-1;curve[i]=Math.tanh(x*4.2)}
    this.curve=curve
  }
  unlock(){
    if(!this.enabled)return
    if(!this.ctx){
      const AC=window.AudioContext||window.webkitAudioContext
      if(AC)this.ctx=new AC()
    }
    if(this.ctx){
      this.initBus()
      if(this.ctx.state==='suspended')this.ctx.resume().catch(()=>{})
    }
  }
  toggle(){
    this.enabled=!this.enabled
    $('sound').innerHTML=icon(this.enabled?'vol':'mute')
    if(this.enabled)this.unlock()
  }
  play(kind,gain=0.75,closeup=false,scale=1,distFrac=0){
    if(!this.enabled||!this.ctx)return
    if(this.ctx.state==='suspended'){
      this.ctx.resume().catch(()=>{})
      return
    }
    if(this.ctx.state!=='running')return
    this.initBus()
    const ctx=this.ctx,t=ctx.currentTime,dest=this.master||ctx.destination
    const boost=closeup?1.35:1
    const sc=clamp(scale||1,0.7,2.0)
    const airCut=clamp(1-distFrac*0.55,0.38,1)

    if(kind==='shot'||kind==='boom'||kind==='hit'||kind==='collapse'||kind==='mg'||kind==='rocket'||kind==='flame'){
      const noiseSrc=(buf,dur,at=t)=>{
        const s=ctx.createBufferSource()
        s.buffer=buf
        const maxOff=Math.max(0,buf.duration-dur-0.02)
        s.start(at,Math.random()*maxOff,dur+0.02)
        return s
      }
      const makeShaper=()=>{const sh=ctx.createWaveShaper();sh.curve=this.curve;return sh}
      const panNode=val=>{
        if(!ctx.createStereoPanner)return null
        const p=ctx.createStereoPanner();p.pan.value=val;return p
      }

      if(kind==='mg'){
        // Crisp rapid-fire helicopter chin machine gun bark
        const pop=noiseSrc(this.whiteBuf,0.065)
        const bp=ctx.createBiquadFilter();bp.type='bandpass';bp.frequency.setValueAtTime(1650*airCut,t);bp.Q.value=1.1
        const g=ctx.createGain();g.gain.setValueAtTime(gain*0.52*boost,t);g.gain.exponentialRampToValueAtTime(0.001,t+0.06)
        pop.connect(bp).connect(makeShaper()).connect(g).connect(dest)

        const th=ctx.createOscillator(),tg=ctx.createGain()
        th.type='triangle';th.frequency.setValueAtTime(240,t);th.frequency.exponentialRampToValueAtTime(68,t+0.05)
        tg.gain.setValueAtTime(gain*0.42*boost,t);tg.gain.exponentialRampToValueAtTime(0.001,t+0.055)
        th.connect(tg).connect(dest);th.start(t);th.stop(t+0.06)
      }else if(kind==='flame'){
        // Roaring close-range Dragon Bunny fire breath whoosh + crackle
        const roar=noiseSrc(this.pinkBuf,0.44)
        const bp=ctx.createBiquadFilter();bp.type='bandpass';bp.Q.value=0.95
        bp.frequency.setValueAtTime(1450*airCut,t)
        bp.frequency.exponentialRampToValueAtTime(420*airCut,t+0.42)
        const fg=ctx.createGain()
        fg.gain.setValueAtTime(0.001,t)
        fg.gain.linearRampToValueAtTime(gain*0.92*boost,t+0.03)
        fg.gain.exponentialRampToValueAtTime(0.001,t+0.44)
        roar.connect(bp).connect(makeShaper()).connect(fg).connect(dest)

        const crackle=noiseSrc(this.whiteBuf,0.34)
        const hp=ctx.createBiquadFilter();hp.type='highpass';hp.frequency.value=2200*airCut
        const cg=ctx.createGain();cg.gain.setValueAtTime(gain*0.34*boost,t);cg.gain.exponentialRampToValueAtTime(0.001,t+0.34)
        crackle.connect(hp).connect(cg).connect(dest)
      }else if(kind==='rocket'){
        // Twin missile pod ignition pop + rocket motor whoosh
        const whoosh=noiseSrc(this.pinkBuf,0.52)
        const bp=ctx.createBiquadFilter();bp.type='bandpass';bp.Q.value=1.4
        bp.frequency.setValueAtTime(620*airCut,t)
        bp.frequency.exponentialRampToValueAtTime(2300*airCut,t+0.14)
        bp.frequency.exponentialRampToValueAtTime(520*airCut,t+0.5)
        const wg=ctx.createGain()
        wg.gain.setValueAtTime(0.001,t)
        wg.gain.linearRampToValueAtTime(gain*0.88*boost,t+0.025)
        wg.gain.exponentialRampToValueAtTime(0.001,t+0.52)
        whoosh.connect(bp).connect(makeShaper()).connect(wg).connect(dest)
        if(this.reverb){
          const ws=ctx.createGain();ws.gain.value=0.32
          wg.connect(ws).connect(this.reverb)
        }
      }else if(kind==='shot'){
        // 1. Sharp supersonic cannon crack
        const crack=noiseSrc(this.whiteBuf,0.12)
        const hp=ctx.createBiquadFilter();hp.type='bandpass';hp.frequency.setValueAtTime(2100*airCut,t);hp.Q.value=0.7
        const cg=ctx.createGain();cg.gain.setValueAtTime(gain*0.95*boost,t);cg.gain.exponentialRampToValueAtTime(0.001,t+0.11)
        crack.connect(hp).connect(makeShaper()).connect(cg).connect(dest)

        // 2. Heavy cannon roar + valley echo
        const roar=noiseSrc(this.pinkBuf,0.72)
        const lp=ctx.createBiquadFilter();lp.type='lowpass'
        lp.frequency.setValueAtTime(1900*airCut,t);lp.frequency.exponentialRampToValueAtTime(160,t+0.68)
        const rg=ctx.createGain();rg.gain.setValueAtTime(gain*0.88*boost,t);rg.gain.exponentialRampToValueAtTime(0.001,t+0.72)
        roar.connect(lp).connect(makeShaper()).connect(rg).connect(dest)
        if(this.reverb){
          const ws=ctx.createGain();ws.gain.value=0.25+distFrac*0.35
          rg.connect(ws).connect(this.reverb)
        }

        // 3. Punchy mid-low + sub breach thump (audible on both laptop speakers & woofers)
        const osc=ctx.createOscillator(),og=ctx.createGain()
        osc.type='triangle'
        osc.frequency.setValueAtTime(185,t);osc.frequency.exponentialRampToValueAtTime(38,t+0.32)
        og.gain.setValueAtTime(gain*1.05*boost,t);og.gain.exponentialRampToValueAtTime(0.001,t+0.36)
        osc.connect(makeShaper()).connect(og).connect(dest);osc.start(t);osc.stop(t+0.38)
      }else if(kind==='collapse'){
        // Building demolition: MASSIVE initial blast + heavy structural smash + roaring rubble cascade
        const snap=noiseSrc(this.whiteBuf,0.14)
        const sbp=ctx.createBiquadFilter();sbp.type='bandpass';sbp.frequency.setValueAtTime(1750*airCut,t);sbp.Q.value=0.6
        const sg0=ctx.createGain()
        sg0.gain.setValueAtTime(gain*1.25*boost,t)
        sg0.gain.exponentialRampToValueAtTime(0.001,t+0.13)
        snap.connect(sbp).connect(makeShaper()).connect(sg0).connect(dest)

        const roar=noiseSrc(this.pinkBuf,2.0)
        const lp=ctx.createBiquadFilter();lp.type='lowpass';lp.Q.value=1.5
        lp.frequency.setValueAtTime(2200*airCut,t);lp.frequency.exponentialRampToValueAtTime(130,t+1.85)
        const bg=ctx.createGain()
        bg.gain.setValueAtTime(0.001,t)
        bg.gain.linearRampToValueAtTime(gain*1.2*boost,t+0.015)
        bg.gain.exponentialRampToValueAtTime(0.001,t+2.0)
        roar.connect(lp).connect(makeShaper()).connect(bg).connect(dest)
        if(this.reverb){
          const ws=ctx.createGain();ws.gain.value=0.55+distFrac*0.35
          bg.connect(ws).connect(this.reverb)
        }

        // Dual bass slam (saturated triangle for laptop punch + clean sub-sine for deep rumble)
        const punch=ctx.createOscillator(),pg=ctx.createGain()
        punch.type='triangle';punch.frequency.setValueAtTime(175,t);punch.frequency.exponentialRampToValueAtTime(42,t+0.55)
        pg.gain.setValueAtTime(gain*1.15*boost,t);pg.gain.exponentialRampToValueAtTime(0.001,t+0.62)
        punch.connect(makeShaper()).connect(pg).connect(dest);punch.start(t);punch.stop(t+0.65)

        const sub=ctx.createOscillator(),sg=ctx.createGain()
        sub.type='sine';sub.frequency.setValueAtTime(95,t);sub.frequency.exponentialRampToValueAtTime(26,t+0.95)
        sg.gain.setValueAtTime(gain*1.1*boost,t);sg.gain.exponentialRampToValueAtTime(0.001,t+1.0)
        sub.connect(sg).connect(dest);sub.start(t);sub.stop(t+1.05)

        // Loud cascading masonry & roof collapse impacts
        for(let k=0;k<8;k++){
          const at=t+0.06+k*0.16+Math.random()*0.05
          const dur=0.22+Math.random()*0.22
          const crumb=noiseSrc(this.whiteBuf,dur,at)
          const bp=ctx.createBiquadFilter();bp.type='bandpass'
          bp.frequency.setValueAtTime((480+k*185)*airCut,at);bp.Q.value=0.9
          const cg=ctx.createGain()
          cg.gain.setValueAtTime(gain*(0.72-k*0.06)*boost,at)
          cg.gain.exponentialRampToValueAtTime(0.001,at+dur)
          const p=panNode((Math.random()*2-1)*0.7)
          if(p)crumb.connect(bp).connect(makeShaper()).connect(cg).connect(p).connect(dest)
          else crumb.connect(bp).connect(makeShaper()).connect(cg).connect(dest)
        }
      }else{
        // High-impact cinematic explosion ('boom' or 'hit', scaled for bombs/barrage/drones/tanks)
        const big=kind==='boom'
        const power=(big?1.0:0.62)*(0.78+0.22*sc)
        const roarDur=(big?1.85:0.7)*(0.85+0.15*sc)

        // 1. Sharp loud detonation crack (0–100ms) — immediate visceral slam
        const snapDur=big?0.11:0.065
        const snap=noiseSrc(this.whiteBuf,snapDur)
        const snapBp=ctx.createBiquadFilter();snapBp.type='bandpass'
        snapBp.frequency.setValueAtTime((big?1900:2400)*airCut,t);snapBp.Q.value=0.65
        const snapG=ctx.createGain()
        snapG.gain.setValueAtTime(gain*1.3*power*boost,t)
        snapG.gain.exponentialRampToValueAtTime(0.001,t+snapDur)
        snap.connect(snapBp).connect(makeShaper()).connect(snapG).connect(dest)

        // 2. Psychoacoustic mid-bass chest slam (saturated triangle 190Hz -> 44Hz, hits hard on laptop speakers!)
        const slamDur=(big?0.55:0.26)*(0.85+0.15*sc)
        const slam=ctx.createOscillator(),slamLp=ctx.createBiquadFilter(),slamG=ctx.createGain()
        slam.type='triangle'
        slam.frequency.setValueAtTime(big?190:220,t)
        slam.frequency.exponentialRampToValueAtTime(big?44:58,t+slamDur*0.85)
        slamLp.type='lowpass';slamLp.frequency.value=480
        slamG.gain.setValueAtTime(0.001,t)
        slamG.gain.linearRampToValueAtTime(gain*1.2*power*boost,t+0.006)
        slamG.gain.exponentialRampToValueAtTime(0.001,t+slamDur)
        slam.connect(makeShaper()).connect(slamLp).connect(slamG).connect(dest);slam.start(t);slam.stop(t+slamDur+0.04)

        // 3. Deep clean sub-bass drop (sine 102Hz -> 24Hz for headphones & subwoofers)
        const subDur=(big?0.95:0.38)*(0.85+0.15*sc)
        const sub=ctx.createOscillator(),subG=ctx.createGain()
        sub.type='sine'
        sub.frequency.setValueAtTime(big?102:130,t)
        sub.frequency.exponentialRampToValueAtTime(big?24:34,t+subDur*0.85)
        subG.gain.setValueAtTime(0.001,t)
        subG.gain.linearRampToValueAtTime(gain*1.15*power*boost,t+0.008)
        subG.gain.exponentialRampToValueAtTime(0.001,t+subDur)
        sub.connect(subG).connect(dest);sub.start(t);sub.stop(t+subDur+0.04)

        // 4. Massive expanding fireball roar (full-scale pink noise sweeping 2600Hz -> 120Hz)
        const roar=noiseSrc(this.pinkBuf,roarDur)
        const lp=ctx.createBiquadFilter();lp.type='lowpass';lp.Q.value=1.7
        lp.frequency.setValueAtTime((big?2600:2200)*airCut,t)
        lp.frequency.exponentialRampToValueAtTime(big?110:180,t+roarDur)
        const roarG=ctx.createGain()
        roarG.gain.setValueAtTime(0.001,t)
        roarG.gain.linearRampToValueAtTime(gain*1.22*power*boost,t+0.015)
        roarG.gain.exponentialRampToValueAtTime(0.001,t+roarDur)
        roar.connect(lp).connect(makeShaper()).connect(roarG).connect(dest)

        // 5. Deep rumbling brown-noise aftershock
        const rumDur=big?roarDur*1.15:0.45
        const rum=noiseSrc(this.brownBuf,rumDur)
        const rlp=ctx.createBiquadFilter();rlp.type='lowpass'
        rlp.frequency.setValueAtTime(420*airCut,t);rlp.frequency.exponentialRampToValueAtTime(75,t+rumDur)
        const rumG=ctx.createGain()
        rumG.gain.setValueAtTime(0.001,t)
        rumG.gain.linearRampToValueAtTime(gain*0.95*power*boost,t+0.04)
        rumG.gain.exponentialRampToValueAtTime(0.001,t+rumDur)
        rum.connect(rlp).connect(rumG).connect(dest)

        // 6. Outdoor valley reverb send
        if(this.reverb){
          const wet=ctx.createGain()
          wet.gain.value=(big?0.58:0.26)*(0.8+0.2*sc)+distFrac*0.35
          roarG.connect(wet).connect(this.reverb)
          snapG.connect(wet)
        }

        // 7. Scattered stereo falling dirt & shrapnel crackles
        const chunks=big?(sc>=1.5?7:5):2
        for(let k=0;k<chunks;k++){
          const at=t+0.1+k*(big?0.13:0.08)+Math.random()*0.05
          const dur=0.14+Math.random()*0.18
          const deb=noiseSrc(this.whiteBuf,dur,at)
          const dbp=ctx.createBiquadFilter();dbp.type='bandpass'
          dbp.frequency.setValueAtTime((550+Math.random()*1100)*airCut,at);dbp.Q.value=1.2
          const dg=ctx.createGain()
          dg.gain.setValueAtTime(gain*(big?0.52:0.28)*power*boost*(1-k/(chunks+2)),at)
          dg.gain.exponentialRampToValueAtTime(0.001,at+dur)
          const p=panNode((Math.random()*2-1)*0.75)
          if(p)deb.connect(dbp).connect(dg).connect(p).connect(dest)
          else deb.connect(dbp).connect(dg).connect(dest)
        }
      }
    }else if(kind==='hitmarker'){
      const osc=this.ctx.createOscillator(),g=this.ctx.createGain()
      osc.type='triangle'
      osc.frequency.setValueAtTime(1650,t)
      osc.frequency.exponentialRampToValueAtTime(820,t+0.045)
      g.gain.setValueAtTime(gain*0.42,t)
      g.gain.exponentialRampToValueAtTime(0.001,t+0.05)
      osc.connect(g).connect(dest)
      osc.start(t);osc.stop(t+0.055)
    }else if(kind==='shieldbreak'){
      for(const [i,f] of [1320,1760,940].entries()){
        const osc=this.ctx.createOscillator(),g=this.ctx.createGain()
        osc.type='sawtooth'
        osc.frequency.setValueAtTime(f,t+i*0.025)
        osc.frequency.exponentialRampToValueAtTime(f*0.55,t+i*0.025+0.14)
        g.gain.setValueAtTime(gain*0.24,t+i*0.025)
        g.gain.exponentialRampToValueAtTime(0.001,t+i*0.025+0.15)
        osc.connect(g).connect(dest)
        osc.start(t+i*0.025);osc.stop(t+i*0.025+0.16)
      }
    }else if(kind==='elim'){
      for(const [i,f] of [523.25,783.99,1046.5].entries()){
        const osc=this.ctx.createOscillator(),g=this.ctx.createGain()
        osc.type='triangle'
        osc.frequency.setValueAtTime(f,t+i*0.045)
        g.gain.setValueAtTime(gain*0.42,t+i*0.045)
        g.gain.exponentialRampToValueAtTime(0.001,t+i*0.045+0.2)
        osc.connect(g).connect(dest)
        osc.start(t+i*0.045);osc.stop(t+i*0.045+0.22)
      }
    }else if(kind==='spy'){
      for(const [i,f] of [330,440,587.33].entries()){
        const osc=this.ctx.createOscillator(),g=this.ctx.createGain()
        osc.type='triangle'
        osc.frequency.setValueAtTime(f,t+i*0.04)
        g.gain.setValueAtTime(gain*0.36,t+i*0.04)
        g.gain.exponentialRampToValueAtTime(0.001,t+i*0.04+0.14)
        osc.connect(g).connect(dest)
        osc.start(t+i*0.04);osc.stop(t+i*0.04+0.16)
      }
    }else if(kind==='pickup'){
      for(const [i,f] of [659.25,987.77,1318.51].entries()){
        const osc=this.ctx.createOscillator(),g=this.ctx.createGain()
        osc.type='sine'
        osc.frequency.setValueAtTime(f,t+i*0.045)
        g.gain.setValueAtTime(gain*0.45,t+i*0.045)
        g.gain.exponentialRampToValueAtTime(0.001,t+i*0.045+0.18)
        osc.connect(g).connect(dest)
        osc.start(t+i*0.045);osc.stop(t+i*0.045+0.2)
      }
    }else if(kind==='warning'){
      for(let i=0;i<2;i++){
        const osc=this.ctx.createOscillator(),g=this.ctx.createGain()
        osc.type='sawtooth'
        osc.frequency.setValueAtTime(i?520:660,t+i*0.18)
        g.gain.setValueAtTime(0.14,t+i*0.18)
        g.gain.exponentialRampToValueAtTime(0.001,t+i*0.18+0.15)
        osc.connect(g).connect(dest)
        osc.start(t+i*0.18);osc.stop(t+i*0.18+0.16)
      }
    }else if(kind==='chime'){
      for(const [i,f] of [392,493.88,587.33].entries()){
        const osc=this.ctx.createOscillator(),g=this.ctx.createGain()
        osc.type='triangle'
        osc.frequency.setValueAtTime(f,t+i*0.07)
        g.gain.setValueAtTime(0.16,t+i*0.07)
        g.gain.exponentialRampToValueAtTime(0.001,t+i*0.07+0.35)
        osc.connect(g).connect(dest)
        osc.start(t+i*0.07);osc.stop(t+i*0.07+0.38)
      }
    }
  }
  syncEffects(state,focus){
    if(!state||!this.enabled)return
    if(this.seen.size>400)this.seen.clear()
    if(!this.ctx||this.ctx.state!=='running')return
    for(const e of state.effects){
      if(this.seen.has(e.id))continue
      this.seen.add(e.id)
      if(state.time-e.at>0.6&&e.type!=='warning')continue
      const d=focus?distance(focus,e):0
      const distFrac=focus?clamp(d/2200,0,1):0.35
      const att=focus?clamp(1-d/2600,0.28,1):0.72
      const closeup=driveId!=null&&d<180
      this.play(e.type,0.82*att,closeup,e.scale||1,distFrac)
    }
  }
}

const sfx=new Sound()
// Unlock Web Audio on ANY first click or keypress (including after page refresh/resume)
window.addEventListener('pointerdown',()=>sfx.unlock(),{capture:true,passive:true})
window.addEventListener('keydown',()=>sfx.unlock(),{capture:true,passive:true})
const map=new MapView($('map'))
const radarCanvas=$('radar')
const worldCanvas=$('world')

// App state
let ws=null
let outbox=[]
let reconnectTimer=null
let reconnectDelay=500
let intentionalClose=false
let resuming=false

let screen='home' // 'home' | 'armory' | 'enter' | 'joining' | 'lobby' | 'battle'
let armoryReturn='home' // 'home' | 'solo' | 'lobby'
let armoryCategory='all'
let selectedTeam=0
let homeMode='ffa' // 'ffa' | 'coop'
let homeSoloEnemy=2 // solo opponent index in 2v1 co-op on Home screen
let inspectInfo=null // {code, seats:[bool,bool,bool], groups?:[0,1,2]}
let seat=null // {team, token, host, code, lanUrl, solo}
let lobbySeats=[false,false,false]
let lobbyGroups=[0,1,2]
let lobbyLoadouts=[null,null,null]
let connectedSeats=[false,false,false]

function loadSavedLoadout(){
  try{
    const raw=localStorage.getItem(LOADOUT_KEY)
    const parsed=raw?JSON.parse(raw):null
    if(validLoadout(parsed))return parsed
  }catch{}
  return [...RECOMMENDED_LOADOUT]
}
function saveLoadout(list){
  try{localStorage.setItem(LOADOUT_KEY,JSON.stringify(list))}catch{}
}
let playerLoadout=loadSavedLoadout()

const isCoopGroups=g=>Array.isArray(g)&&new Set(g).size===2
const soloIndexInGroups=g=>[0,1,2].find(i=>g.filter(v=>v===g[i]).length===1)??2
const groupsWithSolo=soloIdx=>[0,1,2].map(i=>i===soloIdx?1:0)
const defaultCoopGroups=(myTeam,seats=[])=>{
  const humans=[0,1,2].filter(i=>seats[i])
  if(humans.length===2){
    const bot=[0,1,2].find(i=>!seats[i])
    return groupsWithSolo(bot??2)
  }
  const solo=(myTeam+2)%3
  return groupsWithSolo(solo)
}
const isAllied=(state,a,b)=>{
  const g=state?.groups||[0,1,2]
  return a>=0&&b>=0&&g[a]===g[b]
}

let prevState=null
let currState=null
let stateAt=0
let interpState=null

let selected=new Set()
let placeMode=null // null | 'gun' | 'barrage' | 'rally' | 'mark-rally' | 'mark-danger' | 'mark-meet'
let resultShownFor=null
let toastTimer=null
let copyTimer=null

// 3D driving & observer state
let drive=null
let groundPromise=null
let groundCanvas=null
let driveId=null
let spectateId=null
let wasOut=false
let wasFlying=false
let wasPaused=false
let lastBombs=0
let lastDroneAmmo=0
let aimYaw=0
let pitch=-0.08
let zoomScope=false
let keys=new Set()
let fireQueued=false
let altFireQueued=false
let mouseDownWorld=false
let rightMouseWorld=false
let lastInputAt=0
let labelPool=[]
let damagePool=[]
let seenDamageIds=new Set()
let hitMarkerTimer=null
let lastShownDeathId=0
let deathCardTimer=null
let pointerLocked=false

function requestLock(){
  const el=document.body
  if(!el?.requestPointerLock||document.pointerLockElement===el)return
  try{
    const p=el.requestPointerLock({unadjustedMovement:true})
    if(p?.catch){
      p.catch(()=>{
        try{Promise.resolve(el.requestPointerLock()).catch(()=>{})}catch{}
      })
    }
  }catch{
    try{Promise.resolve(el.requestPointerLock()).catch(()=>{})}catch{}
  }
}

function releaseLock(){
  if(document.pointerLockElement&&document.exitPointerLock){
    try{document.exitPointerLock()}catch{}
  }
}

function drivenUnit(){
  if(!currState||currState.driving==null)return null
  return currState.units.find(u=>u.id===currState.driving)||null
}

function updateDriveHelp(){
  const observing=currState?.driving==null&&spectateId!=null
  const flying=!!currState?.flying
  const u=drivenUnit()
  const isHeli=!observing&&!flying&&!!(u&&TYPES[u.kind]?.air)
  const isGlider=!observing&&!flying&&!!(u&&TYPES[u.kind]?.glider)
  const isSpyTurtle=!observing&&!flying&&!!(u&&TYPES[u.kind]?.spy)
  const isSpyHouse=isSpyTurtle&&!!u?.spy
  const lockHint=pointerLocked
    ?'Esc &nbsp; Unlock mouse'
    :'<b style="color:var(--gold)">Click screen to lock mouse</b>'
  $('driveHelp').innerHTML=observing
    ?`OBSERVER &nbsp;·&nbsp; Mouse &nbsp; Orbit　·　Shift &nbsp; Zoom　·　N &nbsp; Next Tank　·　Tab &nbsp; Map　·　${lockHint}`
    :flying
      ?`DRONE &nbsp;·&nbsp; WASD &nbsp; Fly/Strafe　·　Mouse &nbsp; Aim &amp; Dive　·　G / Tab &nbsp; Recall　·　${lockHint}`
      :isSpyHouse
        ?`SPY HOUSE (DISGUISED) &nbsp;·&nbsp; Mouse &nbsp; Survey 1800m　·　Shift/Right-Click &nbsp; Zoom　·　<b style="color:#7ae8d0">X &nbsp; Unpack Turtle</b>　·　Tab &nbsp; Map　·　${lockHint}`
        :isSpyTurtle
          ?`SPY TURTLE &nbsp;·&nbsp; WASD &nbsp; Walk　·　Click/Space &nbsp; Spy Dart　·　<b style="color:#7ae8d0">X &nbsp; Enter Spy House</b>　·　F &nbsp; Bomb　·　G &nbsp; Drone　·　${lockHint}`
          :isHeli
            ?`GUNSHIP &nbsp;·&nbsp; WASD &nbsp; Fly/Strafe　·　E/C &nbsp; Alt　·　Click/Space &nbsp; MG　·　Right-Click/Q &nbsp; Missiles　·　F &nbsp; Bomb　·　G &nbsp; Drone　·　${lockHint}`
            :isGlider
              ?`DRAGON BUNNY &nbsp;·&nbsp; WASD &nbsp; Run/Glide　·　E/C &nbsp; Flutter Fly　·　Click/Space &nbsp; Bazooka　·　Right-Click/Q &nbsp; Fire Breath　·　F &nbsp; Bomb　·　${lockHint}`
              :`WASD &nbsp; Drive　·&nbsp; Mouse &nbsp; Aim　·　Click/Space &nbsp; Fire　·　F &nbsp; Bomb　·　G &nbsp; Drone　·　${lockHint}`
}

document.addEventListener('pointerlockchange',()=>{
  pointerLocked=!!document.pointerLockElement
  $('wheel').classList.toggle('locked',pointerLocked)
  lastPointer=null
  updateDriveHelp()
})
document.addEventListener('pointerlockerror',()=>{
  pointerLocked=false
  $('wheel').classList.remove('locked')
  updateDriveHelp()
})

// Toast helper
function toast(msg,ms=3200){
  const el=$('toast')
  el.textContent=msg
  el.hidden=false
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>{el.hidden=true},ms)
}

function saveSeat(s){
  try{sessionStorage.setItem(SEAT_KEY,JSON.stringify({code:s.code,token:s.token,team:s.team}))}catch{}
}
function loadSeat(){
  try{
    const raw=sessionStorage.getItem(SEAT_KEY)
    return raw?JSON.parse(raw):null
  }catch{return null}
}
function clearSeat(){
  try{sessionStorage.removeItem(SEAT_KEY)}catch{}
}

// Build village picker buttons
function renderVillages(){
  const container=$('villages')
  const taken=screen==='joining'&&inspectInfo?inspectInfo.seats:[false,false,false]
  if(taken[selectedTeam]){
    const open=taken.findIndex(v=>!v)
    if(open>=0)selectedTeam=open
  }
  container.innerHTML=BASES.map((b,i)=>{
    const disabled=!!taken[i]
    const active=!disabled&&selectedTeam===i
    return `<button type="button" class="village${active?' active':''}" data-team="${i}"${disabled?' disabled':''}>
      ${shield(i)}
      <span><strong>${b.name}</strong><small>${disabled?'Claimed by another player':BONUS[i]}</small></span>
      <i class="radio">${active?icon('check'):''}</i>
    </button>`
  }).join('')
  if(screen==='joining'){
    const anyOpen=taken.some(v=>!v)
    $('claim').disabled=!anyOpen||!!taken[selectedTeam]
  }
  renderCoopPicker()
}

function renderCoopPicker(){
  const row=$('coopRow')
  const show=screen==='home'&&homeMode==='coop'
  row.hidden=!show
  if(!show)return
  const others=[0,1,2].filter(i=>i!==selectedTeam)
  if(!others.includes(homeSoloEnemy))homeSoloEnemy=others[others.length-1]
  const sel=$('coopEnemy')
  sel.innerHTML=others.map(i=>{
    const ally=others.find(x=>x!==i)
    return `<option value="${i}">${BASES[i].name} (Allied w/ ${BASES[ally].name})</option>`
  }).join('')
  sel.value=String(homeSoloEnemy)
}

// Build production buttons dynamically from the player's active army loadout
function renderProductionButtons(loadout){
  const list=validLoadout(loadout)?loadout:DEFAULT_LOADOUT
  const container=$('builds')
  const key=list.join(',')
  if(container.dataset.key===key)return
  container.dataset.key=key
  container.innerHTML=list.map(kind=>{
    const t=TYPES[kind]
    return `<button type="button" data-build="${kind}" title="${t.name}: ${t.drain}/s for ${t.seconds}s (${t.cost} total)">
      ${vehicle(kind)}
      <span>${SHORT_NAME[kind]}</span>
      <b>-${t.drain}/s</b>
      <small>${t.cost} · ${t.seconds}s</small>
    </button>`
  }).join('')
}

function renderArmorySummaries(){
  const chips=playerLoadout.map(k=>`<span class="armory-chip">${vehicle(k)}<span>${SHORT_NAME[k]}</span></span>`).join('')
  const countTxt=`${playerLoadout.length} / ${LOADOUT_SLOTS} · Change`
  if($('homeArmoryIcons')){$('homeArmoryIcons').innerHTML=chips;$('homeArmoryCount').textContent=countTxt}
  if($('lobbyArmoryIcons')){$('lobbyArmoryIcons').innerHTML=chips;$('lobbyArmoryCount').textContent=countTxt}
}

function openArmory(mode='home'){
  armoryReturn=mode
  screen='armory'
  updateHomeView()
  renderArmory()
}

function renderArmory(){
  const hasGround=playerLoadout.some(k=>!TYPES[k].fixed&&!TYPES[k].air)
  const ok=validLoadout(playerLoadout)
  $('armoryCount').textContent=`${playerLoadout.length} / ${LOADOUT_SLOTS} Selected`
  for(const btn of $('armoryFilters').querySelectorAll('[data-cat]')){
    btn.classList.toggle('active',btn.dataset.cat===armoryCategory)
  }
  const slotHtml=[]
  for(let i=0;i<LOADOUT_SLOTS;i++){
    const k=playerLoadout[i]
    if(k){
      slotHtml.push(`<button type="button" class="deck-slot" data-remove="${k}" title="Remove ${TYPES[k].name}">${vehicle(k)}<span>${SHORT_NAME[k]}</span></button>`)
    }else{
      slotHtml.push(`<span class="deck-slot empty">Slot ${i+1}</span>`)
    }
  }
  $('deckSlots').innerHTML=slotHtml.join('')

  const maxArmor=Math.max(...VEHICLE_ORDER.map(k=>TYPES[k].hp+(TYPES[k].shield||0)))
  const maxSpd=Math.max(...VEHICLE_ORDER.map(k=>TYPES[k].speed))
  const maxRng=Math.max(...VEHICLE_ORDER.map(k=>Math.max(TYPES[k].range,TYPES[k].altRange||0)))
  const maxSght=Math.max(...VEHICLE_ORDER.map(k=>Math.max(TYPES[k].sight,TYPES[k].spySight||0)))
  const dpsOf=t=>t.damage/t.reload+(t.altDamage?t.altDamage/t.altReload:0)+(t.flameDamage?t.flameDamage/t.flameReload*0.4:0)
  const maxDps=Math.max(...VEHICLE_ORDER.map(k=>dpsOf(TYPES[k])))

  const filtered=VEHICLE_ORDER.filter(k=>armoryCategory==='all'||TYPES[k].category===armoryCategory)
  const atMax=playerLoadout.length>=LOADOUT_SLOTS
  const supportsHas=typeof CSS!=='undefined'&&CSS.supports?.('selector(:has(*))')

  $('armoryGrid').innerHTML=filtered.map(kind=>{
    const t=TYPES[kind]
    const checked=playerLoadout.includes(kind)
    const disabled=!checked&&atMax
    const dps=dpsOf(t)
    const fpLabel=t.flameDamage?`Bazooka + Fire`:t.altDamage?`MG + ${t.altDamage} Rkt`:`${t.damage} / ${t.reload}s`
    const spdLabel=t.speed?`${t.speed} m/s${t.air?' (Air)':t.glider?' (Glide)':''}`:'Fixed'
    const rngVal=Math.max(t.range,t.altRange||0)
    const bar=(val,max)=>`<span class="stat-bar"><i style="width:${Math.round(clamp(val/max,0.06,1)*100)}%"></i></span>`
    return `<label class="unit-card${!supportsHas&&checked?' is-selected':''}">
      <input type="checkbox" class="unit-check" value="${kind}"${checked?' checked':''}${disabled?' disabled':''}>
      <div class="unit-card-top">
        <div class="unit-art">${vehicle(kind)}</div>
        <div class="unit-meta">
          <div class="unit-tags">
            <span class="unit-role">${t.role}</span>
            ${t.badge?`<span class="unit-new">${t.badge}</span>`:''}
          </div>
          <h3>${t.name}</h3>
          <span class="unit-strength">${t.strengths}</span>
        </div>
        <span class="unit-picked" aria-hidden="true">${icon('check')}</span>
      </div>
      <p class="unit-desc">${t.description}</p>
      <div class="unit-cost-strip">
        <div><small>Cost</small><strong class="gold-txt">${t.cost.toLocaleString()}</strong></div>
        <div><small>Drain</small><strong>-${t.drain}/s</strong></div>
        <div><small>Build</small><strong>${t.seconds}s</strong></div>
      </div>
      <div class="unit-stats">
        <div class="stat-row"><span>Armor</span>${bar(t.hp+(t.shield||0),maxArmor)}<b>${t.hp}${t.shield?`+${t.shield} SH`:' HP'}</b></div>
        <div class="stat-row"><span>Power</span>${bar(dps,maxDps)}<b>${fpLabel}</b></div>
        <div class="stat-row"><span>Speed</span>${bar(t.speed,maxSpd)}<b>${spdLabel}</b></div>
        <div class="stat-row"><span>Range</span>${bar(rngVal,maxRng)}<b>${rngVal}m</b></div>
        <div class="stat-row"><span>Optics</span>${bar(Math.max(t.sight,t.spySight||0),maxSght)}<b>${t.spySight?`${t.spySight}m Spy`:`${t.sight}m`}</b></div>
      </div>
      <div class="unit-abilities">${t.abilities.map(a=>`<span>${a}</span>`).join('')}</div>
    </label>`
  }).join('')

  const notice=$('armoryNotice')
  notice.classList.toggle('warn',!ok)
  if(!hasGround){
    notice.textContent='Include at least 1 ground tank or scout so your army can capture sectors and factories.'
  }else if(playerLoadout.length<LOADOUT_SLOTS){
    notice.textContent=`You can pick ${LOADOUT_SLOTS-playerLoadout.length} more vehicle${LOADOUT_SLOTS-playerLoadout.length===1?'':'s'}, or deploy with ${playerLoadout.length}.`
  }else{
    notice.textContent=`Deck full (${LOADOUT_SLOTS}/${LOADOUT_SLOTS}). Uncheck a vehicle to swap in another.`
  }
  const confirmBtn=$('armoryConfirm')
  confirmBtn.disabled=!ok
  confirmBtn.innerHTML=armoryReturn==='solo'
    ?`${icon('play')}Launch Battle`
    :`${icon('check')}Save Loadout`
}

function updateHomeView(){
  const inBattle=screen==='battle'
  const inArmory=screen==='armory'
  $('home').hidden=inBattle||inArmory
  $('armory').hidden=!inArmory
  if(!inBattle){
    $('topHud').hidden=true
    $('pauseOverlay').hidden=true
    $('deathCard').hidden=true
    $('command').hidden=true
    $('wheel').hidden=true
    $('world').hidden=true
    $('map').hidden=false
    $('pick').hidden=screen!=='home'&&screen!=='joining'
    $('homeButtons').hidden=screen!=='home'
    $('enter').hidden=screen!=='enter'
    $('joining').hidden=screen!=='joining'
    $('lobby').hidden=screen!=='lobby'
    $('pickTitle').textContent=screen==='joining'&&inspectInfo
      ?(isCoopGroups(inspectInfo.groups)
        ?`Join ${inspectInfo.code} · Co-op (2v1 vs Bot)`
        :`Join room ${inspectInfo.code}`)
      :'Choose your village'
    renderVillages()
    renderArmorySummaries()
    if(screen==='lobby'&&seat)renderLobby()
    const panelW=inArmory?0:$('home').getBoundingClientRect().width
    map.fit(window.innerWidth>545?panelW:0)
  }
  $('pauseBtn').hidden=!inBattle
  $('statsBtn').hidden=!inBattle
  $('econBtn').hidden=!inBattle
  $('quit').hidden=!seat
}

function renderLobby(){
  if(!seat)return
  const isHost=seat.team===seat.host
  const coop=isCoopGroups(lobbyGroups)
  const soloIdx=coop?soloIndexInGroups(lobbyGroups):-1
  $('roomCode').textContent=seat.code
  for(const btn of $('lobbyMode').querySelectorAll('[data-mode]')){
    btn.classList.toggle('active',btn.dataset.mode===(coop?'coop':'ffa'))
    btn.disabled=!isHost
  }
  const hint=$('modeHint')
  if(coop){
    const labelFor=i=>BASES[i].name+(i===seat.team?' (You)':lobbySeats[i]?' (Player)':' (Bot)')
    const allies=[0,1,2].filter(i=>i!==soloIdx).map(labelFor).join(' & ')
    const soloName=labelFor(soloIdx)
    hint.hidden=false
    hint.textContent=isHost
      ?`${allies} vs ${soloName} · Click any badge to swap teams.`
      :`${allies} vs ${soloName}`
  }else{
    hint.hidden=true
  }
  $('roster').innerHTML=BASES.map((b,i)=>{
    const human=lobbySeats[i]
    const tag=i===seat.team
      ?(i===seat.host?'You · Host':'You')
      :human?(i===seat.host?'Host':'Ready'):'Bot'
    const pill=coop
      ?`<button type="button" class="ally-pill ${i===soloIdx?'solo':'ally'}" data-solo="${i}"${isHost?'':' disabled'} title="${isHost?'Click to swap this village between Allied (2) and Solo (1)':'Team assignment'}">${i===soloIdx?'Solo (1)':'Allied (2)'}</button>`
      :''
    const deck=human&&validLoadout(lobbyLoadouts[i])?lobbyLoadouts[i]:null
    const deckIcons=deck?`<span class="roster-loadout" title="Army: ${deck.map(k=>SHORT_NAME[k]).join(', ')}">${deck.map(k=>vehicle(k)).join('')}</span>`:''
    return `<div class="player">${shield(i)}<span>${b.name}${deckIcons}</span>${pill}<small>${tag}</small></div>`
  }).join('')
  renderArmorySummaries()
  const base=seat.lanUrl||location.origin
  const link=`${base}/?room=${seat.code}`
  $('invite').value=link
  $('network').textContent=seat.lanUrl
    ?'Share this link with friends on the same Wi-Fi.'
    :/^(127\.0\.0\.1|localhost)$/.test(location.hostname)
      ?'Local session only. Launch Play Veresi War.command or run with --lan for Wi-Fi play.'
      :'Share this link with friends on the same network.'
  $('start').hidden=!isHost
  $('waiting').hidden=isHost
}

function ensureGround(){
  if(groundCanvas)return Promise.resolve(groundCanvas)
  if(groundPromise)return groundPromise
  groundPromise=new Promise((resolve,reject)=>{
    const img=new Image()
    img.decoding='async'
    img.src='/data/ground.webp'
    img.onload=()=>{
      const c=document.createElement('canvas')
      c.width=3072;c.height=3072
      c.getContext('2d').drawImage(img,0,0,3072,3072)
      groundCanvas=c
      resolve(c)
    }
    img.onerror=()=>reject(new Error('Failed to load terrain ground texture'))
  })
  return groundPromise
}

async function ensureDrive(){
  if(drive)return drive
  const gc=await ensureGround()
  if(!drive)drive=new Drive(worldCanvas,gc)
  return drive
}

function enterBattleView(){
  const wasBattle=screen==='battle'
  screen='battle'
  updateHomeView()
  if(!wasBattle){
    map.fit(0)
    ensureGround().catch(()=>{})
  }
  syncModeVisibility()
}

function syncModeVisibility(){
  if(screen!=='battle')return
  const myOut=!!(seat&&currState?.sides[seat.team]?.out)
  if(!myOut)spectateId=null
  const viewId=currState?.driving??(myOut?spectateId:null)
  const in3D=viewId!=null
  const observing=currState?.driving==null&&spectateId!=null
  const flying=!!currState?.flying&&!observing
  const curDriven=drivenUnit()
  const isSpyHouse=!observing&&!flying&&!!(curDriven&&TYPES[curDriven.kind]?.spy&&curDriven.spy)
  $('topHud').hidden=false
  $('topHud').classList.toggle('in3d',in3D)
  $('command').hidden=in3D
  $('map').hidden=in3D
  $('wheel').hidden=!in3D
  $('world').hidden=!in3D
  $('wheel').classList.toggle('observer',observing)
  $('wheel').classList.toggle('flying',flying)
  $('wheel').classList.toggle('spyhouse',isSpyHouse)
  $('wheel').classList.toggle('locked',pointerLocked)
  $('nextObs').hidden=!observing
  $('arsenal').hidden=!in3D||observing
  $('droneReticle').hidden=!flying
  $('return').innerHTML=flying
    ?`${icon('chevron')}Recall drone <kbd>Tab</kbd>`
    :`${icon('map')}Map <kbd>Tab</kbd>`
  if(flying&&!wasFlying){
    const d=seat?(currState.drones||[]).find(v=>v.team===seat.team):null
    if(d){aimYaw=d.yaw;pitch=d.pitch}
    zoomScope=false
    mouseDownWorld=false
    fireQueued=false
  }else if(!flying&&wasFlying&&currState?.driving!=null){
    const u=currState.units.find(v=>v.id===currState.driving)
    if(u){aimYaw=u.turret;pitch=-0.08}
    zoomScope=false
  }
  wasFlying=flying
  updateDriveHelp()
  if(in3D){
    if(driveId!==viewId){
      driveId=viewId
      const u=currState.units.find(v=>v.id===driveId)
      if(u){
        aimYaw=u.turret
        pitch=-0.08
      }
      zoomScope=false
      keys.clear()
      fireQueued=false
      ensureDrive().then(d=>d.resize()).catch(e=>toast(e.message))
    }else if(drive){
      drive.resize()
    }
  }else{
    if(driveId!=null){
      driveId=null
      zoomScope=false
      keys.clear()
      fireQueued=false
      releaseLock()
    }
  }
}

// WebSocket lifecycle
function connectWS(){
  if(ws&&(ws.readyState===WebSocket.OPEN||ws.readyState===WebSocket.CONNECTING))return
  const proto=location.protocol==='https:'?'wss://':'ws://'
  ws=new WebSocket(proto+location.host+'/ws')
  ws.addEventListener('open',()=>{
    reconnectDelay=500
    $('connecting').hidden=true
    while(outbox.length)ws.send(JSON.stringify(outbox.shift()))
    if(seat){
      resuming=true
      send({type:'resume',code:seat.code,token:seat.token})
    }
  })
  ws.addEventListener('message',ev=>{
    let m
    try{m=JSON.parse(ev.data)}catch{return}
    handleMessage(m)
  })
  ws.addEventListener('close',ev=>{
    ws=null
    if(intentionalClose){intentionalClose=false;return}
    if(ev.code===4001){
      toast('This seat was resumed in another tab.')
      resetToHome(false)
      return
    }
    if(seat){
      $('connecting').hidden=false
      clearTimeout(reconnectTimer)
      reconnectTimer=setTimeout(()=>{
        reconnectDelay=Math.min(5000,reconnectDelay*1.5)
        connectWS()
      },reconnectDelay)
    }
  })
}

function send(msg){
  if(ws?.readyState===WebSocket.OPEN){
    ws.send(JSON.stringify(msg))
  }else{
    outbox.push(msg)
    connectWS()
  }
}

function resetToHome(notifyServer=true){
  if(notifyServer&&seat)send({type:'leave'})
  clearSeat()
  seat=null
  inspectInfo=null
  prevState=currState=interpState=null
  selected.clear()
  placeMode=null
  driveId=null
  spectateId=null
  wasOut=false
  wasPaused=false
  seenDamageIds.clear()
  lastShownDeathId=0
  clearTimeout(deathCardTimer)
  resultShownFor=null
  releaseLock()
  $('pauseOverlay').hidden=true
  $('deathCard').hidden=true
  $('map').classList.remove('eliminated')
  $('connecting').hidden=true
  if($('result').open)$('result').close()
  if($('manual').open)$('manual').close()
  if($('info').open)$('info').close()
  if(location.search)history.replaceState(null,'',location.pathname)
  screen='home'
  updateHomeView()
}

function handleMessage(m){
  if(m.type==='error'){
    if(resuming){
      resuming=false
      clearSeat()
      seat=null
      const paramRoom=new URLSearchParams(location.search).get('room')
      if(paramRoom){
        send({type:'inspect',code:paramRoom})
      }else{
        screen='home'
        updateHomeView()
      }
      return
    }
    toast(m.message)
    if(screen==='joining'){
      screen='home'
      updateHomeView()
    }
    return
  }

  if(m.type==='info'){
    inspectInfo={code:m.code,seats:m.seats,groups:m.groups||[0,1,2]}
    screen='joining'
    updateHomeView()
    return
  }

  if(m.type==='seat'){
    resuming=false
    seat={team:m.team,token:m.token,host:m.host,code:m.code,lanUrl:m.lanUrl,solo:m.solo}
    saveSeat(seat)
    if(!currState&&!seat.solo){
      screen='lobby'
      updateHomeView()
    }
    return
  }

  if(m.type==='lobby'){
    if(!seat)return
    seat.host=m.host
    lobbySeats=m.seats
    lobbyGroups=m.groups||[0,1,2]
    lobbyLoadouts=m.loadouts||[null,null,null]
    if(validLoadout(lobbyLoadouts[seat.team]))playerLoadout=[...lobbyLoadouts[seat.team]]
    currState=prevState=interpState=null
    resultShownFor=null
    if($('result').open)$('result').close()
    if(screen!=='armory')screen='lobby'
    updateHomeView()
    if(screen==='armory')renderArmory()
    return
  }

  if(m.type==='state'){
    if(!seat)return
    const prevWinner=currState?.winner??null
    const prevTime=currState?.time??0
    seat.host=m.host
    connectedSeats=m.connected||[false,false,false]
    // Reset interpolation on rematch
    const isFresh=!currState||m.state.time<prevTime
    if(isFresh){
      prevState=m.state
      selected.clear()
      placeMode=null
      spectateId=null
      wasOut=false
      wasFlying=false
      seenDamageIds.clear()
      lastShownDeathId=0
      clearTimeout(deathCardTimer)
      $('deathCard').hidden=true
      lastBombs=m.state.bombs??0
      lastDroneAmmo=m.state.droneAmmo??0
      resultShownFor=null
      $('map').classList.remove('eliminated')
      if($('result').open)$('result').close()
    }else{
      prevState=currState
    }
    currState=m.state
    stateAt=performance.now()

    if(!isFresh&&((currState.bombs??0)>lastBombs||(currState.droneAmmo??0)>lastDroneAmmo)){
      sfx.play('pickup',0.24)
    }
    lastBombs=currState.bombs??0
    lastDroneAmmo=currState.droneAmmo??0

    const mySide=currState.sides[seat.team]
    if(mySide?.out&&!wasOut){
      wasOut=true
      placeMode=null
      selected.clear()
      toast(`Defeated — ${mySide.reason||'Eliminated'}. Press Tab or double-click any tank to observe.`,5000)
    }

    // Prune dead units from selection; if observing a destroyed unit, jump to next living mobile unit
    const validIds=new Set(currState.units.filter(u=>(mySide?.out||u.team===seat.team)&&u.kind!=='gun').map(u=>u.id))
    for(const id of [...selected])if(!validIds.has(id))selected.delete(id)
    if(spectateId!=null&&!validIds.has(spectateId)){
      const next=currState.units.find(u=>u.kind!=='gun')
      if(next){
        spectateId=next.id
        toast(`Observed unit lost — switching to ${BASES[next.team].name}`)
      }else{
        spectateId=null
      }
    }

    const isPaused=!!currState.paused
    if(isPaused&&!wasPaused){
      releaseLock()
      keys.clear()
      mouseDownWorld=false
      rightMouseWorld=false
      fireQueued=false
      altFireQueued=false
    }
    wasPaused=isPaused
    $('pauseOverlay').hidden=!isPaused||currState.winner!==null
    if(isPaused){
      const by=currState.pausedBy!=null&&BASES[currState.pausedBy]?BASES[currState.pausedBy].name:null
      $('pauseMeta').textContent=by
        ?`Paused by ${by} · Press P or click Resume to continue.`
        :'Press P or click Resume to continue.'
    }
    const pBtn=$('pauseBtn')
    pBtn.hidden=currState.winner!==null
    pBtn.classList.toggle('paused',isPaused)
    pBtn.innerHTML=isPaused?`${icon('play')}<span>Resume</span>`:`${icon('pause')}<span>Pause</span>`

    enterBattleView()
    syncModeVisibility()
    updateHUD()

    // Fortnite-style hitmarker & hit-confirm sounds for fresh FPS damage events
    if(!isFresh&&currState.damageEvents?.length){
      let gotHit=false,gotShieldOnly=true,gotBreak=false,gotElim=false
      for(const ev of currState.damageEvents){
        if(seenDamageIds.has(ev.id))continue
        seenDamageIds.add(ev.id)
        gotHit=true
        if(ev.hpDmg>0||ev.building)gotShieldOnly=false
        if(ev.brokeShield)gotBreak=true
        if(ev.killed&&!ev.building)gotElim=true
      }
      if(seenDamageIds.size>160){
        const live=new Set(currState.damageEvents.map(e=>e.id))
        seenDamageIds=live
      }
      if(gotHit){
        flashHitMarker(gotElim?'elim':gotShieldOnly?'shield':'hull')
        if(gotElim)sfx.play('elim',0.62)
        else if(gotBreak)sfx.play('shieldbreak',0.58)
        else sfx.play('hitmarker',0.46)
      }
    }

    // Quick K/D summary card whenever player's directly driven FPS vehicle is destroyed
    if(currState.lastDeath&&currState.lastDeath.id!==lastShownDeathId){
      lastShownDeathId=currState.lastDeath.id
      if(!isFresh&&currState.winner===null){
        releaseLock()
        showDeathCard(currState.lastDeath)
      }
    }
    if(currState.driving!=null||currState.winner!==null){
      $('deathCard').hidden=true
      clearTimeout(deathCardTimer)
    }

    // SFX
    const myDrone=currState.flying?(currState.drones||[]).find(d=>d.team===seat.team):null
    const focus=myDrone||(driveId!=null
      ?currState.units.find(u=>u.id===driveId)
      :{x:map.cx,z:map.cz})
    sfx.syncEffects(currState,focus)

    // Victory / defeat dialog
    if(currState.winner!==null&&resultShownFor!==currState.time&&prevWinner===null){
      resultShownFor=currState.time
      showResult()
    }else if(currState.winner!==null&&!$('result').open&&resultShownFor===null){
      resultShownFor=currState.time
      showResult()
    }else if(currState.winner!==null&&$('result').open){
      updateResultButtons()
    }
  }
}

function showResult(){
  if(!currState||!seat)return
  if(currState.driving!=null)send({type:'drive',id:null})
  sfx.play('chime')
  const dlg=$('result')
  const w=currState.winner
  const groups=currState.groups||[0,1,2]
  const wg=currState.winnerGroup??(w>=0?groups[w]:-1)
  const winners=wg>=0?[0,1,2].filter(i=>groups[i]===wg):[]
  const weWon=wg>=0&&groups[seat.team]===wg
  if(w===-1){
    dlg.querySelector('h2').textContent='Mutual destruction'
  }else if(winners.length>1){
    const names=winners.map(i=>BASES[i].name).join(' & ')
    dlg.querySelector('h2').textContent=weWon?`Allied Victory — ${names}`:`${names} win`
  }else{
    dlg.querySelector('h2').textContent=weWon?`Victory — ${BASES[w].name}`:`${BASES[w].name} wins`
  }
  const summary=BASES.map((b,i)=>{
    const s=currState.sides[i]
    return `${b.name}: ${s.out?(s.reason||'Eliminated'):'Standing'}`
  }).join(' · ')
  dlg.querySelector('p').textContent=`Match lasted ${fmtTime(currState.time)}. ${summary}.`
  $('resultStats').innerHTML=buildBattleStatsHTML(true)
  updateResultButtons()
  if(!dlg.open)dlg.showModal()
}

function fmtKD(kills,deaths){
  if(!deaths)return kills>0?`${kills}.00`:'0.00'
  return (kills/deaths).toFixed(2)
}

function flashHitMarker(kind='hull'){
  const el=$('hitMarker')
  if(!el)return
  el.classList.remove('show','shield','elim')
  void el.offsetWidth
  el.classList.add('show')
  if(kind==='shield')el.classList.add('shield')
  if(kind==='elim')el.classList.add('elim')
  clearTimeout(hitMarkerTimer)
  hitMarkerTimer=setTimeout(()=>el.classList.remove('show','shield','elim'),kind==='elim'?260:150)
}

function showDeathCard(d){
  const el=$('deathCard')
  if(!el||!d)return
  const vehName=TYPES[d.kind]?.name||d.kind
  const killerTxt=d.killerTeam!=null&&BASES[d.killerTeam]
    ?`Destroyed by ${BASES[d.killerTeam].name}${d.killerKind&&TYPES[d.killerKind]?` ${TYPES[d.killerKind].name}`:d.killerWeapon?` (${d.killerWeapon})`:''}`
    :'Vehicle destroyed in combat'
  el.innerHTML=`
    <div class="death-head">
      <div>
        <div class="eyebrow" style="color:#ff9478">FPS Vehicle Lost</div>
        <h3>${vehName} Destroyed</h3>
        <small>${killerTxt}</small>
      </div>
      <button type="button" class="death-close" data-death="close" aria-label="Dismiss">${icon('close')}</button>
    </div>
    <div class="death-grid">
      <div class="death-stat"><small>This Run</small><strong>${d.sortieKills} K</strong><span>${d.sortieDamage.toLocaleString()} dmg · ${fmtTime(d.sortieTime)}</span></div>
      <div class="death-stat"><small>FPS K/D</small><strong>${d.fpsKills} / ${d.fpsDeaths}</strong><span>${fmtKD(d.fpsKills,d.fpsDeaths)} ratio</span></div>
      <div class="death-stat"><small>Army K/D</small><strong>${d.totalKills} / ${d.totalDeaths}</strong><span>${fmtKD(d.totalKills,d.totalDeaths)} ratio</span></div>
      <div class="death-stat"><small>Total Dmg</small><strong>${d.totalDamage.toLocaleString()}</strong><span>${d.remainingMobiles} ${d.remainingMobiles===1?'vehicle':'vehicles'} left</span></div>
    </div>
    <div class="death-actions">
      ${d.remainingMobiles>0?`<button type="button" class="gold" data-death="drive">${icon('play')}Drive Next <kbd>Tab</kbd></button>`:''}
      <button type="button" data-death="stats">${icon('trophy')}Battle Stats</button>
      <button type="button" data-death="close">Dismiss</button>
    </div>
  `
  el.hidden=false
  clearTimeout(deathCardTimer)
  deathCardTimer=setTimeout(()=>{el.hidden=true},9000)
}

function buildBattleStatsHTML(compact=false){
  if(!currState||!seat)return ''
  const stats=currState.stats||[]
  const my=stats[seat.team]||{kills:0,fpsKills:0,deaths:0,fpsDeaths:0,damageDealt:0,damageTaken:0,unitsBuilt:0,buildingsRazed:0,sectorsCaptured:0,pickups:0,peakArmy:0,alive:0}
  const bestKills=Math.max(1,...stats.map(s=>s.kills||0))
  const bestDmg=Math.max(1,...stats.map(s=>s.damageDealt||0))
  const unitLimit=currState.unitLimit??LIMIT
  const cards=compact?'':`
    <div class="stat-grid four">
      <div class="stat-card"><small>Match Time</small><strong style="color:var(--gold)">${fmtTime(currState.time)}</strong><span>${currState.paused?'Paused':'Live'} · ${currState.sides.filter(s=>!s.out).length}/3 active</span></div>
      <div class="stat-card"><small>Army K/D</small><strong>${my.kills} / ${my.deaths}</strong><span>${fmtKD(my.kills,my.deaths)} ratio · ${my.alive}/${unitLimit} cap</span></div>
      <div class="stat-card"><small>FPS K/D</small><strong>${my.fpsKills} / ${my.fpsDeaths}</strong><span>${fmtKD(my.fpsKills,my.fpsDeaths)} ratio · ${my.pickups} pickups</span></div>
      <div class="stat-card"><small>Damage Dealt</small><strong>${my.damageDealt.toLocaleString()}</strong><span>${my.damageTaken.toLocaleString()} taken · ${my.buildingsRazed} razed</span></div>
    </div>`
  const rows=BASES.map((b,i)=>{
    const st=stats[i]||{kills:0,fpsKills:0,deaths:0,fpsDeaths:0,damageDealt:0,unitsBuilt:0,buildingsRazed:0,sectorsCaptured:0,alive:0}
    const side=currState.sides[i]
    const youTag=i===seat.team?' <span class="pill good">You</span>':side?.bot?' <span class="pill neutral">Bot</span>':''
    const allyTag=i!==seat.team&&isAllied(currState,seat.team,i)?' <span class="pill good">Ally</span>':''
    return `<tr>
      <td><i class="team-dot" style="background:${TEAM_COLOR[i]}"></i><strong>${b.name}</strong>${youTag}${allyTag}</td>
      <td class="num${st.kills===bestKills&&st.kills>0?' stat-lead':''}">${st.kills}</td>
      <td class="num">${st.deaths}</td>
      <td class="num">${fmtKD(st.kills,st.deaths)}</td>
      <td class="num">${st.fpsKills}/${st.fpsDeaths}</td>
      <td class="num${st.damageDealt===bestDmg&&st.damageDealt>0?' stat-lead':''}">${st.damageDealt.toLocaleString()}</td>
      <td class="num">${st.unitsBuilt}</td>
      <td class="num">${st.sectorsCaptured}</td>
      <td class="num">${st.buildingsRazed}</td>
    </tr>`
  }).join('')
  return `${cards}
    <table class="info-table">
      <thead><tr><th>Village</th><th class="num">Kills</th><th class="num">Lost</th><th class="num">K/D</th><th class="num">FPS K/D</th><th class="num">Damage</th><th class="num">Built</th><th class="num">Sectors</th><th class="num">Razed</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`
}

function updateResultButtons(){
  if(!seat)return
  const isHost=seat.team===seat.host
  $('again').disabled=!isHost
  $('again').textContent=isHost?'Play again':'Waiting for host…'
}

// Update Command & Driver HUDs
function updateHUD(){
  if(!currState||!seat)return
  const team=seat.team
  const mySide=currState.sides[team]
  const myUnits=currState.units.filter(u=>u.team===team&&!u.disguised)
  const mobiles=myUnits.filter(u=>u.kind!=='gun')
  const allMobiles=currState.units.filter(u=>!u.disguised&&u.kind!=='gun')
  const guns=myUnits.filter(u=>u.kind==='gun')
  const queuedMobile=currState.queue.filter(q=>q.kind!=='gun').length
  const queuedGuns=currState.queue.filter(q=>q.kind==='gun').length
  const sectors=currState.points.filter(p=>!p.base&&p.owner===team).length

  $('map').classList.toggle('eliminated',!!mySide.out)
  $('production').hidden=!!mySide.out

  // Top-left intel & TA streaming economy bar
  if($('badge').dataset.team!==String(team)){
    $('badge').dataset.team=String(team)
    $('badge').innerHTML=shield(team)
  }
  const storage=currState.storage||ECON.baseStorage
  const income=currState.income??0
  const demand=currState.demand??0
  const drain=currState.drain??0
  const eff=currState.efficiency??1
  const cap=currState.capacity??ECON.baseCapacity[team]
  const activeLines=Math.min(cap,currState.queue.length)
  const net=Math.round(income-demand)
  const pct=clamp((currState.supply/storage)*100,0,100)
  const stalled=eff<0.99&&demand>0

  $('myTown').textContent=BASES[team].name
  $('status').textContent=mySide.out
    ?`Eliminated · ${mySide.reason}`
    :`${sectors} ${sectors===1?'sector':'sectors'} · ${mobiles.length} ${mobiles.length===1?'vehicle':'vehicles'}`
  // Total Annihilation compact inline streaming budget bar (visible in both Map and 3D FPS)
  $('taIn').textContent=`+${Math.round(income)}`
  $('taOut').textContent=`-${Math.round(demand)}`
  $('funds').textContent=`${currState.supply.toLocaleString()}/${storage.toLocaleString()}`
  const barEl=$('reserveBar')
  barEl.max=Math.max(1,storage)
  barEl.value=clamp(currState.supply,0,storage)
  barEl.classList.toggle('stall',stalled)
  barEl.classList.toggle('low',!stalled&&net<0&&pct<25)
  barEl.classList.toggle('drain',!stalled&&net<0&&pct>=25)
  const flowEl=$('flow')
  flowEl.className=stalled?'stall':net<0?'neg':'pos'
  flowEl.textContent=stalled
    ?`STALL ${Math.round(eff*100)}%`
    :`${net>=0?'+':''}${net}/s`
  const effEl=$('effBadge')
  effEl.classList.toggle('warn',stalled||(net<0&&pct<25))
  if(stalled){
    effEl.textContent=`Build ${Math.round(eff*100)}%`
  }else if(net<0){
    const secsLeft=Math.max(1,Math.ceil(currState.supply/Math.max(1,demand-income)))
    effEl.textContent=`Empty ${secsLeft}s`
  }else if(currState.supply>=storage-1){
    effEl.textContent='Storage full'
  }else if(net>0){
    const secsFull=Math.max(1,Math.ceil((storage-currState.supply)/net))
    effEl.textContent=`Full ${secsFull}s`
  }else{
    effEl.textContent='Balanced'
  }
  $('topLines').textContent=`${activeLines}/${cap}`
  $('topProd').hidden=!!mySide.out
  $('elapsed').textContent=fmtTime(currState.time)

  // Objective / warning banner
  const goalEl=$('goal')
  const myBase=currState.points[team]
  const capEnemy=currState.points.find((p,i)=>p.base&&i!==team&&p.by===team&&p.progress>0)
  const incomingWarn=currState.effects.find(e=>e.type==='warning'&&!isAllied(currState,team,e.team))
  goalEl.classList.remove('danger')
  if(mySide.out){
    goalEl.classList.add('danger')
    goalEl.textContent=`DEFEATED (${mySide.reason}) · OBSERVER MODE — Double-click any tank or press Tab to spectate`
  }else if(myBase.progress>0&&myBase.by>=0){
    goalEl.classList.add('danger')
    goalEl.textContent=`ALERT: ${BASES[myBase.by].name} capturing your factory (${Math.round(myBase.progress*100)}%)!`
  }else if(incomingWarn){
    goalEl.classList.add('danger')
    goalEl.textContent='Incoming artillery barrage — move tanks clear of the orange zone!'
  }else if(capEnemy){
    goalEl.textContent=`Capturing ${capEnemy.name} factory (${Math.round(capEnemy.progress*100)}%)`
  }else{
    const allies=[0,1,2].filter(i=>i!==team&&isAllied(currState,team,i))
    const foes=currState.sides.filter((s,i)=>!isAllied(currState,team,i)&&!s.out).length
    const allyTxt=allies.length?`Allied with ${allies.map(i=>BASES[i].name).join(', ')} · `:''
    goalEl.textContent=`${allyTxt}${foes} enemy ${foes===1?'village':'villages'} standing · Capture factories or destroy all tanks`
  }

  // Selection / Observer panel
  const pool=mySide.out?allMobiles:mobiles
  const selUnits=pool.filter(u=>selected.has(u.id))
  $('all').hidden=!!mySide.out
  $('stop').hidden=!!mySide.out
  const selSpies=selUnits.filter(u=>!mySide.out&&u.team===team&&TYPES[u.kind]?.spy)
  const spyBtn=$('spyToggle')
  const spySpawnBtn=$('spySpawn')
  if(!mySide.out&&selSpies.length){
    const anyUnpacked=selSpies.some(u=>!u.spy)
    spyBtn.hidden=false
    spyBtn.classList.toggle('active',!anyUnpacked)
    spyBtn.innerHTML=anyUnpacked?'Spy House <kbd>X</kbd>':'Unpack <kbd>X</kbd>'
  }else{
    spyBtn.hidden=true
  }
  if(!mySide.out&&selUnits.length===1&&TYPES[selUnits[0].kind]?.spy&&selUnits[0].spy){
    const sp=selUnits[0]
    const isActiveSp=currState.spawnUnit===sp.id
    spySpawnBtn.hidden=false
    spySpawnBtn.classList.toggle('active',isActiveSp)
    spySpawnBtn.textContent=isActiveSp?'Spawning here':'Spawn here'
  }else{
    spySpawnBtn.hidden=true
  }
  if(mySide.out){
    if(selUnits.length){
      const u=selUnits[0]
      $('selectionTitle').textContent=`${BASES[u.team].name} · ${TYPES[u.kind].name}`
      $('unitInfo').textContent=`HP ${Math.round(u.hp)}/${u.maxHp}${u.maxShield?` · Shield ${Math.round(u.shield||0)}/${u.maxShield}`:''} · Observer`
    }else{
      $('selectionTitle').textContent='Observer mode'
      $('unitInfo').textContent=`${allMobiles.length} active vehicles on battlefield`
    }
    $('drive').innerHTML='Observe <kbd>Tab</kbd>'
    $('drive').disabled=allMobiles.length===0
  }else{
    if(selUnits.length===0){
      $('selectionTitle').textContent='No vehicles selected'
      $('unitInfo').textContent=mobiles.length?`${mobiles.length} ready`:'None active'
    }else if(selUnits.length===1){
      const u=selUnits[0]
      $('selectionTitle').textContent=u.spy?`${TYPES[u.kind].name} · Spy House`:TYPES[u.kind].name
      $('unitInfo').textContent=u.spy
        ?`HP ${Math.round(u.hp)}/${u.maxHp} · ${u.detected?'COVER BLOWN!':'Disguised'} · ${u.sight||1800}m vision`
        :`HP ${Math.round(u.hp)}/${u.maxHp}${u.maxShield?` · Shield ${Math.round(u.shield||0)}/${u.maxShield}`:''}${u.reload>0?` · Reload ${u.reload.toFixed(1)}s`:' · Ready'}`
    }else{
      $('selectionTitle').textContent=`${selUnits.length} vehicles selected`
      const counts={}
      for(const u of selUnits)counts[u.kind]=(counts[u.kind]||0)+1
      $('unitInfo').textContent=Object.entries(counts).map(([k,n])=>`${n} ${SHORT_NAME[k].toLowerCase()}${n>1?'s':''}`).join(' · ')
    }
    $('drive').innerHTML='Drive <kbd>Tab</kbd>'
    $('all').disabled=mobiles.length===0
    $('stop').disabled=selUnits.length===0
    $('drive').disabled=mobiles.length===0
  }

  // Production point selector (controlled points + disguised Spy Houses) & rally button
  const ownedPts=currState.points.map((p,i)=>({p,i})).filter(({p})=>p.owner===team)
  const spyHouses=myUnits.filter(u=>TYPES[u.kind]?.spy&&u.spy)
  const spIdx=currState.spawnPoint??team
  const activeSpy=currState.spawnUnit!=null?spyHouses.find(u=>u.id===currState.spawnUnit):null
  const spVal=activeSpy?`u:${activeSpy.id}`:String(spIdx)
  const spKey=ownedPts.map(o=>o.i).join(',')+'|'+spyHouses.map(u=>u.id).join(',')
  const selEl=$('spawnSelect')
  if(selEl.dataset.key!==spKey){
    selEl.dataset.key=spKey
    selEl.innerHTML=[
      ...ownedPts.map(({p,i})=>`<option value="${i}">${p.name}${p.base?' (Factory)':' (Point)'}</option>`),
      ...spyHouses.map((u,idx)=>`<option value="u:${u.id}">Spy House #${idx+1} (Covert Spawn)</option>`)
    ].join('')
  }
  if(selEl.value!==spVal&&(activeSpy||ownedPts.some(o=>o.i===spIdx)))selEl.value=spVal
  const hasRally=activeSpy?!!activeSpy.rally:!!currState.rallies?.[spIdx]
  $('setRally').classList.toggle('gold',placeMode==='rally')
  $('setRally').innerHTML=`${icon('flag')}${placeMode==='rally'?'Click map':(hasRally?'Move rally':'Rally')}`
  $('clearRally').hidden=!hasRally

  // Production panel (TA streaming: render active loadout buttons, queue anytime within dynamic sector-scaled unit cap)
  renderProductionButtons(currState.loadout)
  const unitLimit=currState.unitLimit??LIMIT
  const mobileCapHit=mobiles.length+queuedMobile>=unitLimit
  const queueCapHit=currState.queue.length>=ECON.maxQueue
  const countEl=$('count')
  countEl.textContent=`${mobiles.length+queuedMobile}/${unitLimit} units · ${guns.length+queuedGuns}/${GUN_LIMIT} guns · ${activeLines}/${cap} lines`
  countEl.classList.toggle('cap-warn',mobileCapHit||queueCapHit)
  const capNote=$('prodCapNote')
  if(mobileCapHit){
    capNote.hidden=false
    capNote.textContent=`Army cap reached (${unitLimit}/${unitLimit}) — capture command & control points (+${ECON.sectorUnitCap} cap each) or send units into battle.`
  }else if(queueCapHit){
    capNote.hidden=false
    capNote.textContent=`Build queue full (${ECON.maxQueue}/${ECON.maxQueue}) — wait for a line or click a queued icon to cancel.`
  }else{
    capNote.hidden=true
  }
  for(const btn of $('builds').querySelectorAll('[data-build]')){
    const kind=btn.dataset.build
    const spec=TYPES[kind]
    const fixed=!!spec?.fixed
    const kindCount=myUnits.filter(u=>u.kind===kind).length+currState.queue.filter(q=>q.kind===kind).length
    const atTypeCap=!!spec?.maxCount&&kindCount>=spec.maxCount
    const atCap=atTypeCap||(fixed?(guns.length+queuedGuns>=GUN_LIMIT):mobileCapHit)
    btn.disabled=mySide.out||queueCapHit||atCap
    btn.classList.toggle('gold',placeMode==='gun'&&fixed)
    if(spec?.maxCount){
      const sub=btn.querySelector('small')
      if(sub)sub.textContent=`${kindCount}/${spec.maxCount} · ${spec.seconds}s`
    }
  }

  // Queue buttons with live build progress bars (synced in both Factory panel & persistent top-left strip)
  const qEl=$('queue')
  const topQEl=$('topQueue')
  const qKey=currState.queue.map(q=>`${q.kind}:${Math.round((q.spent/q.cost)*100)}:${Math.ceil(q.left)}:${q.active?1:0}`).join('|')+'|'+Math.round(eff*100)
  if(qEl.dataset.key!==qKey){
    qEl.dataset.key=qKey
    const itemsHtml=currState.queue.map((q,i)=>{
      const pctDone=clamp(Math.round((q.spent/q.cost)*100),0,100)
      const cls=q.active?(stalled?'active stalled':'active'):'waiting'
      const tag=q.active?`${Math.ceil(q.left)}s`:'Wait'
      return `<button type="button" class="${cls}" style="--p:${pctDone}%" data-cancel="${i}" title="Click to cancel ${TYPES[q.kind].name} (${pctDone}% built, -${q.drain}/s)">${vehicle(q.kind)}<span>${tag}</span></button>`
    }).join('')
    qEl.innerHTML=itemsHtml
    topQEl.innerHTML=itemsHtml
  }

  if($('info').open)renderInfoModal()

  // Erdőkertes barrage button
  const strike=$('strike')
  if(team===1&&!mySide.out){
    strike.hidden=false
    const cd=Math.ceil(currState.barrage)
    strike.disabled=cd>0
    strike.classList.toggle('gold',placeMode==='barrage')
    strike.innerHTML=cd>0
      ?`${icon('clock')}Barrage ${cd}s`
      :`${icon('aim')}${placeMode==='barrage'?'Click target on map':'Artillery barrage'} <kbd>B</kbd>`
  }else{
    strike.hidden=true
  }

  const placingMark=markKindOf(placeMode)
  $('marks').hidden=!!mySide.out
  for(const btn of $('marks').querySelectorAll('[data-mark]')){
    btn.classList.toggle('gold',placeMode==='mark-'+btn.dataset.mark)
    btn.disabled=!!mySide.out
  }

  // Bottom contextual hint
  $('hint').textContent=mySide.out
    ?'Defeated · Click or double-click any tank, or press Tab to observe remaining armies (read-only)'
    :placeMode==='gun'
      ?'Click inside a green build zone to place Gun bunker · Right-click or Esc to cancel'
      :placeMode==='barrage'
        ?'Click anywhere on the map to call artillery barrage · Right-click or Esc to cancel'
        :placeMode==='rally'
          ?'Click anywhere on the map to set the rally station for this spawn point · Right-click or Esc to cancel'
          :placingMark
            ?`Click the map to place a ${MARK_LABEL[placingMark].toLowerCase()} marker for allies · Right-click or Esc to cancel`
            :selSpies.length>0
              ?'Press X to disguise as a village house (1800m vision & covert spawn) · Right-click to move · Tab to drive'
              :selUnits.length>0
                ?'Right-click to move or attack · H to hold · Tab to drive · Double-click a tank to take the wheel'
                :'Click a controlled point to produce there · 1/2/3 to mark for allies · R or right-click to set rally · Click/drag tanks · A for all'

  // Driver / Observer 3D HUD
  const active3D=currState.driving??(mySide.out?spectateId:null)
  if(active3D!=null){
    const u=currState.units.find(v=>v.id===active3D)
    const observing=currState.driving==null&&spectateId!=null
    const flying=!!currState.flying&&!observing
    const myDrone=flying?(currState.drones||[]).find(d=>d.team===team):null
    if(u){
      const kmh=Math.round(Math.abs(u.speed)*3.6)
      const isHeli=!!TYPES[u.kind]?.air
      const isGlider=!!TYPES[u.kind]?.glider
      const isSpy=!!TYPES[u.kind]?.spy
      const altTxt=isHeli?` · Alt ${Math.round(u.alt||18)}m`:isGlider&&(u.alt||0)>0.8?` · Flutter ${Math.round(u.alt)}m`:''
      const weapTxt=isSpy
        ?(u.spy?(u.detected?'COVER BLOWN! · Press X to unpack':`Disguised · ${u.sight||1800}m vision · X Unpack`):`Spy Dart ${u.reload>0?`${u.reload.toFixed(1)}s`:'Ready'} · X Spy House`)
        :isHeli
          ?`MG ${u.reload>0?`${u.reload.toFixed(1)}s`:'Ready'} · Missiles ${(u.altReload||0)>0?`${u.altReload.toFixed(1)}s`:'Ready'}`
          :isGlider
            ?`Bazooka ${u.reload>0?`${u.reload.toFixed(1)}s`:'Ready'} · Fire Breath Ready`
            :(u.reload>0?`Reload ${u.reload.toFixed(1)}s`:'Cannon ready')
      $('driver').innerHTML=observing
        ?`${shield(u.team)}<div class="copy"><h2>OBSERVER · ${BASES[u.team].name} ${TYPES[u.kind].name}</h2><small>${kmh} km/h${altTxt} · Read-only</small>${vitalBars(u)}</div>`
        :flying&&myDrone
          ?`${shield(team)}<div class="copy"><h2>KAMIKAZE DRONE</h2><small>Alt ${Math.max(4,Math.round(myDrone.y-height(myDrone.x,myDrone.z)))}m · ${Math.max(0,myDrone.left??0).toFixed(1)}s left</small>${vitalBars(u)}</div>`
          :`${shield(team)}<div class="copy"><h2>${u.spy?`${TYPES[u.kind].name} · SPY HOUSE`:TYPES[u.kind].name}</h2><small>${u.spy?'':`${kmh} km/h${altTxt} · `}${weapTxt}</small>${vitalBars(u)}</div>`
      if(!observing){
        const bombs=currState.bombs??0
        const bombCd=currState.bombCooldown??0
        const droneAmmo=currState.droneAmmo??0
        const bombNote=bombCd>0?`<span class="cd">${Math.ceil(bombCd)}s</span>`:''
        const droneNote=flying&&myDrone?`<span class="live">${Math.max(0,myDrone.left??0).toFixed(1)}s</span>`:''
        $('arsenal').innerHTML=
          `<span class="item${bombs===0?' empty':''}"><i class="dot bomb"></i>Bombs ${bombs}/${BOMB.cap} <kbd>F</kbd>${bombNote}</span>`+
          `<span class="item${droneAmmo===0&&!flying?' empty':''}"><i class="dot drone"></i>Drones ${droneAmmo}/${DRONE.cap} <kbd>G</kbd>${droneNote}</span>`
        if(flying&&myDrone){
          $('droneReticle').querySelector('small').textContent=`${Math.max(0,myDrone.left??0).toFixed(1)}s`
        }else{
          const retSmall=$('reticle').querySelector('small')
          retSmall.textContent=isHeli
            ?((u.altReload||0)>0?`MISSILES ${u.altReload.toFixed(1)}s`:'MG + MISSILES')
            :isGlider
              ?(u.reload>0?`BAZOOKA ${u.reload.toFixed(1)}s · FIRE`:'BAZOOKA + FIRE')
              :(u.reload>0?`${u.reload.toFixed(1)}s`:(zoomScope?'SCOPE':'READY'))
          $('reticle').style.transform=zoomScope?'translate(-50%,-50%) scale(1.45)':'translate(-50%,-50%)'
        }
      }
    }
  }
}

// Render dynamic dotted ballistic drop line ending at the EXACT projected 3D bullet landing point.
// Hidden when aiming level/close (bullet lands inside the reticle); extends subtly for longer shots.
function renderBallistics(impact){
  const svg=$('ballistics')
  if(!svg)return
  if(!impact||currState?.driving==null||currState?.flying){
    if(svg.innerHTML)svg.innerHTML=''
    return
  }
  const cx=window.innerWidth/2,cy=window.innerHeight/2
  const dx=impact.x-cx,dy=impact.y-cy
  // Keep clean: hide when impact is inside/at the main reticle rim or too far down into own tank hull
  const rim=zoomScope?38:28
  const maxDown=zoomScope?window.innerHeight*0.42:window.innerHeight*0.24
  if(dy<=rim||dy>maxDown||Math.abs(dx)>180){
    if(svg.innerHTML)svg.innerHTML=''
    return
  }
  const len=Math.hypot(dx,dy)
  const sx=dx*(rim/len),sy=dy*(rim/len)
  const key=`${Math.round(dx)}:${Math.round(dy)}:${impact.dist}`
  if(svg.dataset.key===key)return
  svg.dataset.key=key
  svg.innerHTML=`
    <line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${dx.toFixed(1)}" y2="${dy.toFixed(1)}" stroke="#fff6cf" stroke-opacity="0.72" stroke-width="1.5" stroke-dasharray="2.5 5" stroke-linecap="round"/>
    <circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="3.4" fill="none" stroke="#ffe885" stroke-width="1.6"/>
    <circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="1.4" fill="#fffbe0"/>
    <text x="${(dx+9).toFixed(1)}" y="${(dy+3.5).toFixed(1)}" fill="#fff6d6" fill-opacity="0.9" font-family="Barlow, sans-serif" font-size="11" font-weight="700">${impact.dist}m</text>
  `
}

// Render detailed Logistics & Intel info pages
function renderInfoModal(){
  if(!currState||!seat)return
  const team=seat.team
  const storage=currState.storage||ECON.baseStorage
  const income=currState.income??0
  const demand=currState.demand??0
  const eff=currState.efficiency??1
  const cap=currState.capacity??ECON.baseCapacity[team]
  const unitLimit=currState.unitLimit??LIMIT
  const timerEl=$('infoTimer')
  if(timerEl)timerEl.innerHTML=`${icon('clock')}${fmtTime(currState.time)}${currState.paused?' · Paused':''}`
  const net=income-demand
  const pct=clamp((currState.supply/storage)*100,0,100)
  const eta=net<-0.5
    ?(currState.supply>0?`Empty in ${Math.ceil(currState.supply/-net)}s`:'Reserves depleted — slowed')
    :net>0.5
      ?(currState.supply<storage?`Full in ${Math.ceil((storage-currState.supply)/net)}s`:'Reserves full')
      :'Balanced flow'

  // Tab 1: Economy breakdown
  const ownedSectors=currState.points.filter(p=>!p.base&&p.owner===team)
  const extraFactories=currState.points.filter((p,i)=>p.base&&i!==team&&p.owner===team)
  const neutralSectors=currState.points.filter(p=>!p.base&&p.owner===-1)
  const incomeRows=[
    `<tr><td>${BASES[team].name} Factory (Home)</td><td class="num">+${ECON.baseIncome[team]}/s</td><td class="num">+${ECON.baseStorage}</td><td class="num">${ECON.baseCapacity[team]} lines</td><td class="num">${ECON.baseUnitCap} units</td></tr>`,
    ...ownedSectors.map(p=>`<tr><td>${p.name} (Sector)</td><td class="num">+${ECON.sectorIncome}/s</td><td class="num">+${ECON.sectorStorage}</td><td class="num">+${ECON.sectorCapacity} line</td><td class="num">+${ECON.sectorUnitCap} units</td></tr>`),
    ...extraFactories.map(p=>`<tr><td>${p.name} (Captured Factory)</td><td class="num">+${ECON.factoryIncome}/s</td><td class="num">+${ECON.factoryStorage}</td><td class="num">+${ECON.factoryCapacity} lines</td><td class="num">+${ECON.factoryUnitCap} units</td></tr>`)
  ].join('')

  const queueRows=currState.queue.length
    ?currState.queue.map(q=>{
      const done=Math.round((q.spent/q.cost)*100)
      const status=q.active
        ?(eff<0.99?`<span class="pill warn">Slowed (${Math.round(eff*100)}%)</span>`:`<span class="pill good">Building · ${Math.ceil(q.left)}s</span>`)
        :`<span class="pill neutral">Queued</span>`
      return `<tr><td>${TYPES[q.kind].name}</td><td class="num">${q.active?`-${q.drain}/s`:'0/s'}</td><td class="num">${done}% (${q.spent}/${q.cost})</td><td>${status}</td></tr>`
    }).join('')
    :`<tr><td colspan="4" style="color:var(--dim)">No active production. Queue units from the Production panel — builds stream continuously against your income.</td></tr>`

  $('infoEcon').innerHTML=`
    <div class="stat-grid">
      <div class="stat-card"><small>Reserves</small><strong>${currState.supply.toLocaleString()} / ${storage.toLocaleString()}</strong><span>${eta}</span></div>
      <div class="stat-card"><small>Net Flow</small><strong style="color:${eff<0.99?'#ff7864':net<0?'#f4b860':'#7ee29a'}">${net>=0?'+':''}${Math.round(net)}/s</strong><span>+${Math.round(income)}/s in · -${Math.round(demand)}/s draw</span></div>
      <div class="stat-card"><small>Build Efficiency</small><strong style="color:${eff<0.99?'#ff7864':'#7ee29a'}">${Math.round(eff*100)}%</strong><span>${Math.min(cap,currState.queue.length)}/${cap} lines · ${unitLimit} unit cap</span></div>
    </div>
    <div class="bar-track${eff<0.99?' stall':pct<25?' low':''}" style="height:10px"><i style="width:${pct.toFixed(1)}%"></i></div>
    <table class="info-table">
      <thead><tr><th>Supply Source</th><th class="num">Income</th><th class="num">Storage</th><th class="num">Lines</th><th class="num">Unit Cap</th></tr></thead>
      <tbody>${incomeRows}</tbody>
    </table>
    <table class="info-table">
      <thead><tr><th>Active &amp; Queued Production</th><th class="num">Draw</th><th class="num">Progress</th><th>Status</th></tr></thead>
      <tbody>${queueRows}</tbody>
    </table>
    <p style="font-size:12.5px;color:var(--dim);margin:0">${neutralSectors.length?`${neutralSectors.length} neutral white command &amp; control ${neutralSectors.length===1?'point':'points'} available (${neutralSectors.map(p=>p.name).join(', ')}) — each adds +${ECON.sectorUnitCap} unit cap, +${ECON.sectorIncome}/s, +${ECON.sectorStorage} storage, and +${ECON.sectorCapacity} build line (Spy Houses do not add unit cap).`:'All command & control points are currently claimed.'}</p>
  `

  // Tab 1b: Live Battle Statistics
  $('infoStats').innerHTML=buildBattleStatsHTML(false)

  // Tab 2: Unit specs table (marks active army loadout vehicles)
  const activeDeck=new Set(currState.loadout||DEFAULT_LOADOUT)
  $('infoUnits').innerHTML=`
    <table class="info-table">
      <thead><tr><th>Unit</th><th class="num">Draw</th><th class="num">Total</th><th class="num">Time</th><th class="num">HP</th><th class="num">Shield</th><th class="num">Speed</th><th class="num">Range</th><th class="num">Sight</th><th class="num">Weapons</th></tr></thead>
      <tbody>
        ${VEHICLE_ORDER.map(k=>{const t=TYPES[k];const weap=t.flameDamage?`${t.damage} Bzk + Fire`:t.altDamage?`${t.damage}/${t.reload}s + ${t.altDamage} Rkt`:`${t.damage} / ${t.reload}s`;return `<tr>
          <td><strong>${t.name}</strong>${activeDeck.has(k)?' <span class="pill good">Deck</span>':''}</td>
          <td class="num">-${t.drain}/s</td>
          <td class="num">${t.cost}</td>
          <td class="num">${t.seconds}s</td>
          <td class="num">${t.hp}</td>
          <td class="num">${t.shield||'—'}</td>
          <td class="num">${t.speed?`${t.speed} m/s${t.air?' (Air)':t.glider?' (Glide)':''}`:'Fixed'}</td>
          <td class="num">${Math.max(t.range,t.altRange||0)}m</td>
          <td class="num">${t.spySight?`${t.sight}/${t.spySight}m`:`${t.sight}m`}</td>
          <td class="num">${weap}</td>
        </tr>`}).join('')}
      </tbody>
    </table>
    <p style="font-size:12.5px;color:var(--dim);margin:0">Paved roads boost ground vehicle speed (+20% main roads, +13% tertiary, +7% streets). Gunship helicopters fly over water and rooftops with twin weapon systems, while ground vehicles capture points. Canceling a build refunds 50% of invested supply.</p>
  `

  // Tab 3: Villages & Map Points
  const villageRows=BASES.map((b,i)=>{
    const s=currState.sides[i]
    const sectors=currState.points.filter(p=>!p.base&&p.owner===i).length
    const rel=i===team?' (You)':isAllied(currState,team,i)?' (Ally)':' (Enemy)'
    const pill=s.out?`<span class="pill warn">${s.reason||'Eliminated'}</span>`:`<span class="pill good">Standing</span>`
    return `<tr><td><strong>${b.name}</strong>${rel}</td><td>${BONUS[i]}</td><td class="num">${sectors}</td><td>${pill}</td></tr>`
  }).join('')

  const pointRows=currState.points.map(p=>{
    const owner=p.owner>=0?BASES[p.owner].name:'Neutral (White)'
    const yieldTxt=p.base?`Factory (+${ECON.factoryUnitCap} cap · +${ECON.factoryIncome}/s if captured)`:`+${ECON.sectorUnitCap} unit cap · +${ECON.sectorIncome}/s · +${ECON.sectorStorage} store · +1 line`
    const elev=Math.round(height(p.x,p.z))
    return `<tr><td>${p.name}</td><td>${p.owner>=0?owner:`<span class="pill neutral">${owner}</span>`}</td><td class="num">${elev}m</td><td>${yieldTxt}</td></tr>`
  }).join('')

  $('infoMap').innerHTML=`
    <table class="info-table">
      <thead><tr><th>Village</th><th>Specialty</th><th class="num">Sectors</th><th>Status</th></tr></thead>
      <tbody>${villageRows}</tbody>
    </table>
    <table class="info-table">
      <thead><tr><th>Map Point</th><th>Control</th><th class="num">Elev</th><th>Resource Value</th></tr></thead>
      <tbody>${pointRows}</tbody>
    </table>
  `
}

// Interpolate snapshots between 10Hz ticks
function buildInterpolatedState(now){
  if(!currState)return null
  if(currState.paused||!prevState||prevState===currState)return currState
  const alpha=clamp((now-stateAt)/100,0,1)
  const prevById=new Map(prevState.units.map(u=>[u.id,u]))
  const units=currState.units.map(u=>{
    const p=prevById.get(u.id)
    if(!p)return u
    return {
      ...u,
      x:p.x+(u.x-p.x)*alpha,
      z:p.z+(u.z-p.z)*alpha,
      yaw:lerpAngle(p.yaw,u.yaw,alpha),
      turret:lerpAngle(p.turret,u.turret,alpha),
      ...(u.alt!=null&&p.alt!=null?{alt:p.alt+(u.alt-p.alt)*alpha}:{})
    }
  })
  const prevDroneByTeam=new Map((prevState.drones||[]).map(d=>[d.team,d]))
  const drones=(currState.drones||[]).map(d=>{
    const p=prevDroneByTeam.get(d.team)
    if(!p)return d
    return {
      ...d,
      x:p.x+(d.x-p.x)*alpha,
      y:p.y+(d.y-p.y)*alpha,
      z:p.z+(d.z-p.z)*alpha,
      yaw:lerpAngle(p.yaw,d.yaw,alpha),
      pitch:p.pitch+(d.pitch-p.pitch)*alpha,
      ...(d.left!=null&&p.left!=null?{left:p.left+(d.left-p.left)*alpha}:{})
    }
  })
  return {
    ...currState,
    time:prevState.time+(currState.time-prevState.time)*alpha,
    units,
    drones
  }
}

function renderDriveLabels(labels,state){
  const container=$('labels')
  let idx=0
  for(const item of labels){
    let span=labelPool[idx]
    if(!span){
      span=document.createElement('span')
      labelPool.push(span)
      container.appendChild(span)
    }
    let text='',color='#e5c27b'
    if(typeof item.id==='string'&&item.id.startsWith('p')){
      const p=state.points[Number(item.id.slice(1))]
      if(!p)continue
      text=`${p.name} · ${Math.round(item.distance)}m`
      color=p.owner>=0?TEAM_COLOR[p.owner]:'#e5c27b'
    }else if(typeof item.id==='string'&&item.id.startsWith('k')){
      const tok=(state.pickups||[]).find(t=>t.id===Number(item.id.slice(1)))
      if(!tok)continue
      text=`${tok.kind==='bomb'?'BOMB':'DRONE'} · ${Math.round(item.distance)}m`
      color=tok.kind==='bomb'?'#ffae2b':'#47ddff'
    }else if(typeof item.id==='string'&&item.id.startsWith('m')){
      const mark=(state.markers||[]).find(t=>t.id===Number(item.id.slice(1)))
      if(!mark)continue
      text=`${MARK_LABEL[mark.kind]||'MARK'} · ${Math.round(item.distance)}m`
      color=MARK_COLOR[mark.kind]||'#e5c27b'
    }else{
      const u=state.units.find(v=>v.id===item.id)
      if(!u||u.disguised)continue
      const hpPct=Math.round((u.hp/u.maxHp)*100)
      const allyTag=seat&&u.team!==seat.team&&isAllied(state,seat.team,u.team)?'Ally · ':''
      const nameTag=u.spy?(u.detected?'Spy House (Spotted!)':'Spy House'):SHORT_NAME[u.kind]
      text=`${allyTag}${nameTag} · ${Math.round(item.distance)}m${hpPct<100?` (${hpPct}%)`:''}`
      color=u.spy&&u.detected?'#ff5a45':TEAM_COLOR[u.team]
    }
    span.hidden=false
    span.textContent=text
    span.style.setProperty('--c',color)
    span.style.left=`${Math.round(item.x)}px`
    span.style.top=`${Math.round(item.y)}px`
    idx++
  }
  for(let i=idx;i<labelPool.length;i++)labelPool[i].hidden=true
}

function renderDamagePopups(popups){
  const container=$('hitNumbers')
  if(!container)return
  let idx=0
  for(const item of popups||[]){
    let node=damagePool[idx]
    if(!node){
      node=document.createElement('div')
      node.className='dmg-pop'
      damagePool.push(node)
      container.appendChild(node)
    }
    const {ev,age,x,y}=item
    const t=clamp(age/1.1,0,1)
    const rise=age*58
    const jitter=((ev.id*37)%35)-17
    const popScale=age<0.14?0.75+0.42*(age/0.14):1.17-0.22*clamp((age-0.14)/0.96,0,1)
    const opacity=t<0.65?1:clamp(1-(t-0.65)/0.35,0,1)
    let cls='dmg-pop '
    let html=''
    if(ev.building){
      cls+='bldg'
      html=ev.killed?`${ev.total}<small>DEMOLISHED!</small>`:`-${ev.total}`
    }else if(ev.killed){
      cls+='elim'
      html=`${ev.total}<small>ELIMINATED!</small>`
    }else if(ev.brokeShield){
      cls+='shield'
      html=`${ev.total}<small>SHIELD BREAK!</small>`
    }else if(ev.shieldDmg>0&&ev.hpDmg===0){
      cls+='shield'
      html=`${ev.shieldDmg}`
    }else if(ev.shieldDmg>0&&ev.hpDmg>0){
      cls+=ev.crit?'crit':'hull'
      html=`<span style="color:#66dcff">${ev.shieldDmg}</span> + ${ev.hpDmg}`
    }else if(ev.crit){
      cls+='crit'
      html=`${ev.total}!`
    }else{
      cls+='hull'
      html=`${ev.total}`
    }
    node.hidden=false
    node.className=cls
    node.innerHTML=html
    node.style.opacity=opacity.toFixed(2)
    node.style.transform=`translate(-50%,-100%) translate3d(${Math.round(x+jitter)}px,${Math.round(y-rise)}px,0) scale(${popScale.toFixed(2)})`
    idx++
  }
  for(let i=idx;i<damagePool.length;i++)damagePool[i].hidden=true
}

function sendDriveInput(force=false){
  if(!currState||currState.driving==null||currState.paused)return
  const now=performance.now()
  if(!force&&now-lastInputAt<48)return
  lastInputAt=now
  const throttle=(keys.has('KeyW')||keys.has('ArrowUp')?1:0)-(keys.has('KeyS')||keys.has('ArrowDown')?1:0)
  if(currState.flying){
    const strafe=(keys.has('KeyD')||keys.has('ArrowRight')?1:0)-(keys.has('KeyA')||keys.has('ArrowLeft')?1:0)
    fireQueued=false
    altFireQueued=false
    send({type:'droneInput',aim:aimYaw,pitch,throttle,strafe})
    return
  }
  const u=drivenUnit()
  const isFlyer=!!(u&&(TYPES[u.kind]?.air||TYPES[u.kind]?.glider))
  const hasAlt=!!(u&&(TYPES[u.kind]?.altDamage||TYPES[u.kind]?.flameDamage))
  const turn=(keys.has('KeyA')||keys.has('ArrowLeft')?1:0)-(keys.has('KeyD')||keys.has('ArrowRight')?1:0)
  const strafe=isFlyer?(keys.has('KeyD')||keys.has('ArrowRight')?1:0)-(keys.has('KeyA')||keys.has('ArrowLeft')?1:0):0
  const climb=isFlyer?(keys.has('KeyE')?1:0)-(keys.has('KeyC')?1:0):0
  const fire=fireQueued||mouseDownWorld||keys.has('Space')
  const altFire=hasAlt&&(altFireQueued||rightMouseWorld||keys.has('KeyQ'))
  fireQueued=false
  altFireQueued=false
  send({type:'input',aim:aimYaw,pitch,turn,throttle,strafe,climb,fire,altFire})
}

function startSpectate(id){
  if(!currState||!seat||!currState.sides[seat.team]?.out)return
  const mobiles=currState.units.filter(u=>u.kind!=='gun')
  if(!mobiles.length)return
  const chosen=id!=null?mobiles.find(u=>u.id===id)
    :(mobiles.find(u=>selected.has(u.id))||mobiles[0])
  if(!chosen)return
  spectateId=chosen.id
  requestLock()
  ensureDrive().catch(()=>{})
  syncModeVisibility()
  updateHUD()
}

function nextSpectate(){
  if(!currState||!seat||!currState.sides[seat.team]?.out)return
  const mobiles=currState.units.filter(u=>u.kind!=='gun')
  if(!mobiles.length)return
  const idx=mobiles.findIndex(u=>u.id===spectateId)
  const next=mobiles[(idx+1)%mobiles.length]
  spectateId=next.id
  syncModeVisibility()
  updateHUD()
}

function stopSpectate(){
  if(spectateId!=null){
    spectateId=null
    syncModeVisibility()
    updateHUD()
  }
}

function triggerDriveUnit(id){
  if(!currState||!seat)return
  if(currState.sides[seat.team]?.out){startSpectate(id);return}
  const targetId=id??currState.units.find(u=>u.team===seat.team&&u.kind!=='gun'&&(selected.size===0||selected.has(u.id)))?.id
  if(targetId==null)return
  placeMode=null
  requestLock()
  ensureDrive().catch(()=>{})
  send({type:'drive',id:targetId})
}

function exitDrive(){
  releaseLock()
  if(currState?.driving!=null){
    send({type:'drive',id:null})
  }else if(spectateId!=null){
    stopSpectate()
  }
}

// Main animation loop
function frame(now){
  requestAnimationFrame(frame)
  interpState=buildInterpolatedState(now)

  const active3D=interpState?(interpState.driving??(seat&&interpState.sides[seat.team]?.out?spectateId:null)):null
  if(screen==='battle'&&interpState&&active3D!=null){
    if(interpState.driving!=null)sendDriveInput(false)
    if(drive){
      const labels=drive.render(interpState,active3D,aimYaw,pitch,zoomScope,seat?.team??null)
      renderDriveLabels(labels,interpState)
      renderDamagePopups(drive.lastDamagePopups)
      renderBallistics(interpState.driving!=null&&!interpState.flying?drive.lastImpact:null)
    }
    map.renderRadar(radarCanvas,interpState,seat.team,active3D,aimYaw)
  }else{
    map.render({
      state:screen==='battle'?interpState:null,
      myTeam:seat?.team??0,
      selectedTeam,
      selected,
      mode:placeMode,
      now
    })
  }
}

// Copy invitation link with modern Clipboard API + non-HTTPS LAN fallback
function legacyCopy(text){
  const prev=document.activeElement
  const area=Object.assign(document.createElement('textarea'),{value:text})
  area.setAttribute('readonly','')
  area.style.cssText='position:fixed;inset-block-start:0;opacity:0'
  document.body.append(area)
  area.select()
  try{return document.execCommand('copy')}
  finally{
    area.remove()
    prev?.focus?.({preventScroll:true})
  }
}

async function copyInvite(){
  const text=$('invite').value
  if(!text)return
  let ok=false
  try{
    if(navigator.clipboard?.writeText){
      await navigator.clipboard.writeText(text)
      ok=true
    }else{
      ok=legacyCopy(text)
    }
  }catch{
    ok=legacyCopy(text)
  }
  const btn=$('copy')
  if(ok){
    btn.innerHTML=icon('check')
    toast('Invitation link copied')
    clearTimeout(copyTimer)
    copyTimer=setTimeout(()=>{btn.innerHTML=icon('copy')},2000)
  }else{
    toast('Could not copy link — select and copy manually')
  }
}

// Wire up UI events
$('villages').addEventListener('click',e=>{
  const btn=e.target.closest('[data-team]')
  if(!btn||btn.disabled)return
  selectedTeam=Number(btn.dataset.team)
  renderVillages()
})

$('modePick').addEventListener('click',e=>{
  const btn=e.target.closest('[data-mode]')
  if(!btn)return
  homeMode=btn.dataset.mode
  for(const b of $('modePick').querySelectorAll('[data-mode]')){
    b.classList.toggle('active',b.dataset.mode===homeMode)
  }
  renderCoopPicker()
})

$('coopEnemy').addEventListener('change',e=>{
  homeSoloEnemy=Number(e.target.value)
})

$('lobbyMode').addEventListener('click',e=>{
  const btn=e.target.closest('[data-mode]')
  if(!btn||btn.disabled||!seat||seat.team!==seat.host)return
  const mode=btn.dataset.mode==='coop'?'coop':'ffa'
  const nextGroups=mode==='coop'?defaultCoopGroups(seat.team,lobbySeats):[0,1,2]
  send({type:'mode',mode,groups:nextGroups})
})

$('roster').addEventListener('click',e=>{
  const btn=e.target.closest('[data-solo]')
  if(!btn||btn.disabled||!seat||seat.team!==seat.host)return
  const clicked=Number(btn.dataset.solo)
  const curSolo=soloIndexInGroups(lobbyGroups)
  let nextSolo=clicked
  if(clicked===curSolo){
    const bot=[0,1,2].find(i=>i!==clicked&&!lobbySeats[i])
    nextSolo=bot??((clicked+1)%3)
  }
  send({type:'mode',groups:groupsWithSolo(nextSolo)})
})

$('homeArmory').addEventListener('click',()=>{sfx.unlock();openArmory('home')})
$('lobbyArmory').addEventListener('click',()=>{sfx.unlock();openArmory('lobby')})

$('armoryFilters').addEventListener('click',e=>{
  const btn=e.target.closest('[data-cat]')
  if(!btn)return
  armoryCategory=btn.dataset.cat
  renderArmory()
})

for(const btn of document.querySelectorAll('[data-preset]')){
  btn.addEventListener('click',()=>{
    playerLoadout=btn.dataset.preset==='air'?[...RECOMMENDED_LOADOUT]:[...DEFAULT_LOADOUT]
    saveLoadout(playerLoadout)
    renderArmory()
    renderArmorySummaries()
  })
}

$('deckSlots').addEventListener('click',e=>{
  const btn=e.target.closest('[data-remove]')
  if(!btn)return
  playerLoadout=playerLoadout.filter(k=>k!==btn.dataset.remove)
  saveLoadout(playerLoadout)
  renderArmory()
  renderArmorySummaries()
})

$('armoryGrid').addEventListener('change',e=>{
  const cb=e.target.closest('.unit-check')
  if(!cb)return
  const kind=cb.value
  if(cb.checked){
    if(!playerLoadout.includes(kind)&&playerLoadout.length<LOADOUT_SLOTS){
      playerLoadout=[...playerLoadout,kind]
    }
  }else{
    playerLoadout=playerLoadout.filter(k=>k!==kind)
  }
  saveLoadout(playerLoadout)
  renderArmory()
  renderArmorySummaries()
})

$('armoryBack').addEventListener('click',()=>{
  screen=armoryReturn==='lobby'&&seat?'lobby':'home'
  updateHomeView()
})

$('armoryConfirm').addEventListener('click',()=>{
  sfx.unlock()
  if(!validLoadout(playerLoadout))return
  saveLoadout(playerLoadout)
  if(armoryReturn==='solo'){
    const groups=homeMode==='coop'?groupsWithSolo(homeSoloEnemy):[0,1,2]
    send({type:'create',team:selectedTeam,solo:true,groups,loadout:playerLoadout})
  }else if(armoryReturn==='lobby'&&seat){
    send({type:'loadout',loadout:playerLoadout})
    screen='lobby'
    updateHomeView()
  }else{
    screen='home'
    updateHomeView()
  }
})

$('solo').addEventListener('click',()=>{
  sfx.unlock()
  openArmory('solo')
})

$('create').addEventListener('click',()=>{
  sfx.unlock()
  const groups=homeMode==='coop'?groupsWithSolo(homeSoloEnemy):[0,1,2]
  send({type:'create',team:selectedTeam,solo:false,groups,loadout:playerLoadout})
})

$('join').addEventListener('click',()=>{
  sfx.unlock()
  screen='enter'
  updateHomeView()
  $('code').value=''
  $('code').focus()
})

$('enter').addEventListener('submit',e=>{
  e.preventDefault()
  const code=$('code').value.trim().toUpperCase()
  if(code.length<4)return toast('Enter a 6-character room code')
  send({type:'inspect',code})
})

for(const backBtn of document.querySelectorAll('.back')){
  backBtn.addEventListener('click',()=>{
    inspectInfo=null
    if(location.search)history.replaceState(null,'',location.pathname)
    screen='home'
    updateHomeView()
  })
}

$('claim').addEventListener('click',()=>{
  sfx.unlock()
  if(!inspectInfo)return
  send({type:'join',code:inspectInfo.code,team:selectedTeam,loadout:playerLoadout})
})

$('copy').addEventListener('click',copyInvite)
$('start').addEventListener('click',()=>{sfx.unlock();send({type:'start'})})
$('leave').addEventListener('click',()=>resetToHome(true))

function enableLightDismiss(dlg){
  if('closedBy' in HTMLDialogElement.prototype)return
  dlg.addEventListener('click',e=>{
    if(e.target!==dlg)return
    const r=dlg.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close()
  })
}

$('guide').addEventListener('click',()=>{
  releaseLock()
  $('quit').hidden=!seat
  $('manual').showModal()
})
$('pauseBtn').addEventListener('click',()=>{
  if(screen!=='battle'||!currState||currState.winner!==null)return
  send({type:'pause'})
})
$('resumeBtn').addEventListener('click',()=>{
  if(screen!=='battle'||!currState?.paused)return
  send({type:'pause',paused:false})
})
$('pauseStats').addEventListener('click',()=>openInfoModal('tab-stats'))
$('pauseGuide').addEventListener('click',()=>$('guide').click())
$('pauseQuit').addEventListener('click',()=>resetToHome(true))
$('deathCard').addEventListener('click',e=>{
  const btn=e.target.closest('[data-death]')
  if(!btn)return
  const act=btn.dataset.death
  $('deathCard').hidden=true
  clearTimeout(deathCardTimer)
  if(act==='drive')triggerDriveUnit(null)
  else if(act==='stats')openInfoModal('tab-stats')
})
$('manual').querySelector('.dismiss').addEventListener('click',()=>$('manual').close())
enableLightDismiss($('manual'))

function openInfoModal(tabId=null){
  if(!currState||!seat)return
  releaseLock()
  if(tabId){
    const tab=$(tabId)
    if(tab)selectInfoTab(tab)
  }
  renderInfoModal()
  if(!$('info').open)$('info').showModal()
}
$('econ').addEventListener('click',()=>openInfoModal('tab-econ'))
$('econBtn').addEventListener('click',()=>openInfoModal('tab-econ'))
$('statsBtn').addEventListener('click',()=>openInfoModal('tab-stats'))
$('info').querySelector('.dismiss').addEventListener('click',()=>$('info').close())
enableLightDismiss($('info'))

// Accessible tabs inside #info modal (selection follows focus + click + arrow keys)
const infoTabs=[...$('info').querySelectorAll('[role="tab"]')]
const infoPanels=[...$('info').querySelectorAll('[role="tabpanel"]')]
function selectInfoTab(tab){
  for(let i=0;i<infoTabs.length;i++){
    const active=infoTabs[i]===tab
    infoTabs[i].setAttribute('aria-selected',String(active))
    infoTabs[i].toggleAttribute('focusgroupstart',active)
    infoPanels[i].hidden=!active
    if(active)infoPanels[i].setAttribute('tabindex','0')
    else infoPanels[i].removeAttribute('tabindex')
  }
}
for(const tab of infoTabs){
  tab.addEventListener('click',()=>selectInfoTab(tab))
  tab.addEventListener('keydown',e=>{
    const idx=infoTabs.indexOf(tab)
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault()
      const next=infoTabs[(idx+(e.key==='ArrowRight'?1:-1)+infoTabs.length)%infoTabs.length]
      selectInfoTab(next)
      next.focus()
    }
  })
}
$('quit').addEventListener('click',()=>resetToHome(true))

$('sound').addEventListener('click',()=>sfx.toggle())
$('full').addEventListener('click',()=>{
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})
  else document.documentElement.requestFullscreen?.().catch(()=>{})
})

$('zoomIn').addEventListener('click',()=>map.zoomBy(1.35))
$('zoomOut').addEventListener('click',()=>map.zoomBy(1/1.35))
$('recenter').addEventListener('click',()=>map.fit(0))

$('all').addEventListener('click',()=>{
  if(!currState||!seat)return
  selected=new Set(currState.units.filter(u=>u.team===seat.team&&u.kind!=='gun').map(u=>u.id))
  updateHUD()
})

$('stop').addEventListener('click',()=>{
  if(!selected.size)return
  send({type:'stop',ids:[...selected]})
})

$('spyToggle').addEventListener('click',()=>{
  if(!currState||!seat)return
  const ids=currState.units.filter(u=>u.team===seat.team&&TYPES[u.kind]?.spy&&selected.has(u.id)).map(u=>u.id)
  if(!ids.length)return
  sfx.unlock()
  sfx.play('spy',0.55)
  send({type:'spy',ids})
})

$('spySpawn').addEventListener('click',()=>{
  if(!currState||!seat)return
  const sp=currState.units.find(u=>u.team===seat.team&&TYPES[u.kind]?.spy&&u.spy&&selected.has(u.id))
  if(!sp)return
  send({type:'spawnPoint',unit:sp.id})
  toast('Producing vehicles from Spy House!',1800)
})

$('drive').addEventListener('click',()=>triggerDriveUnit(null))
$('return').addEventListener('click',()=>{
  if(currState?.flying)send({type:'drone'})
  else exitDrive()
})
$('nextObs').addEventListener('click',nextSpectate)

$('spawnSelect').addEventListener('change',e=>{
  const v=String(e.target.value)
  if(v.startsWith('u:')){
    const id=Number(v.slice(2))
    if(Number.isInteger(id))send({type:'spawnPoint',unit:id})
  }else{
    const pt=Number(v)
    if(Number.isInteger(pt))send({type:'spawnPoint',point:pt})
  }
})

$('setRally').addEventListener('click',()=>{
  placeMode=placeMode==='rally'?null:'rally'
  updateHUD()
})

$('clearRally').addEventListener('click',()=>{
  if(!currState)return
  placeMode=null
  if(currState.spawnUnit!=null)send({type:'rally',unit:currState.spawnUnit,x:null,z:null})
  else send({type:'rally',point:currState.spawnPoint,x:null,z:null})
  toast('Rally point cleared',1600)
})

$('builds').addEventListener('click',e=>{
  const btn=e.target.closest('[data-build]')
  if(!btn||btn.disabled)return
  sfx.unlock()
  const kind=btn.dataset.build
  if(kind==='gun'){
    placeMode=placeMode==='gun'?null:'gun'
    updateHUD()
  }else{
    placeMode=null
    if(currState?.spawnUnit!=null)send({type:'build',kind,unit:currState.spawnUnit})
    else send({type:'build',kind,point:currState?.spawnPoint})
  }
})

$('queue').addEventListener('click',e=>{
  const btn=e.target.closest('[data-cancel]')
  if(!btn)return
  send({type:'cancel',index:Number(btn.dataset.cancel)})
})

$('topQueue').addEventListener('click',e=>{
  const btn=e.target.closest('[data-cancel]')
  if(!btn)return
  send({type:'cancel',index:Number(btn.dataset.cancel)})
})

$('strike').addEventListener('click',()=>{
  if($('strike').disabled)return
  placeMode=placeMode==='barrage'?null:'barrage'
  updateHUD()
})

$('marks').addEventListener('click',e=>{
  const btn=e.target.closest('[data-mark]')
  if(!btn||btn.disabled)return
  const mode='mark-'+btn.dataset.mark
  placeMode=placeMode===mode?null:mode
  updateHUD()
})

$('again').addEventListener('click',()=>{
  if(!seat||seat.team!==seat.host)return
  send({type:'start'})
})
$('exit').addEventListener('click',()=>resetToHome(true))

// Radar click returns to map centered on clicked location (matching zoomed radar view)
radarCanvas.addEventListener('click',e=>{
  if(!currState||(currState.driving==null&&spectateId==null))return
  const r=radarCanvas.getBoundingClientRect()
  const v=map.radarView||{x0:0,z0:0,span:SIZE}
  const wx=clamp(v.x0+(e.clientX-r.left)/r.width*v.span,0,SIZE)
  const wz=clamp(v.z0+(e.clientY-r.top)/r.height*v.span,0,SIZE)
  map.centerOn(wx,wz)
  exitDrive()
})

// Map pointer interactions (select, box-select, right-click order, pan, zoom, double-click drive)
let dragKind=null // null | 'pan' | 'box'
let dragStart=null
let spaceHeld=false

const mapCanvas=$('map')
mapCanvas.addEventListener('contextmenu',e=>e.preventDefault())

mapCanvas.addEventListener('wheel',e=>{
  e.preventDefault()
  const r=mapCanvas.getBoundingClientRect()
  const factor=e.deltaY<0?1.16:1/1.16
  map.zoomBy(factor,e.clientX-r.left,e.clientY-r.top)
},{passive:false})

mapCanvas.addEventListener('pointerdown',e=>{
  sfx.unlock()
  const r=mapCanvas.getBoundingClientRect()
  const sx=e.clientX-r.left,sy=e.clientY-r.top
  const world=map.screenToWorld(sx,sy)

  // Pan with middle mouse or Space + left mouse
  if(e.button===1||(e.button===0&&spaceHeld)){
    dragKind='pan'
    dragStart={x:sx,y:sy}
    mapCanvas.setPointerCapture(e.pointerId)
    return
  }

  if(screen!=='battle'||!currState||!seat||currState.paused)return

  // Right-click: cancel mode, issue move/attack order, or set rally point when no units selected
  if(e.button===2){
    if(currState.sides[seat.team]?.out)return
    if(placeMode){
      placeMode=null
      updateHUD()
      return
    }
    const ids=[...selected]
    if(!ids.length){
      if(currState.spawnUnit!=null){
        const spUnit=currState.units.find(u=>u.id===currState.spawnUnit&&u.team===seat.team&&u.spy)
        if(spUnit&&distance(world,spUnit)<90&&spUnit.rally){
          send({type:'rally',unit:spUnit.id,x:null,z:null})
          toast('Spy House rally cleared',1600)
          return
        }
        const tx=clamp(world.x,4,SIZE-4),tz=clamp(world.z,4,SIZE-4)
        send({type:'rally',unit:currState.spawnUnit,x:Math.round(tx),z:Math.round(tz)})
        map.addPing(tx,tz,'#7ae8d0','rally')
        return
      }
      const spIdx=currState.spawnPoint??seat.team
      const spPt=currState.points[spIdx]
      if(spPt&&distance(world,spPt)<120&&currState.rallies?.[spIdx]){
        send({type:'rally',point:spIdx,x:null,z:null})
        toast('Rally point cleared',1600)
        return
      }
      const tx=clamp(world.x,4,SIZE-4),tz=clamp(world.z,4,SIZE-4)
      send({type:'rally',point:spIdx,x:Math.round(tx),z:Math.round(tz)})
      map.addPing(tx,tz,'#7ae8d0','rally')
      return
    }
    const enemy=map.pickUnit(interpState||currState,sx,sy,u=>!isAllied(currState,seat.team,u.team))
    const tx=clamp(enemy?enemy.x:world.x,4,SIZE-4)
    const tz=clamp(enemy?enemy.z:world.z,4,SIZE-4)
    send({type:'order',ids,x:tx,z:tz,...(enemy?{enemy:enemy.id}:{})})
    map.addPing(tx,tz,enemy?'#ff6b52':'#f0d07e',enemy?'attack':'move')
    return
  }

  // Left-click
  if(e.button===0){
    if(placeMode==='gun'){
      if(map.canPlaceGun(currState,seat.team,world)){
        send({type:'build',kind:'gun',x:Math.round(world.x),z:Math.round(world.z)})
        map.addPing(world.x,world.z,'#86e09e','build')
        placeMode=null
        updateHUD()
      }else{
        toast('Place Gun bunker on dry ground within a highlighted zone.')
      }
      return
    }
    if(placeMode==='barrage'){
      const tx=clamp(world.x,0,SIZE),tz=clamp(world.z,0,SIZE)
      send({type:'barrage',x:Math.round(tx),z:Math.round(tz)})
      map.addPing(tx,tz,'#ff7940','barrage')
      placeMode=null
      updateHUD()
      return
    }
    if(placeMode==='rally'){
      const tx=clamp(world.x,4,SIZE-4),tz=clamp(world.z,4,SIZE-4)
      if(currState.spawnUnit!=null)send({type:'rally',unit:currState.spawnUnit,x:Math.round(tx),z:Math.round(tz)})
      else send({type:'rally',point:currState.spawnPoint,x:Math.round(tx),z:Math.round(tz)})
      map.addPing(tx,tz,'#7ae8d0','rally')
      placeMode=null
      updateHUD()
      return
    }
    const placing=markKindOf(placeMode)
    if(placing){
      const owned=(currState.markers||[]).filter(m=>m.team===seat.team).length
      if(owned>=MARK.cap){
        toast('Marker limit reached. Click an existing marker to clear it.')
        return
      }
      const tx=clamp(world.x,0,SIZE),tz=clamp(world.z,0,SIZE)
      send({type:'mark',kind:placing,x:Math.round(tx),z:Math.round(tz)})
      map.addPing(tx,tz,MARK_COLOR[placing],'mark')
      placeMode=null
      updateHUD()
      return
    }
    if(!currState.sides[seat.team]?.out){
      const unitHit=map.pickUnit(interpState||currState,sx,sy)
      const markHit=!unitHit&&map.pickMarker(interpState||currState,sx,sy)
      if(markHit){
        send({type:'unmark',id:markHit.id})
        toast(`${MARK_LABEL[markHit.kind]||'Marker'} cleared`,1400)
        return
      }
    }

    dragKind='box'
    dragStart={x:sx,y:sy,shift:e.shiftKey}
    mapCanvas.setPointerCapture(e.pointerId)
  }
})

mapCanvas.addEventListener('pointermove',e=>{
  const r=mapCanvas.getBoundingClientRect()
  const sx=e.clientX-r.left,sy=e.clientY-r.top
  map.cursorWorld=map.screenToWorld(sx,sy)

  if(dragKind==='pan'&&dragStart){
    map.panBy(sx-dragStart.x,sy-dragStart.y)
    dragStart={x:sx,y:sy}
    return
  }
  if(dragKind==='box'&&dragStart){
    if(Math.hypot(sx-dragStart.x,sy-dragStart.y)>6){
      map.marquee={x0:dragStart.x,y0:dragStart.y,x1:sx,y1:sy}
    }
    return
  }
  if(screen==='battle'&&interpState){
    const u=map.pickUnit(interpState,sx,sy)
    map.hoverUnit=u?.id??null
  }
})

mapCanvas.addEventListener('pointerup',e=>{
  const r=mapCanvas.getBoundingClientRect()
  const sx=e.clientX-r.left,sy=e.clientY-r.top
  if(dragKind==='box'&&dragStart&&screen==='battle'&&seat){
    const state=interpState||currState
    const myOut=!!state.sides[seat.team]?.out
    if(map.marquee){
      if(!myOut){
        const ids=map.unitsInBox(state,seat.team,map.marquee.x0,map.marquee.y0,map.marquee.x1,map.marquee.y1)
        if(dragStart.shift){
          for(const id of ids)selected.add(id)
        }else{
          selected=new Set(ids)
        }
      }
      map.marquee=null
    }else{
      const hit=map.pickUnit(state,sx,sy,u=>(myOut||u.team===seat.team)&&u.kind!=='gun')
      if(hit){
        if(dragStart.shift&&!myOut){
          if(selected.has(hit.id))selected.delete(hit.id)
          else selected.add(hit.id)
        }else{
          selected=new Set([hit.id])
        }
      }else{
        // Clicking an owned map point selects it as the active production spawn point
        const ptIdx=!myOut?map.pickPoint(state,sx,sy,p=>p.owner===seat.team):-1
        if(ptIdx>=0){
          send({type:'spawnPoint',point:ptIdx})
          selected.clear()
          toast(`Producing from ${state.points[ptIdx].name}`,1800)
        }else if(!dragStart.shift){
          selected.clear()
        }
      }
    }
    updateHUD()
  }
  dragKind=null
  dragStart=null
  map.marquee=null
})

mapCanvas.addEventListener('dblclick',e=>{
  if(screen!=='battle'||!currState||!seat||placeMode)return
  const r=mapCanvas.getBoundingClientRect()
  const myOut=!!currState.sides[seat.team]?.out
  const hit=map.pickUnit(interpState||currState,e.clientX-r.left,e.clientY-r.top,u=>(myOut||u.team===seat.team)&&u.kind!=='gun')
  if(hit){
    selected=new Set([hit.id])
    triggerDriveUnit(hit.id)
  }
})

// 3D world mouse aiming (driving) or free orbit (observer)
// Listen on window so clicks ALWAYS work when pointer is locked to document.body!
let lastPointer=null
worldCanvas.addEventListener('contextmenu',e=>e.preventDefault())
window.addEventListener('contextmenu',e=>{
  if(screen==='battle'&&currState&&(currState.driving!=null||spectateId!=null)&&document.pointerLockElement){
    e.preventDefault()
  }
})
window.addEventListener('pointerdown',e=>{
  if(screen!=='battle'||!currState||currState.paused)return
  if($('manual').open||$('result').open||$('info').open)return
  const observing=currState.driving==null&&spectateId!=null
  if(currState.driving==null&&!observing)return
  const locked=!!document.pointerLockElement
  if(!locked&&e.target!==worldCanvas)return
  sfx.unlock()
  if(!locked)requestLock()
  if(e.button===0){
    const u=drivenUnit()
    if(!observing&&!currState.flying&&!(u?.kind==='spyturtle'&&u.spy)){
      mouseDownWorld=true
      fireQueued=true
      sendDriveInput(true)
    }
  }else if(e.button===2&&!currState.flying){
    const u=drivenUnit()
    if(!observing&&u&&(TYPES[u.kind]?.altDamage||TYPES[u.kind]?.flameDamage)){
      rightMouseWorld=true
      altFireQueued=true
      sendDriveInput(true)
    }else{
      zoomScope=!zoomScope
      updateHUD()
    }
  }
})
worldCanvas.addEventListener('click',()=>{
  const in3D=currState&&(currState.driving!=null||spectateId!=null)
  if(in3D&&!document.pointerLockElement)requestLock()
})
window.addEventListener('pointerup',e=>{
  if(e.button===0)mouseDownWorld=false
  if(e.button===2)rightMouseWorld=false
})
window.addEventListener('mousemove',e=>{
  if(!currState||(currState.driving==null&&spectateId==null))return
  const sens=zoomScope?0.0011:0.0024
  const u=drivenUnit()
  const isFlyer=!currState.flying&&!!(u&&(TYPES[u.kind]?.air||TYPES[u.kind]?.glider))
  const isSpyHouse=!currState.flying&&!!(u&&TYPES[u.kind]?.spy&&u.spy)
  const pMin=currState.flying?DRONE.pitchMin:isFlyer?-1.05:isSpyHouse?-0.68:-0.48
  const pMax=currState.flying?DRONE.pitchMax:isFlyer?0.55:isSpyHouse?0.35:0.28
  if(document.pointerLockElement){
    // Ignore occasional OS cursor-warp spikes right after lock/unlock
    if(Math.abs(e.movementX)<300&&Math.abs(e.movementY)<300){
      aimYaw=delta(aimYaw-e.movementX*sens)
      pitch=clamp(pitch-e.movementY*sens,pMin,pMax)
    }
  }else if(e.target===worldCanvas){
    if(lastPointer){
      const dx=e.clientX-lastPointer.x,dy=e.clientY-lastPointer.y
      if(Math.abs(dx)<120&&Math.abs(dy)<120){
        aimYaw=delta(aimYaw-dx*sens)
        pitch=clamp(pitch-dy*sens,pMin,pMax)
      }
    }
    lastPointer={x:e.clientX,y:e.clientY}
  }
})
worldCanvas.addEventListener('pointerleave',()=>{lastPointer=null})

// Keyboard shortcuts
function isTyping(){
  const a=document.activeElement
  return a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA'||a.isContentEditable)
}

window.addEventListener('keydown',e=>{
  if(isTyping())return
  if(screen==='armory'&&e.code==='Escape'){
    e.preventDefault()
    $('armoryBack').click()
    return
  }
  if($('manual').open||$('result').open||$('info').open){
    if((e.code==='KeyI'||e.code==='KeyK')&&$('info').open)$('info').close()
    return
  }

  if(screen==='battle'&&currState&&seat){
    if(e.code==='KeyP'&&!e.repeat&&currState.winner===null){
      e.preventDefault()
      send({type:'pause'})
      return
    }
    if(currState.paused){
      if(e.code==='KeyI')openInfoModal('tab-econ')
      if(e.code==='KeyK')openInfoModal('tab-stats')
      return
    }
    const myOut=!!currState.sides[seat.team]?.out
    if(e.code==='Tab'){
      e.preventDefault()
      if(currState.flying)send({type:'drone'})
      else if(currState.driving!=null||spectateId!=null)exitDrive()
      else triggerDriveUnit(null)
      return
    }
    if(spectateId!=null&&currState.driving==null){
      if(e.code==='KeyN'||e.code==='ArrowRight'||e.code==='Space'){
        e.preventDefault()
        nextSpectate()
        return
      }
      if(e.code==='ShiftLeft'||e.code==='ShiftRight'){
        zoomScope=true
        updateHUD()
        return
      }
      if(e.code==='Escape'){
        stopSpectate()
        return
      }
      return
    }
    if(currState.driving!=null){
      if(e.code==='KeyX'&&!e.repeat&&!currState.flying){
        const u=drivenUnit()
        if(u&&TYPES[u.kind]?.spy){
          e.preventDefault()
          sfx.unlock()
          sfx.play('spy',0.55)
          send({type:'spy',ids:[u.id]})
          return
        }
      }
      if(e.code==='KeyF'&&!e.repeat){
        e.preventDefault()
        sfx.unlock()
        if(!currState.flying)send({type:'bomb'})
        return
      }
      if(e.code==='KeyG'&&!e.repeat){
        e.preventDefault()
        sfx.unlock()
        send({type:'drone'})
        return
      }
      if(e.code==='Space'&&!currState.flying){
        e.preventDefault()
        sfx.unlock()
        fireQueued=true
        keys.add(e.code)
        sendDriveInput(true)
        return
      }
      if(e.code==='KeyQ'&&!currState.flying){
        const u=drivenUnit()
        if(u&&(TYPES[u.kind]?.altDamage||TYPES[u.kind]?.flameDamage)){
          e.preventDefault()
          sfx.unlock()
          altFireQueued=true
          keys.add(e.code)
          sendDriveInput(true)
          return
        }
      }
      if((e.code==='ShiftLeft'||e.code==='ShiftRight')&&!currState.flying){
        zoomScope=true
        updateHUD()
        return
      }
      if(['KeyW','KeyA','KeyS','KeyD','KeyE','KeyC','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)){
        e.preventDefault()
        keys.add(e.code)
        sendDriveInput(true)
      }
      return
    }

    // Command map shortcuts
    if(e.code==='Space'){
      e.preventDefault()
      spaceHeld=true
      mapCanvas.style.cursor='grab'
      return
    }
    if(e.code==='Escape'&&placeMode){
      placeMode=null
      updateHUD()
      return
    }
    if(e.code==='KeyI'){
      openInfoModal('tab-econ')
      return
    }
    if(e.code==='KeyK'){
      openInfoModal('tab-stats')
      return
    }
    if(myOut)return
    if(e.code==='KeyR'){
      if(e.shiftKey){
        placeMode=null
        if(currState.spawnUnit!=null)send({type:'rally',unit:currState.spawnUnit,x:null,z:null})
        else send({type:'rally',point:currState.spawnPoint,x:null,z:null})
        toast('Rally point cleared',1600)
      }else{
        placeMode=placeMode==='rally'?null:'rally'
        updateHUD()
      }
      return
    }
    if(e.code==='KeyX'&&!e.repeat){
      const ids=currState.units.filter(u=>u.team===seat.team&&TYPES[u.kind]?.spy&&selected.has(u.id)).map(u=>u.id)
      if(ids.length){
        sfx.unlock()
        sfx.play('spy',0.55)
        send({type:'spy',ids})
      }
      return
    }
    if(e.code==='KeyA'){
      selected=new Set(currState.units.filter(u=>u.team===seat.team&&u.kind!=='gun').map(u=>u.id))
      updateHUD()
      return
    }
    if(e.code==='KeyH'&&selected.size){
      send({type:'stop',ids:[...selected]})
      return
    }
    if(e.code==='KeyB'&&seat.team===1&&!currState.sides[1].out&&currState.barrage<=0){
      placeMode=placeMode==='barrage'?null:'barrage'
      updateHUD()
    }
    const markHotkey={Digit1:'rally',Digit2:'danger',Digit3:'meet',Numpad1:'rally',Numpad2:'danger',Numpad3:'meet'}[e.code]
    if(markHotkey){
      const mode='mark-'+markHotkey
      placeMode=placeMode===mode?null:mode
      updateHUD()
    }
  }
})

window.addEventListener('keyup',e=>{
  keys.delete(e.code)
  if(e.code==='Space'){
    spaceHeld=false
    mapCanvas.style.cursor=''
  }
  if(e.code==='ShiftLeft'||e.code==='ShiftRight'){
    if(zoomScope){zoomScope=false;updateHUD()}
  }
})

window.addEventListener('blur',()=>{
  keys.clear()
  mouseDownWorld=false
  rightMouseWorld=false
  spaceHeld=false
  if(zoomScope){zoomScope=false;updateHUD()}
})

window.addEventListener('resize',()=>{
  map.resize()
  if(screen!=='battle'){
    const panelW=$('home').getBoundingClientRect().width
    map.fit(window.innerWidth>545?panelW:0)
  }
  if(drive)drive.resize()
})

// Boot sequence
renderProductionButtons(playerLoadout)
renderArmorySummaries()
updateHomeView()
requestAnimationFrame(frame)

const saved=loadSeat()
const roomParam=new URLSearchParams(location.search).get('room')?.trim().toUpperCase()||null
if(roomParam&&saved?.code!==roomParam){
  clearSeat()
  send({type:'inspect',code:roomParam})
}else if(saved?.code&&saved?.token){
  resuming=true
  send({type:'resume',code:saved.code,token:saved.token})
}else if(roomParam){
  send({type:'inspect',code:roomParam})
}else{
  connectWS()
}
