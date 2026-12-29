// The models share a metre scale and face local +Z. Bake the rigid parts into
// one vertex-coloured mesh per moving assembly to keep the draw count low.
import * as T from '/vendor/three.module.js'

export function randomSequence(seed) {
  return () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296
}

const cube = new T.BoxGeometry()
const round = {}
const foliage = [new T.IcosahedronGeometry(1), new T.DodecahedronGeometry(1), new T.IcosahedronGeometry(1,1)]
const up = new T.Vector3(0, 1, 0)
const tau = Math.PI * 2
const quarter = Math.PI / 2
const vec = (x,y,z) => new T.Vector3(x,y,z)
const pigment = (color,k=1) => new T.Color(color).multiplyScalar(k)

function cylinder(sides) {
  return round[sides] ??= new T.CylinderGeometry(1,1,1,sides)
}

class Model {
  points = []
  colors = []
  add(primitive, color, x,y,z, w,h,d, rotation) {
    const m = new T.Matrix4().compose(vec(x,y,z),rotation ?? new T.Quaternion(),vec(w,h,d))
    const {index, attributes:{position}} = primitive
    const v = vec(), c = pigment(color)
    for (let i=0, n=index ? index.count : position.count; i<n; i++) {
      v.fromBufferAttribute(position,index ? index.getX(i) : i).applyMatrix4(m)
      this.points.push(v.x,v.y,v.z)
      this.colors.push(c.r,c.g,c.b)
    }
  }
  box(color,x,y,z,w,h,d,rx=0,ry=0,rz=0) {
    this.add(cube,color,x,y,z,w,h,d,new T.Quaternion().setFromEuler(new T.Euler(rx,ry,rz,'YXZ')))
  }
  cyl(color,x,y,z,r,h,sides=12,axis='y') {
    this.add(cylinder(sides),color,x,y,z,r,h,r,new T.Quaternion().setFromEuler(
      new T.Euler(axis==='z' ? quarter : 0,0,axis==='x' ? quarter : 0)
    ))
  }
  rod(color,from,to,r,sides=6) {
    const start=vec(...from), end=vec(...to), axis=end.clone().sub(start)
    const mid=start.add(end).multiplyScalar(.5)
    this.add(cylinder(sides),color,mid.x,mid.y,mid.z,r,axis.length(),r,new T.Quaternion().setFromUnitVectors(up,axis.normalize()))
  }
  tri(color,a,b,c) {
    this.points.push(...a,...b,...c)
    const tint=pigment(color)
    for (let i=0; i<3; i++) this.colors.push(tint.r,tint.g,tint.b)
  }
  // Extrude a bevelled footprint between two parallel rings.
  loft(color,lower,upper) {
    for(let i=0; i<lower.length; i++) {
      const j=(i+1)%lower.length
      this.tri(color,lower[i],lower[j],upper[j])
      this.tri(color,upper[j],upper[i],lower[i])
      if(i>0 && j!==0) {
        this.tri(color,upper[0],upper[i],upper[j])
        this.tri(color,lower[0],lower[j],lower[i])
      }
    }
  }
  geometry() {
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.points,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3))
    g.computeVertexNormals()
    return g
  }
}

function ring(y,w,d,b=.1,z=0) {
  w/=2
  d/=2
  return [[-w,y,z-d+b],[-w,y,z+d-b],[-w+b,y,z+d],[w-b,y,z+d],[w,y,z+d-b],[w,y,z-d+b],[w-b,y,z-d],[-w+b,y,z-d]]
}

export function treeModel(kind,detail) {
  const model=new Model(), rnd=randomSequence(223+kind)
  const bark=0x705543
  const leaf=(x,y,z,w,h,d,k,sides=0) => {
    const colors=[0x88aa52,0xb7bc60,0x679464,0x56917b,0x98b259]
    model.add(foliage[sides],pigment(colors[kind],k),x,y,z,w,h,d,new T.Quaternion().setFromEuler(new T.Euler(.1,rnd()*tau,.13)))
  }
  const conifer=kind===3, poplar=kind===2
  const r=poplar ? .147 : conifer ? .215 : .34
  model.cyl(bark,0,.24,0,.028,.6,detail?7:4)
  if (conifer) {
    for(let i=0; i<(detail?4:2); i++){
      const y=.18+i*(detail?.15:.27), size=r*(1-i*(detail?.14:.24)), h=detail?.38:.56
      model.add(new T.ConeGeometry(1,1,detail?9:6),pigment(0x538872,.75+.13*i),0,y+h/2,0,size,h,size)
    }
  } else if (poplar) {
    leaf(0,.61,0,r,.412,r,.96,detail?2:0)
    if(detail) {
      leaf(.025,.43,.018,.155,.245,.164,.88,1)
      leaf(-.027,.76,.006,.116,.27,.12,1.12,1)
    }
  } else {
    leaf(0,.703,0,r,.325,r,1,detail?2:0)
    if (detail) {
      for(let i=0; i<6; i++) {
        const a=i/6*tau, x=Math.cos(a)*r*.58,z=Math.sin(a)*r*.58
        const y=.5+rnd()*.205, size=r*(.53+.22*rnd())
        model.rod(bark,[0,.24+rnd()*.1,0],[x,y,z],.015,5)
        leaf(x,y,z,size,size*1.03,size,.74+(y-.5)*1.6,1)
      }
      leaf(-.06,.827,.035,.224,.205,.211,1.18,1)
    } else {
      leaf(.03,.527,0,r,.258,r,.78)
    }
  }
  return model.geometry()
}

const ivory=0xefe9cc, frame=0x5b453d, glass=0x344c56
function gable(model,x,y,z,width,depth,rise,tile,hip=0) {
  const w=width/2,d=depth/2
  model.loft(tile,[[-w,y,-d],[-w,y,d],[w,y,d],[w,y,-d]],
    [[-.04,y+rise,-d+hip],[-.04,y+rise,d-hip],[.04,y+rise,d-hip],[.04,y+rise,-d+hip]])
  if(x || z) {
    // Translation applies to the twelve triangles of this roof.
    for(let i=model.points.length-108;i<model.points.length;i+=3) {
      model.points[i]+=x
      model.points[i+2]+=z
    }
  }
}

