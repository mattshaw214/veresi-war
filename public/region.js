export const SIZE=6000
export const project=(lat,lon)=>[Math.round(3000+(lon-19.301)*75130),Math.round(3000-(lat-47.653)*111185)]
const point=(name,lat,lon,color)=>{
  const [x,z]=project(lat,lon)
  return {x,z,name,color,base:!!color}
}
export const BASES=[
  point('Veresegyház',47.655235,19.2868815,'#2c78ac'),
  point('Erdőkertes',47.6702447,19.308359,'#b84434'),
  point('Szada',47.6363332,19.3116981,'#328360')
]
export const POINTS=[...BASES,
  point('Revetek',47.6700557,19.2875212),
  point('Hegyek',47.6606434,19.3044263),
  point('Öreghegy',47.6476651,19.306881),
  point('Margita',47.6447091,19.3304097),
  point('Ivacs',47.6418413,19.2740521),
  point('Bódis-hegy',47.6510948,19.3214177)
]
