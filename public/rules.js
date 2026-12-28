export const TYPES={
  tank: {name:'Medium tank',cost:1040,seconds:16,drain:65,hp:145,speed:20,range:540,sight:810,reload:3.3,damage:29},
  scout:{name:'Scout',cost:600,seconds:10,drain:60,hp:90,speed:26,range:410,sight:1190,reload:2.5,damage:16},
  heavy:{name:'Heavy tank',cost:2000,seconds:25,drain:80,hp:230,speed:14,range:610,sight:720,reload:4.7,damage:48},
  gun:  {name:'Gun bunker',cost:780,seconds:12,drain:65,hp:190,speed:0,range:640,sight:830,reload:3.5,damage:32}
}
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
  maxQueue:8
}
export const LIMIT=14, GUN_LIMIT=6, BUILD_RADIUS=460, CAP_RADIUS=135, AOE=160, COOLDOWN=70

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