export function houseModel(kind,detail) {
  const m=new Model()
  // Kind 8: Hungarian village church (whitewashed nave + tall steeple tower)
  if(kind===8) {
    const wall=0xf5f0de,roof=0xa94a34,spire=0x465b55
    const w=10.2,d=16.4,h=6.8,rise=4.2
    m.box(wall,0,h/2-.6,0,w,h+1.2,d)
    gable(m,0,h,0,w+.8,d+.8,rise,roof,1.4)
    // Front bell tower
    m.box(wall,0,8.2,d/2-1.4,4.2,16.4,4.2)
    m.loft(spire,[[-2.2,16.4,d/2-3.6],[-2.2,16.4,d/2+.8],[2.2,16.4,d/2+.8],[2.2,16.4,d/2-3.6]],
      [[-.18,23.6,d/2-1.58],[-.18,23.6,d/2-1.22],[.18,23.6,d/2-1.22],[.18,23.6,d/2-1.58]])
    if(!detail) return m.geometry()
    m.box(0x887565,0,-.8,0,w+.25,2.4,d+.25)
    m.box(0xd9b86b,0,24.4,d/2-1.4,.14,1.6,.14)
    m.box(0xd9b86b,0,24.6,d/2-1.4,.9,.14,.14)
    for(const s of [-1,1]) {
      for(let z=-5;z<=3;z+=4) {
        m.box(ivory,s*(w/2+.04),3.6,z,.12,2.8,1.5)
        m.box(glass,s*(w/2+.1),3.6,z,.06,2.4,1.2)
      }
      m.box(glass,s*2.15,13.6,d/2-1.4,.1,2.2,1.2)
    }
    m.box(frame,0,2.1,d/2+.75,2.1,3.8,.18)
    m.box(glass,0,13.6,d/2+.75,1.2,2.2,.1)
    return m.geometry()
  }
  // Kind 7: Industrial / warehouse hall
  if(kind===7) {
    const wall=0xd6cec0,steel=0x5f6b6c,brick=0x9c5d45
    const w=18.4,d=12.6,h=6.2,rise=2.4
    m.box(wall,0,h/2-.6,0,w,h+1.2,d)
    gable(m,0,h,0,w+.7,d+.7,rise,steel,0)
    if(!detail) return m.geometry()
    m.box(0x7c7468,0,-.8,0,w+.2,2.4,d+.2)
    m.box(brick,0,h-.45,0,w+.12,.55,d+.12)
    for(const s of [-1,1]) {
      for(let x=-6;x<=6;x+=4) {
        m.box(glass,x,4.4,s*(d/2+.05),2.8,1.3,.08)
        m.box(steel,x,4.4,s*(d/2+.09),2.8,.1,.08)
      }
      m.box(steel,s*(w/2+.06),2.2,0,.14,4.1,4.6)
    }
    return m.geometry()
  }
  // Kind 6: Civic / commercial / school / apartments
  if(kind===6) {
    const wall=0xefe2c2,roof=0x9e4b35,trim=0xf7f1dc
    const w=14.8,d=10.8,h=7.4,rise=2.9
    m.box(wall,0,h/2-.6,0,w,h+1.2,d)
    gable(m,0,h,0,w+.85,d+.85,rise,roof,3.2)
    if(!detail) return m.geometry()
    m.box(0x887565,0,-.8,0,w+.18,2.4,d+.18)
    m.box(trim,0,3.6,0,w+.16,.2,d+.16)
    m.box(trim,0,h-.15,0,w+.4,.25,d+.4)
    for(const s of [-1,1]) {
      for(let k=0;k<2;k++) {
        const y=2.0+k*3.2
        for(let x=-5;x<=5;x+=2.5) {
          m.box(trim,x,y,s*(d/2+.04),1.45,1.75,.12)
          m.box(glass,x,y,s*(d/2+.1),1.22,1.5,.07)
        }
      }
      for(let z=-3;z<=3;z+=3) {
        m.box(trim,s*(w/2+.04),5.2,z,.12,1.75,1.45)
        m.box(glass,s*(w/2+.1),5.2,z,.07,1.5,1.22)
      }
    }
    return m.geometry()
  }
  const plaster=[0xf1dfbc,0xecc693,0xd4d7c7,0xdcb193,0xf3e7d2,0xebd2a3][kind]
  const tile=[0xb65837,0x9b4835,0x695a52,0x8e4e3a,0xc16842,0x855047][kind]
  const levels=kind===2||kind===5?2:1, w=kind%2?8.6:9.3,d=kind%3===0?10.3:9.5
  const h=levels*3.1+.63, rise=kind===3?3.7:2.6
  const hip=kind%2?0:3.6
  m.box(plaster,0,h/2-.65,0,w,h+1.3,d)
  gable(m,0,h,0,w+.94,d+.9,rise,tile,hip)
  m.box(0x7e4933,w*.28,h+rise*.56,-d*.25,.74,2.95,.76)
  if (!detail) return m.geometry()
  m.box(0x887565,0,-.8,0,w+.12,2.48,d+.1)
  m.box(0x705045,w*.28,h+rise*.56+1.46,-d*.25,.92,.16,.92)
  m.box(0x61463e,0,h-.065,0,w+.9,.18,d+.89)
  m.box(pigment(tile,1.18),0,h+rise,0,.222,.16,d+.94-hip*2)
  for(const s of [-1,1]) {
    m.box(ivory,0,h-.28,s*(d/2+.03),w,.16,.12)
    m.box(pigment(tile,.75),s*(w/2+.415),h+.04,0,.18,.16,d+.99)
    for(let i=1;i<10;i++) {
      const t=i/10
      m.box(pigment(tile,i%2?.87:1.04),s*((w/2+.47)*(1-t)+.04),h+rise*t,0,.065,.09,d+.86-hip*2*t)
    }
    if(!hip) {
      const end=s*(d/2+.46)
      for(const q of [-1,1]) m.rod(ivory,[0,h+rise,end],[q*(w/2+.52),h,end],.09)
      m.box(ivory,0,h+rise*.34,end,.95,1.05,.11)
      m.box(glass,0,h+rise*.34,end+s*.08,.76,.87,.09)
    }
    // Deep window reveals, timber sashes and the occasional pair of shutters.
    for(let k=0;k<levels;k++){
      const y=1.97+k*3.08
      for(const x of [-w*.3,0,w*.3]) {
        const f=s*d/2
        if(x===0 && k===0) {
          m.box(frame,x,1.48,f+s*.03,1.45,2.47,.16)
          m.box(glass,x,2.05,f+s*.129,1.04,.87,.05)
          m.box(0x9a8b7b,x,.147,f+s*.33,1.76,.57,.97)
        } else {
          m.box(ivory,x,y,f+s*.03,1.64,1.83,.14)
          m.box(glass,x,y,f+s*.116,1.4,1.58,.075)
          m.box(ivory,x,y,f+s*.16,.07,1.61,.045)
          m.box(ivory,x,y+.31,f+s*.16,1.43,.07,.045)
          m.box(ivory,x,y-.88,f+s*.12,1.82,.125,.36)
          if(kind===1||kind===4) for(const q of [-1,1]) m.box(0x476253,x+q*.988,y,f+s*.067,.374,1.81,.12)
        }
      }
      for(const z of [-d*.266,d*.266]) {
        m.box(ivory,s*(w/2+.035),y,z,.093,1.83,1.61)
        m.box(glass,s*(w/2+.089),y,z,.051,1.61,1.41)
        m.box(ivory,s*(w/2+.132),y,z,.046,1.66,.08)
      }
    }
  }
  return m.geometry()
}

