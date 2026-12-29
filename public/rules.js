export const LOADOUT_SLOTS=4
export const DEFAULT_LOADOUT=['tank','scout','heavy','gun']
export const RECOMMENDED_LOADOUT=['tank','heli','dragonbunny','spyturtle']

export const TYPES={
  tank:{
    name:'Medium tank',
    shortName:'Medium',
    category:'ground',
    role:'Frontline Armor',
    strengths:'Balanced firepower, armor & street mobility',
    description:'Reliable main battle tank built for village street fighting and open-field pushes. Solid armor and a punchy cannon make it the backbone of any assault.',
    abilities:['Regen shield (45)','Captures sectors & factories','Flanking damage (+32% rear)','Demolishes buildings'],
    cost:1040,seconds:16,drain:65,hp:145,shield:45,speed:20,range:540,sight:810,reload:3.3,damage:29
  },
  scout:{
    name:'Scout',
    shortName:'Scout',
    category:'ground',
    role:'Fast Recon',
    strengths:'Highest ground speed & long-range optics',
    description:'Light armored recon car that races along main roads to clear fog of war, claim neutral white supply points early, and spot enemy armies for allies.',
    abilities:['Long-range optics (1190m)','Fastest ground unit','Captures sectors & factories'],
    cost:600,seconds:10,drain:60,hp:90,shield:0,speed:26,range:410,sight:1190,reload:2.5,damage:16
  },
  heavy:{
    name:'Heavy tank',
    shortName:'Heavy',
    category:'ground',
    role:'Breakthrough Siege',
    strengths:'Thickest armor & devastating siege cannon',
    description:'Heavily plated assault tank carrying a high-velocity cannon. Slow on hills, but breaks fortified gun lines, shatters buildings, and anchors pushes.',
    abilities:['Heavy armor (230 HP)','Regen shield (80)','High-explosive siege rounds','Captures sectors & factories'],
    cost:2000,seconds:25,drain:80,hp:230,shield:80,speed:14,range:610,sight:720,reload:4.7,damage:48
  },
  gun:{
    name:'Gun bunker',
    shortName:'Bunker',
    category:'defense',
    role:'Static Fortification',
    strengths:'Longest cannon reach & sturdy emplacement',
    description:'Sandbagged fixed artillery turret placed around owned factories and sectors. Locks down approaches and fires upward at low-flying helicopters.',
    abilities:['Longest range (640m)','Anti-air capable','Placed near owned points'],
    fixed:true,
    cost:780,seconds:12,drain:65,hp:190,shield:0,speed:0,range:640,sight:830,reload:3.5,damage:32
  },
  heli:{
    name:'Vietnam Gunship',
    shortName:'Gunship',
    category:'air',
    role:'1970s Air Cavalry',
    badge:'NEW',
    strengths:'Flies over lakes & roofs · Twin weapon systems',
    description:'Classic 1970s Vietnam-era gunship helicopter armed with a rapid-fire chin machine gun and twin side-mounted missile launcher pods. Swoops straight over water, hills, and rooftops.',
    abilities:['Max 1 per army','Flies over lakes & buildings','Chin Machine Gun (Click / Space)','Twin Missile Pods (Right-Click / Q)'],
    air:true,
    maxCount:1,
    cruiseAlt:18,
    minAlt:8,
    maxAlt:65,
    cost:1680,seconds:21,drain:80,hp:120,shield:0,speed:32,range:460,sight:1050,reload:0.45,damage:5,
    altDamage:34,altReload:6.5,altRange:520,altSplash:24
  },
  dragonbunny:{
    name:'Dragon Bunny',
    shortName:'Dragon Bunny',
    category:'special',
    role:'Mythic Hybrid · Cuki & Veszélyes',
    badge:'NEW',
    strengths:'Fastest · Low-altitude flutter flight · Bazooka + Fire Breath',
    description:'Large half-dragon, half-bunny—very cute, very dangerous! Bounds and flutters quickly over lakes and rooftops with low health, firing an explosive bazooka from afar and scorching close enemies with dragon fire breath.',
    abilities:['Max 1 per army','Flutters & glides over water/roofs (E/C)','Explosive Bazooka (Click / Space)','Close-range Fire Breath (Right-Click / Q)'],
    glider:true,
    maxCount:1,
    cruiseAlt:4,
    minAlt:0,
    maxAlt:26,
    cost:1440,seconds:18,drain:80,hp:78,shield:0,speed:35,range:480,sight:960,reload:2.8,damage:38,splash:18,
    flameDamage:15,flameReload:0.35,flameRange:105
  },
  spyturtle:{
    name:'Spy Turtle',
    shortName:'Spy Turtle',
    category:'special',
    role:'Covert Recon & Forward Spawn',
    badge:'NEW',
    strengths:'Village house disguise · 1800m vision · Covert vehicle spawn',
    description:'A clever turtle in spy glasses and a detective hat! Crawl into position, stop, and enter Spy Mode to disguise as a village house—revealing a massive area on the map and spawning vehicles behind enemy lines.',
    abilities:['Max 2 per army','Spy Mode: house disguise (X)','Massive 1800m spy vision','Forward vehicle spawn point'],
    spy:true,
    maxCount:2,
    spySight:1800,
    spyReveal:90,
    spyScoutReveal:150,
    cost:1350,seconds:18,drain:75,hp:220,shield:0,speed:13,range:360,sight:760,reload:2.4,damage:14
  }
}

export const VEHICLE_ORDER=Object.keys(TYPES)

export function validLoadout(list){
  if(!Array.isArray(list)||list.length<1||list.length>LOADOUT_SLOTS)return false
  const seen=new Set()
  let hasGroundMobile=false
  for(const k of list){
    if(typeof k!=='string'||!Object.hasOwn(TYPES,k)||seen.has(k))return false
    seen.add(k)
    if(!TYPES[k].fixed&&!TYPES[k].air)hasGroundMobile=true
  }
  return hasGroundMobile
}

export const SHIELD={delay:4,regen:8}
export const MARK={cap:8,kinds:['rally','danger','meet']}
export const ECON={
  startReserves:1000,
  baseStorage:1500,
  sectorStorage:250,
  factoryStorage:500,
  baseIncome:[115,85,85],
  sectorIncome:35,
  factoryIncome:70,
  baseCapacity:[3,2,2],
  sectorCapacity:1,
  factoryCapacity:2,
  baseUnitCap:10,
  sectorUnitCap:3,
  factoryUnitCap:5,
  maxQueue:8
}
export const LIMIT=ECON.baseUnitCap, MAX_UNIT_CAP=40, GUN_LIMIT=6, BUILD_RADIUS=460, CAP_RADIUS=135, AOE=160, COOLDOWN=70

export const PICKUP={
  bombCount:22,
  droneCount:16,
  collectRadius:18,
  respawn:22,
  minSpacing:190,
  baseClearance:250
}

export const BOMB={
  cap:3,
  radius:90,
  damageMax:95,
  damageMin:35,
  cooldown:4,
  houseDamage:65,
  craterR:12,
  craterDepth:1.9
}

export const DRONE={
  cap:2,
  speed:38,
  launchAlt:8,
  minAlt:4,
  maxAlt:90,
  pitchMin:-1.05,
  pitchMax:0.75,
  duration:16,
  sight:260,
  hitRadius:7,
  buildingPad:2,
  blastRadius:28,
  damageMax:70,
  damageMin:25,
  houseDamage:40,
  craterR:6.5,
  craterDepth:1.2
}