export function factoryModel(teamColor) {
  const m=new Model()
  const stone=0x998e7b, steel=0x596668, brick=0xa6664a
  m.box(stone,0,-2.36,0,32,5.6,23)
  for(const x of [-7.3,7.3]) {
    m.box(x>0?brick:0xcebc9d,x,4.14,0,14.4,8.2,21)
    gable(m,x,8,0,14.8,21.8,2.3,steel)
    m.box(teamColor,x,7.33,0,14.48,.76,21.13)
    for(const s of [-1,1]){
      const z=10.62*s
      m.box(0x514e40,x,3.55,z,8.28,6.17,.23)
      m.box(steel,x,3.42,z+.1*s,7.9,5.92,.17)
      for(let i=1;i<16;i++) m.box(0x76807d,x,.45+i*.36,z+s*.195,7.83,.047,.05)
      for(let i=-1;i<=1;i++) m.box(glass,x+2.35*i,4.7,z+s*.21,2.13,.91,.08)
      for(const side of [-1,1]) {
        m.box(ivory,x+5.88*side,4.29,z,.59,7.7,.3)
        m.box(teamColor,x+4.57*side,1.4,z+s*.32,.32,1.97,.34)
      }
      m.box(ivory,x,8.72,z,5.17,1.07,.26)
      m.box(teamColor,x,8.71,z+s*.16,4.78,.74,.12)
    }
    for(let z=-8;z<=8;z+=4) {
      m.box(stone,x*2,4.19,z,.36,7.96,.28)
      m.box(glass,x*2,5.36,z-1.95,.19,2.25,3.51)
      m.box(steel,x*2,5.31,z-1.95,.25,.13,3.48)
    }
    for(let z=-7.6;z<8;z+=2.6) m.box(0x899490,x,10.22,z,2.7,.74,1.55)
  }
  for(const [x,z,h] of [[-11,-7,26],[-6,-7,22]]) {
    m.cyl(brick,x,h/2,z,1.58,h,16)
    for(let i=0;i<4;i++) m.cyl(i%2?ivory:0x9b3930,x,h-1.3-i*2.35,z,1.63,2.37,16)
    m.cyl(steel,x,h,z,1.8,.46,16)
    m.cyl(0x302e29,x,h+.24,z,1.41,.03,16)
  }
  m.cyl(steel,10,12,-7,2.64,5.96,12)
  m.cyl(teamColor,10,13,-7,2.69,1.25,12)
  return m.geometry()
}

export function flagpoleModel() {
  const m=new Model()
  m.cyl(0x857a63,0,.16,0,1.65,.61,8)
  m.cyl(0xafa690,0,.66,0,.94,.46,8)
  m.cyl(0x474f50,0,7.7,0,.127,15.4,10)
  m.cyl(0xbba05f,0,15.55,0,.198,.39,8)
  return m.geometry()
}

const tread=0x302f2b, rubber=0x232423, metal=0x545450, rivet=0x929082, dark=0x20201f
const trackWidth=1.565
const axle=2.74
const trackR=.575
const trackHeight=.66
export const steps=64
export const loop=4*axle+tau*trackR

export function shoeModel() {
  const m=new Model()
  m.box(tread,0,0,0,.775,.135,loop/steps*.91)
  m.box(rubber,0,.077,0,.544,.064,loop/steps*.7)
  for(const s of [-1,1]) m.box(metal,s*.329,.033,0,.129,.137,loop/steps*.68)
  return m.geometry()
}

export function updateTracks(mesh,offset) {
  let index=0
  const matrix=new T.Matrix4()
  for(let i=0;i<steps;i++){
    const p=(loop+(i*loop/steps+offset)%loop)%loop
    const half=2*axle+Math.PI*trackR
    const sign=p<half ? 1 : -1, u=p%half
    const a=Math.max(0,(u-2*axle)/trackR)
    const y=sign*trackR*Math.cos(a)+trackHeight,z=sign*(Math.min(2*axle,u)-axle+trackR*Math.sin(a))
    matrix.makeRotationX(a+(sign===1?0:Math.PI))
    for(const side of [-1,1]) mesh.setMatrixAt(index++,matrix.setPosition(trackWidth*side,y,z))
  }
  mesh.instanceMatrix.needsUpdate=true
}

function runningGear(m,armor,detail) {
  const shade=pigment(armor,.66)
  for(const s of [-1,1]) {
    const x=s*trackWidth
    if(!detail) {
      m.box(tread,x,trackHeight,0,.723,1.2,5.61)
      for(const end of [-1,1]) m.cyl(tread,x,trackHeight,end*axle,.61,.725,8,'x')
    } else {
      m.box(dark,x,trackHeight,0,.38,.72,5.46)
      for(let i=-3;i<=3;i++) {
        const z=2.74*i/3, end=Math.abs(i)===3
        const r=end?.476:.434
        m.cyl(end?metal:rubber,x,trackHeight,z,r,.61,16,'x')
        m.cyl(shade,x+s*.299,trackHeight,z,r*.78,.058,14,'x')
        m.cyl(armor,x+s*.337,trackHeight,z,r*.57,.049,12,'x')
        m.cyl(metal,x+s*.378,trackHeight,z,r*.237,.067,10,'x')
        for(let i=0;i<6;i++) m.cyl(rivet,x+s*.364,trackHeight+.193*Math.cos(i*tau/6),z+.193*Math.sin(i*tau/6),.027,.044,5,'x')
      }
    }
    m.box(shade,x,1.347,0,.862,.14,6.48)
    for(let i=0;i<6;i++) {
      const z=-2.69+i*1.064
      m.box(i===2 ? shade : armor,1.976*s,1.038,z,.13,.667,1.045)
      m.box(metal,2.049*s,1.253,z,.047,.086,.79)
    }
  }
}

function hull(m,armor,team,heavy,detail) {
  const shade=pigment(armor,.625)
  runningGear(m,armor,detail)
  m.loft(shade,ring(.24,2.22,5.55,.18),ring(1.11,3.25,6.83,.25))
  m.loft(armor,ring(1.1,3.68,6.94,.27),ring(1.768,3.13,5.54,.23,-.32))
  m.box(shade,0,1.411,-3.137,2.99,.64,.362)
  m.box(team,0,1.44,-3.334,2.72,.256,.035)
  for(const s of [-1,1]) {
    m.box(armor,1.59*s,1.519,-2.23,.624,.345,1.84)
    m.box(team,1.592*s,1.542,-2.74,.64,.357,.256)
    m.box(0x8e3223,1.569*s,1.518,-3.178,.36,.15,.07)
    m.box(ivory,1.508*s,1.456,2.95,.388,.173,.11)
    m.box(team,1.685*s,1.541,2.559,.392,.073,.973,.443)
    if (!detail) continue
    m.box(dark,.879*s,1.007,-3.383,.756,.405,.136)
    for(let i=-2;i<=2;i++) m.box(metal,.879*s,1.017+i*.073,-3.461,.68,.039,.037)
    m.rod(rivet,[1.507*s,1.742,-1.558],[1.507*s,1.742,-2.239],.055)
    for(const z of [-1.66,-2.21]) m.box(shade,1.538*s,1.752,z,.257,.112,.066)
    m.cyl(metal,.936*s,.632,-3.137,.144,.226,9,'z')
    m.cyl(dark,.936*s,.632,-3.262,.081,.035,9,'z')
    m.box(armor,.64*s,1.799,-2.23,1.19,.089,1.538)
    m.box(dark,.64*s,1.848,-2.23,1.019,.032,1.316)
    for(let k=0;k<12;k++) m.box(metal,.64*s,1.879,-2.827+k*.109,.98,.061,.071)
    for(const z of [1.32,1.8,2.21]) m.box(heavy?shade:armor,1.43*s,1.708,z,.509,.243,.443)
    // Rear mud flaps and two towing eyes below the engine deck.
    m.box(rubber,1.563*s,.95,-3.329,.735,.629,.103,.08)
    m.box(shade,1.566*s,1.211,-3.369,.787,.093,.106)
    for(const q of [-1,1]) m.cyl(rivet,1.566*s+.29*q,1.209,-3.43,.039,.031,6,'z')
  }
  m.box(shade,0,1.452,-3.382,.784,.391,.089)
  for(const s of [-1,1]) m.box(ivory,.123*s,1.433,-3.432,.338,.095,.023,0,0,.53*s)
}

function turret(m,armor,team,heavy,detail) {
  const shade=pigment(armor,.69)
  m.cyl(shade,0,.13,.02,1.19,.34,16)
  m.loft(shade,ring(.173,2.654,3.13,.39,-.06),ring(.517,3.22,3.64,.58,-.159))
  m.loft(armor,ring(.517,3.22,3.64,.58,-.159),ring(1.17,2.62,2.79,.594,-.129))
  m.box(shade,0,.689,1.514,1.19,.694,.639)
  m.cyl(armor,0,.681,1.635,.352,1.23,10,'x')
  m.box(shade,0,.738,-1.837,2.27,.735,.53)
  m.box(team,0,.777,-2.105,2.145,.565,.043)
  for(const s of [-1,1]){
    m.box(ivory,.223*s,.782,-2.138,.535,.129,.028,0,0,.58*s)
    m.box(armor,.724*s,.74,-2.13,.527,.726,.147)
    m.box(team,s*1.543,.757,-.36,.18,.461,1.606,0,0,.34*s)
    m.box(heavy?shade:armor,s*1.444,.788,.818,.342,.514,.681,0,.135*s,.321*s)
    if(!detail) continue
    for(const n of [-1,1]) m.box(metal,.729*s+n*.141,.736,-2.218,.066,.723,.062)
    for(let i=0;i<3;i++) {
      const z=.56+i*.176
      m.rod(metal,[1.48*s,.874,z],[1.769*s,1.217,z+.087],.082,7)
      m.rod(dark,[1.768*s,1.216,z+.086],[1.783*s,1.233,z+.093],.069,7)
    }
    m.rod(shade,[1.277*s,1.158,-.84],[1.277*s,1.158,.187],.047)
    for(const z of [-.832,.159]) m.rod(shade,[1.235*s,1.028,z],[1.277*s,1.158,z],.041)
    for(let i=0;i<3;i++) m.box(ivory,1.648*s,.756,-.77+i*.263,.038,.288,.09,.38,0,.32*s)
    m.box(shade,.87*s,1.189,-.976,.449,.057,.331)
  }
  m.cyl(shade,-.55,1.258,.125,.454,.18,12)
  m.cyl(armor,.466,1.243,-.233,.558,.181,14)
  if (!detail) return
  m.cyl(shade,-.55,1.366,.125,.336,.062,12)
  m.cyl(dark,.466,1.371,-.233,.502,.145,14)
  m.cyl(armor,.466,1.482,-.233,.538,.117,14)
  for(let i=0;i<12;i++){
    const a=i*tau/12
    m.box(0x669194,.466+.498*Math.sin(a),1.376,-.233+.498*Math.cos(a),.173,.094,.035,0,a)
    m.cyl(rivet,.466+.428*Math.sin(a),1.545,-.233+.428*Math.cos(a),.023,.018,5)
  }
  m.box(shade,-.527,1.385,.612,.612,.347,.334)
  m.box(0x95c6c7,-.529,1.418,.796,.452,.128,.032)
  m.cyl(shade,-.984,1.295,-.867,.101,.273,8)
  m.rod(dark,[-.984,1.36,-.867],[-1.073,3.236,-1.181],.018)
  m.rod(team,[-1.062,3.03,-1.146],[-1.073,3.239,-1.181],.025)
  m.rod(metal,[.214,1.576,-.237],[.676,1.576,-.237],.044)
  m.cyl(shade,.698,1.415,.66,.129,.4,8)
  m.box(metal,.701,1.627,.781,.173,.189,.724)
  m.box(shade,.921,1.63,.843,.326,.219,.422)
  m.cyl(dark,.699,1.64,1.683,.045,1.12,7,'z')
}

function barrel(m,armor,team,heavy,scout) {
  const r=heavy?.192:scout?.113:.148
  const l=scout?2.45:heavy?4.458:3.879
  m.cyl(pigment(armor,.7),0,0,.53,r*1.485,1.12,12,'z')
  m.cyl(armor,0,0,l/2,r,l,12,'z')
  m.cyl(metal,0,0,l*.58,r*1.34,.546,12,'z')
  m.cyl(team,0,0,l-.617,r*1.09,.284,12,'z')
  m.cyl(metal,0,0,l-.156,r*1.245,.412,12,'z')
  m.cyl(dark,0,0,l+.051,r*.845,.03,12,'z')
}

function gunBase(m,armor,team) {
  m.cyl(0x787263,0,.458,0,2.666,1.221,12)
  m.cyl(armor,0,1.273,0,1.646,.572,12)
  m.cyl(team,0,1.514,0,1.681,.147,12)
  for(let row=0;row<3;row++) for(let i=0;i<18;i++) {
    const a=(i+.5*row)*tau/18
    m.box(row===2?0xb7a77e:0xa29169,Math.sin(a)*2.852,.224+row*.367,Math.cos(a)*2.852,.979,.427,.617,0,a)
  }
}

function heliModel(color,detail) {
  const team=pigment(color,1.45)
  const olive=pigment(0x525d42).lerp(pigment(color),.22)
  const shade=pigment(olive,.68)
  const canopy=0x233b44
  const tipYellow=0xe9c94a
  const rocketTip=0xc94a36
  const body=new Model(), head=new Model(), barrelParts=new Model(), mainRotor=new Model(), tailRotor=new Model()

  // 1. Twin arched steel landing skids (classic 1970s Huey silhouette)
  for(const s of [-1,1]) {
    const sx=s*1.45
    body.rod(metal,[sx,0.14,-2.35],[sx,0.14,2.85],.078,8)
    body.rod(metal,[sx,0.14,2.85],[sx,0.52,3.45],.074,8)
    // Cross-struts up into fuselage belly
    body.rod(dark,[sx,0.16,-1.15],[s*0.86,0.96,-1.05],.065,6)
    body.rod(dark,[sx,0.16,1.35],[s*0.86,0.96,1.25],.065,6)
  }

  // 2. Sculpted Vietnam-era gunship fuselage + greenhouse nose canopy
  body.loft(shade,ring(0.86,1.88,4.9,.28,0.1),ring(1.38,2.38,5.8,.36,0.35))
  body.loft(olive,ring(1.38,2.38,5.8,.36,0.35),ring(2.42,2.08,4.9,.34,-0.05))
  body.loft(olive,ring(2.42,2.08,4.9,.34,-0.05),ring(2.86,1.42,3.6,.24,-0.35))
  // Rounded nose cone
  body.loft(olive,ring(1.12,1.64,1.25,.25,3.35),ring(1.88,1.26,0.85,.22,3.55))
  // Sloped tinted cockpit greenhouse glass & side cabin windows
  body.box(canopy,0,2.14,2.82,1.52,0.88,1.28,-0.52,0,0)
  for(const s of [-1,1]) {
    body.box(canopy,s*1.08,1.98,1.72,0.12,0.72,1.55,0,0,s*0.14)
    body.box(canopy,s*1.12,1.92,0.05,0.1,0.68,1.28,0,0,s*0.1)
    // Team identity chevron stripe along fuselage sides
    body.box(team,s*1.18,1.42,-0.55,0.08,0.32,2.65)
    if(detail) {
      // Sliding cargo door rails & steel window pillars
      body.box(shade,s*1.15,1.98,0.86,0.09,0.78,0.14)
      body.box(shade,s*1.14,1.98,2.45,0.09,0.78,0.12)
      body.rod(metal,[s*1.2,2.32,-0.8],[s*1.2,2.32,0.8],.03)
    }
  }
  // Overhead turbine engine cowling + exhaust nozzle
  body.box(shade,0,2.92,-1.1,1.08,0.58,2.35)
  body.cyl(dark,0,2.86,-2.45,0.34,0.65,10,'z')
  body.cyl(metal,0,2.86,-2.72,0.28,0.14,10,'z')
  // Rotor mast pedestal
  body.cyl(metal,0,3.26,0.25,0.19,0.92,10)
  body.cyl(dark,0,3.58,0.25,0.28,0.22,10)

  // 3. Twin stub wings + side-mounted multi-tube Missile Launcher pods (from sketch)
  for(const s of [-1,1]) {
    // Stub wing pylon
    body.box(olive,s*1.68,1.48,0.48,1.45,0.18,0.96,0,0,s*-0.08)
    body.box(team,s*2.25,1.45,0.48,0.26,0.2,0.98)
    // Boxy + tubular 7-rocket launcher pod slung under stub wing
    const px=s*2.02, py=1.24, pz=0.72
    body.box(shade,px,py,pz,0.66,0.54,2.08)
    body.box(metal,px,py,pz+1.06,0.62,0.5,0.08)
    body.box(dark,px,py,pz-1.06,0.58,0.46,0.08)
    // Rocket tube openings & warhead tips on front face
    const tubes=[[0,0],[-.17,.12],[.17,.12],[-.17,-.12],[.17,-.12],[0,.15],[0,-.15]]
    for(const [tx,ty] of tubes) {
      body.cyl(dark,px+tx,py+ty,pz+1.09,0.068,0.07,7,'z')
      if(detail) body.cyl(rocketTip,px+tx,py+ty,pz+1.14,0.046,0.08,6,'z')
    }
  }

  // 4. Long tapered Vietnam tail boom + horizontal fins + swept vertical fin
  body.loft(olive,
    [[-.52,1.52,-2.2],[-.52,2.52,-2.2],[.52,2.52,-2.2],[.52,1.52,-2.2]],
    [[-.18,1.98,-7.15],[-.18,2.42,-7.15],[.18,2.42,-7.15],[.18,1.98,-7.15]])
  // Horizontal stabilizers
  body.box(olive,0,2.14,-5.45,2.25,0.12,0.62)
  body.box(team,0,2.16,-5.68,2.1,0.14,0.16)
  // Swept vertical tail fin + team flash
  body.loft(olive,
    [[-.14,2.05,-6.25],[-.14,2.05,-7.35],[.14,2.05,-7.35],[.14,2.05,-6.25]],
    [[-.09,3.72,-6.95],[-.09,3.72,-7.75],[.09,3.72,-7.75],[.09,3.72,-6.95]])
  body.box(team,0,3.15,-7.28,0.22,0.42,0.78)
  body.cyl(metal,0.24,2.95,-7.32,0.14,0.34,8,'x')

  // 5. Chin Machine Gun turret & barrel (moves with turret aim & pitch)
  head.cyl(dark,0,0,0,0.36,0.38,10)
  head.box(metal,0,-0.08,0.14,0.46,0.34,0.52)
  barrelParts.cyl(metal,0,0,0.38,0.11,0.72,8,'z')
  barrelParts.cyl(dark,0,0,1.08,0.072,1.65,8,'z')
  barrelParts.cyl(rivet,0,0,1.82,0.095,0.22,8,'z')

  // 6. Classic Huey 2-blade teetering main rotor + stabilizer bar
  mainRotor.cyl(metal,0,0.04,0,0.26,0.26,10)
  for(const s of [-1,1]) {
    mainRotor.box(dark,0,0.06,s*3.05,0.34,0.055,5.85)
    mainRotor.box(tipYellow,0,0.065,s*5.72,0.35,0.06,0.56)
    // Signature Huey perpendicular flybar stabilizer
    mainRotor.rod(metal,[0,0.22,0],[s*1.55,0.22,0],.038,6)
    mainRotor.cyl(dark,s*1.58,0.22,0,0.08,0.18,6,'x')
  }

  // 7. Two-blade spinning tail rotor (spins around local X axis)
  tailRotor.cyl(metal,0,0,0,0.11,0.12,8,'x')
  for(const s of [-1,1]) {
    tailRotor.box(dark,0.04,s*0.58,0,0.035,1.05,0.16)
    tailRotor.box(rocketTip,0.045,s*1.02,0,0.04,0.18,0.17)
  }

  return [body.geometry(),head.geometry(),barrelParts.geometry(),mainRotor.geometry(),tailRotor.geometry()]
}

function dragonBunnyModel(color,detail) {
  const team=pigment(color,1.45)
  const fur=0xf5eedb
  const furShade=0xdccfb2
  const innerEar=0xf3a3ac
  const dragonScale=pigment(0x4b9468).lerp(pigment(color),.35)
  const spikeCol=0xf0923c
  const wingMem=pigment(0xd9623b).lerp(pigment(color),.3)
  const bazookaCol=0x4f5c3e
  const body=new Model(), head=new Model(), bazooka=new Model(), leftWing=new Model(), rightWing=new Model()

  // 1. Sturdy bunny hind feet & legs
  for(const s of [-1,1]) {
    body.box(fur,s*1.12,0.34,0.45,0.88,0.58,1.85)
    body.box(innerEar,s*1.12,0.22,1.38,0.68,0.28,0.26)
    body.cyl(furShade,s*1.05,1.05,-0.15,0.68,1.25,10)
    // Cute front paws reaching forward
    body.box(fur,s*0.98,2.15,1.28,0.52,0.48,1.15)
    if(detail) body.box(innerEar,s*0.98,2.08,1.86,0.36,0.26,0.14)
  }

  // 2. Plump bunny-dragon torso (fluffy cream belly + team dragon scale back)
  body.loft(fur,ring(0.75,2.2,2.5,.55,0.1),ring(1.85,2.75,2.95,.65,0.25))
  body.loft(fur,ring(1.85,2.75,2.95,.65,0.25),ring(3.25,2.15,2.35,.55,0.45))
  // Team-colored scarf/collar + scaly back plates
  body.cyl(team,0,3.22,0.52,1.12,0.34,12)
  body.box(dragonScale,0,2.15,-0.92,1.65,1.85,0.85)

  // 3. Long S-curved scaly dragon tail + dorsal spikes (matching drawing!)
  const tailSegs=[
    [0,1.25,-1.55,0.72],[0.38,1.05,-2.45,0.6],[0.95,1.15,-3.35,0.48],
    [0.65,1.55,-4.25,0.38],[-0.15,1.95,-4.95,0.28],[-0.65,2.25,-5.55,0.18]
  ]
  for(let i=0;i<tailSegs.length;i++) {
    const [tx,ty,tz,r]=tailSegs[i]
    body.cyl(i%2?dragonScale:team,tx,ty,tz,r,0.95,9,'z')
    // Dorsal dragon spikes down the spine & tail
    body.box(spikeCol,tx,ty+r+0.26,tz,0.2,0.62,0.36,-0.32,0,0)
  }
  // Upper-back spikes along neck/shoulders
  for(let i=0;i<4;i++) {
    body.box(spikeCol,0,2.0+i*0.42,-1.18+i*0.22,0.22,0.52,0.34,-0.55,0,0)
  }

  // 4. Adorable oversized bunny head (mounted on neck pivot, swivels with aim!)
  head.loft(fur,ring(-0.55,1.75,1.75,.48,0),ring(0.18,2.35,2.35,.62,0.08))
  head.loft(fur,ring(0.18,2.35,2.35,.62,0.08),ring(0.95,1.82,1.85,.5,0.02))
  // Cute snout, pink bunny nose & cheeks
  head.box(fur,0,-0.08,1.22,1.08,0.66,0.58)
  head.box(innerEar,0,0.05,1.54,0.36,0.24,0.16)
  // Fiery mouth opening underneath nose
  head.box(0x8e2418,0,-0.28,1.42,0.62,0.22,0.22)
  // Huge glossy cartoon eyes + bright white sparkles ("nagyon cuki!!")
  for(const s of [-1,1]) {
    head.cyl(0x171a20,s*0.56,0.34,1.12,0.34,0.2,12,'z')
    head.cyl(0xffffff,s*0.56+s*0.09,0.44,1.22,0.11,0.08,8,'z')
    head.cyl(0xffffff,s*0.56-s*0.08,0.24,1.22,0.06,0.06,6,'z')
    head.box(innerEar,s*0.86,0.02,1.04,0.28,0.16,0.14)
    // Whiskers
    for(const wy of [-0.06,0.08]) {
      head.rod(dark,[s*0.55,wy,1.35],[s*1.55,wy+0.08,1.32],.028,5)
    }
  }
  // Spiky dragon tuft on forehead
  head.box(spikeCol,0,1.05,0.35,0.26,0.48,0.42,0.25,0,0)

  // Two HUGE bunny ears: right ear tall & perky, left ear adorably flopped at tip!
  // Right ear (-X in facing +Z? Remember +X is left when facing +Z!)
  head.box(fur,-0.56,1.88,-0.05,0.48,1.85,0.36,-0.12,0,0.16)
  head.box(innerEar,-0.56,1.86,0.11,0.26,1.45,0.12,-0.12,0,0.16)
  // Left ear (+X) — rises then flops playfully outward like the sketch
  head.box(fur,0.58,1.58,-0.05,0.48,1.18,0.36,-0.08,0,-0.22)
  head.box(innerEar,0.58,1.56,0.11,0.26,0.92,0.12,-0.08,0,-0.22)
  head.box(fur,0.96,2.12,0.22,0.46,0.92,0.34,0.65,0,-0.78)
  head.box(innerEar,0.98,2.04,0.34,0.24,0.66,0.12,0.65,0,-0.78)

  // 5. Shoulder Bazooka ("van neki egy bazooka" — mounted on right side, moves with head aim!)
  const bx=-1.42, by=-0.55
  bazooka.cyl(bazookaCol,bx,by,0.45,0.24,3.25,12,'z')
  bazooka.cyl(dark,bx,by,-1.25,0.33,0.48,12,'z')
  bazooka.cyl(metal,bx,by,2.08,0.27,0.18,12,'z')
  bazooka.cyl(0xd9482e,bx,by,2.24,0.19,0.42,10,'z')
  bazooka.box(dark,bx,by-0.34,0.65,0.14,0.42,0.22)
  bazooka.box(metal,bx,by+0.34,1.55,0.08,0.28,0.14)

  // 6. Articulated Dragon Wings (pivoted at shoulder blades for smooth flapping!)
  const buildWing=(m,sign)=>{
    m.rod(dragonScale,[0,0,0],[sign*1.75,0.85,-0.55],.11,7)
    m.rod(dragonScale,[sign*1.75,0.85,-0.55],[sign*3.15,0.25,-1.25],.085,6)
    m.rod(dragonScale,[sign*1.75,0.85,-0.55],[sign*2.45,-0.65,-1.05],.07,6)
    m.tri(wingMem,[0,0,0],[sign*1.75,0.85,-0.55],[sign*2.45,-0.65,-1.05])
    m.tri(wingMem,[0,0,0],[sign*2.45,-0.65,-1.05],[0,-0.9,-0.25])
    m.tri(wingMem,[sign*1.75,0.85,-0.55],[sign*3.15,0.25,-1.25],[sign*2.45,-0.65,-1.05])
    // Double-sided membrane
    m.tri(wingMem,[sign*2.45,-0.65,-1.05],[sign*1.75,0.85,-0.55],[0,0,0])
    m.tri(wingMem,[0,-0.9,-0.25],[sign*2.45,-0.65,-1.05],[0,0,0])
    m.tri(wingMem,[sign*2.45,-0.65,-1.05],[sign*3.15,0.25,-1.25],[sign*1.75,0.85,-0.55])
  }
  buildWing(leftWing,1)
  buildWing(rightWing,-1)

  return [body.geometry(),head.geometry(),bazooka.geometry(),leftWing.geometry(),rightWing.geometry()]
}

// Spy Turtle: domed paneled turtle shell, 4 sturdy legs with cute toes,
// round spy glasses and detective fedora hat — straight from the drawing!
function spyTurtleModel(color,detail) {
  const team=pigment(color,1.25)
  const shellMain=0x587943
  const shellDark=0x3c562c
  const shellLite=0x739657
  const plastron=0xc8b885
  const skin=0x7fa45a
  const skinDark=0x638443
  const toeCol=0xb8c48d
  const hatDark=0x2a313a
  const hatBrim=0x20262e
  const glassFrame=0x171b20
  const lens=0x9ce2ff
  const brass=0x9a8450

  const body=new Model(), head=new Model(), dart=new Model(), legsA=new Model(), legsB=new Model()

  // 1. Flat shell rim / plastron lip (signature horizontal shelf in the drawing!)
  body.loft(plastron,ring(1.82,3.4,5.0,.85,0),ring(2.08,3.95,5.75,.95,0))
  body.loft(shellDark,ring(2.08,3.95,5.75,.95,0),ring(2.3,3.85,5.55,.92,0))
  // 2. High-domed paneled turtle shell
  body.loft(shellMain,ring(2.3,3.75,5.35,.9,0),ring(3.25,3.2,4.5,.82,0))
  body.loft(shellMain,ring(3.25,3.2,4.5,.82,0),ring(4.15,2.25,3.15,.6,0))
  body.loft(shellLite,ring(4.15,2.25,3.15,.6,0),ring(4.65,1.15,1.55,.32,0))
  // Bold geometric scute plates & team-colored side spy badges
  body.box(shellDark,0,4.56,0,1.05,0.22,1.35)
  for(const z of [-1.45,0,1.45]) {
    body.box(shellLite,0,3.92-Math.abs(z)*0.22,z,1.35,0.26,0.95,z*0.24,0,0)
  }
  for(const s of [-1,1]) {
    body.box(shellDark,s*1.45,3.12,0.05,0.24,1.1,1.7,0,0,s*0.42)
    body.box(team,s*1.58,2.95,0.05,0.14,0.52,1.2,0,0,s*0.42)
    body.box(shellLite,s*1.25,3.02,1.55,0.22,0.95,1.05,0.25,s*0.35,s*0.38)
    body.box(shellLite,s*1.25,3.02,-1.55,0.22,0.95,1.05,-0.25,-s*0.35,s*0.38)
  }
  // Cute stubby turtle tail at rear
  body.cyl(skinDark,0,1.88,-2.95,0.24,0.75,7,'z')
  // Secret folded house-roof hatch detail on top of shell
  if(detail) {
    body.box(0x9e4b35,0,4.72,-0.15,0.42,0.12,0.62)
  }

  // 3. Four chunky columnar turtle legs with 3 cute scalloped toes (pivoted at y=2.0 in drive.js)
  const addLeg=(m,lx,lz)=>{
    // Leg column relative to hip pivot y=2.0 (extends down from 0.1 to -1.96)
    m.loft(skin,ring(-1.96,0.88,0.95,.22,lz).map(([x,y,z])=>[x+lx,y,z]),
      ring(0.05,0.78,0.86,.2,lz).map(([x,y,z])=>[x+lx,y,z]))
    // 3 adorable little toes along the front edge of each foot
    for(const tx of [-0.26,0,0.26]) {
      m.box(toeCol,lx+tx,-1.84,lz+0.44,0.2,0.24,0.26)
    }
  }
  // Alternating walking pairs: A = front-left + back-right, B = front-right + back-left
  addLeg(legsA,1.18,1.52)
  addLeg(legsA,-1.18,-1.52)
  addLeg(legsB,-1.18,1.52)
  addLeg(legsB,1.18,-1.52)

  // 4. Friendly smiling turtle head wearing round spy glasses & detective hat (pivots at (0,2.25,2.95))
  head.cyl(skinDark,0,-0.08,-0.28,0.42,0.85,9,'z')
  head.loft(skin,ring(-0.55,1.25,1.28,.36,0.35),ring(0.15,1.62,1.64,.46,0.42))
  head.loft(skin,ring(0.15,1.62,1.64,.46,0.42),ring(0.75,1.22,1.25,.35,0.35))
  // Cute nose & happy spy smile
  head.box(skinDark,0,-0.02,1.26,0.24,0.16,0.16)
  head.box(0x2a3326,0,-0.26,1.19,0.56,0.08,0.12)
  // Round spy spectacles (frames + shiny lenses + bridge + temples!)
  head.box(glassFrame,0,0.22,1.24,0.34,0.07,0.08)
  for(const s of [-1,1]) {
    head.cyl(glassFrame,s*0.36,0.22,1.22,0.29,0.12,14,'z')
    head.cyl(lens,s*0.36,0.22,1.26,0.22,0.08,12,'z')
    head.cyl(0x161b22,s*0.36,0.22,1.29,0.08,0.06,8,'z')
    head.box(glassFrame,s*0.74,0.22,0.82,0.07,0.07,0.86)
  }
  // Classic dark detective spy hat / fedora perched on top of head!
  head.loft(hatBrim,ring(0.7,1.72,1.88,.48,0.32),ring(0.84,1.68,1.84,.46,0.32))
  head.loft(hatDark,ring(0.84,1.14,1.28,.3,0.3),ring(1.06,1.1,1.22,.28,0.3))
  // Team-colored spy hatband
  head.loft(team,ring(0.86,1.17,1.31,.3,0.3),ring(1.02,1.15,1.29,.3,0.3))
  // Pinched fedora crown
  head.loft(hatDark,ring(1.02,1.08,1.2,.28,0.3),ring(1.52,0.82,0.94,.22,0.26))
  head.box(hatBrim,0,1.52,0.26,0.18,0.1,0.78)

  // 5. Concealed mini silenced spy-dart nozzle tucked below right cheek
  dart.cyl(brass,-0.78,-0.32,0.55,0.11,1.35,8,'z')
  dart.cyl(hatBrim,-0.78,-0.32,1.28,0.14,0.28,8,'z')

  return [body.geometry(),head.geometry(),dart.geometry(),legsA.geometry(),legsB.geometry()]
}

// Disguised Spy Turtle house: pure Hungarian village house for enemies,
// plus a sneaky rotating chimney spy-periscope & subtle team trim for allies!
export function spyHouseModel(houseKind=0,color=null,detail=true,ally=false) {
  const kind=Math.max(0,Math.min(5,houseKind|0))
  const houseGeo=houseModel(kind,detail)
  if(!ally) return [houseGeo]
  const team=pigment(color||'#418fc1',1.25)
  const w=kind%2?8.6:9.3, d=kind%3===0?10.3:9.5
  const levels=kind===2||kind===5?2:1
  const h=levels*3.1+.63, rise=kind===3?3.7:2.6
  // Rotating spy periscope peeking out of the chimney (mounted at chimney top)
  const peri=new Model()
  peri.cyl(0x2a313a,0,0.85,0,0.18,1.7,10)
  peri.box(0x2a313a,0,1.78,0.22,0.44,0.42,0.68)
  peri.cyl(0x7de6ff,0,1.78,0.56,0.16,0.1,10,'z')
  peri.box(team,0,1.42,0,0.48,0.16,0.48)
  // Tiny detective hat on top of the spy periscope!
  peri.box(0x20262e,0,2.04,0.18,0.66,0.08,0.72)
  peri.box(0x2f3842,0,2.22,0.18,0.42,0.3,0.46)
  // Subtle team-colored doorstep mat on the house base
  const badge=new Model()
  badge.box(team,0,0.15,d/2+0.55,2.4,0.16,1.1)
  return [houseGeo,peri.geometry(),badge.geometry(),{px:w*.28,py:h+rise*.56+1.4,pz:-d*.25}]
}

export function vehicleModel(kind,color,detail) {
  if(kind==='heli') return heliModel(color,detail)
  if(kind==='dragonbunny') return dragonBunnyModel(color,detail)
  if(kind==='spyturtle') return spyTurtleModel(color,detail)
  const team=pigment(color,1.4), armor=pigment(0x7d8268).lerp(pigment(color),.315)
  const body=new Model(), head=new Model(), barrelParts=new Model()
  const heavy=kind==='heavy'||kind==='gun'
  if(kind==='gun') gunBase(body,armor,team)
  else hull(body,armor,team,heavy,detail)
  turret(head,armor,team,heavy,detail)
  barrel(barrelParts,armor,team,heavy,kind==='scout')
  return [body.geometry(),head.geometry(),barrelParts.geometry()]
}

// Bombed-out rubble mound replacing destroyed buildings in 3D
export function rubbleModel(large=false) {
  const m=new Model(), rnd=randomSequence(large?919:613)
  const s=large?1.48:1
  const plaster=0xd4c7ad, soot=0x35312c, stone=0x6f685c, tile=0x964b35, wood=0x4f3829
  // Charred foundation slab
  m.box(soot,0,.12,0,9.4*s,.42,9.8*s)
  // Broken corner wall stubs
  m.box(plaster,-4.1*s,.85,-3.6*s,.55*s,1.9,2.8*s,0,0,.08)
  m.box(plaster,-2.9*s,.65,-4.6*s,2.6*s,1.5,.55*s,-.06,0,0)
  m.box(stone,3.9*s,.62,3.4*s,.6*s,1.45,2.5*s,0,0,-.1)
  // Central heap of broken masonry, roof tiles and splintered beams
  for(let i=0;i<(large?26:18);i++){
    const a=rnd()*tau, r=rnd()*4.2*s
    const x=Math.cos(a)*r, z=Math.sin(a)*r
    const h=.35+(1-r/(4.6*s))*1.15*rnd()
    const w=(.9+rnd()*1.6)*s*.85, d=(.8+rnd()*1.5)*s*.85
    const col=i%4===0?tile:i%3===0?plaster:i%2===0?stone:soot
    m.box(col,x,h*.5,z,w,h,d,(rnd()-.5)*.45,rnd()*tau,(rnd()-.5)*.45)
  }
  for(let i=0;i<(large?8:5);i++){
    const x=(rnd()-.5)*6*s, z=(rnd()-.5)*6*s
    m.box(wood,x,.95+rnd()*.5,z,.24,.22,(3.2+rnd()*2.2)*s,(rnd()-.5)*.5,rnd()*tau,(rnd()-.5)*.6)
  }
  return m.geometry()
}

// Sculpted 3D shell crater bowl + raised dirt rim (unit radius, unit depth)
export function craterModel() {
  const segs=22
  const rings=[
    {r:0,    y:0.05, col:0x1b1713},
    {r:0.58, y:0.09, col:0x342a21},
    {r:0.98, y:0.34, col:0x5f4d37},
    {r:1.40, y:0.02, col:0x766e4e}
  ]
  const pts=[], cols=[]
  const pushVert=(x,y,z,c)=>{pts.push(x,y,z);cols.push(c.r,c.g,c.b)}
  const rnd=randomSequence(409)
  const jitter=Array.from({length:segs},()=>0.9+rnd()*0.22)
  const ringPt=(ri,si)=>{
    const a=(si%segs)*tau/segs
    const j=ri===0?1:jitter[si%segs]
    const r=rings[ri].r*j
    const y=rings[ri].y*(ri===2?j:1)
    return [Math.cos(a)*r,y,Math.sin(a)*r,pigment(rings[ri].col)]
  }
  for(let ri=0;ri<rings.length-1;ri++){
    for(let si=0;si<segs;si++){
      const a=ringPt(ri,si), b=ringPt(ri,si+1), c=ringPt(ri+1,si+1), d=ringPt(ri+1,si)
      if(ri===0){
        pushVert(a[0],a[1],a[2],a[3]);pushVert(c[0],c[1],c[2],c[3]);pushVert(d[0],d[1],d[2],d[3])
      }else{
        pushVert(a[0],a[1],a[2],a[3]);pushVert(b[0],b[1],b[2],b[3]);pushVert(c[0],c[1],c[2],c[3])
        pushVert(a[0],a[1],a[2],a[3]);pushVert(c[0],c[1],c[2],c[3]);pushVert(d[0],d[1],d[2],d[3])
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pts,3))
  g.setAttribute('color',new T.Float32BufferAttribute(cols,3))
  g.computeVertexNormals()
  return g
}

// Irregular masonry/dirt chunk for flying debris particles
export function debrisModel() {
  const m=new Model()
  m.box(0xffffff,0,0,0,1.0,0.62,0.84,0.2,0.4,0.15)
  return m.geometry()
}
