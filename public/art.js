const paths={
  book:'<path d="M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15"/>',
  vol:'<path d="M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14"/>',
  mute:'<path d="M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6"/>',
  full:'<path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/>',
  people:'<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-8 14-8 14 0M16 5q5 3 0 6m2 3q4 1 4 6"/>',
  play:'<path d="M6 4l13 8-13 8Z" fill="currentColor"/>',
  pause:'<path d="M7 5v14M17 5v14" stroke-width="2.6"/>',
  plus:'<path d="M4 12h16M12 4v16"/>',
  minus:'<path d="M4 12h16"/>',
  close:'<path d="M5 5l14 14m0-14L5 19"/>',
  arrow:'<path d="M4 12h16m-7-7 7 7-7 7"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
  pin:'<circle cx="12" cy="12" r="7"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/><circle cx="12" cy="12" r="1"/>',
  flag:'<path d="M5 22V3h8l1 3h7v10h-8l-1-3H5"/>',
  cube:'<path d="M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10M8 5l9 5"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M5 16H3V3h13v2"/>',
  exit:'<path d="M10 3H4v18h6m4-15 6 6-6 6m5-6H8"/>',
  chevron:'<path d="m9 6 6 6-6 6"/>',
  join:'<path d="M14 4h6v16h-6m-4-13 5 5-5 5m5-5H2"/>',
  focus:'<path d="m3 9 9-6 9 6-9 6zM3 14l9 6 9-6"/>',
  map:'<path d="m2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17M15 5v17"/>',
  stop:'<rect x="5" y="5" width="14" height="14"/>',
  aim:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m3 3 4 4m14 14-4-4M3 21l4-4M21 3l-4 4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  chart:'<path d="M4 19h16M7 15v-4m5 4V7m5 8v-6"/>',
  trophy:'<path d="M8 21h8m-4-4v4M6 4h12v5a6 6 0 0 1-12 0V4Zm0 2H3v2a3 3 0 0 0 3 3m12-5h3v2a3 3 0 0 1-3 3"/>'
}
export function icon(name){
  return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[name]+'</svg>'
}
const marks=[
  '<path d="M12 42V27l9-6v6l9-6v6l7-5 1-10h5l1 30z"/><path fill="#285777" d="M16 31h5v5h-5zm9 0h5v5h-5zm9 0h5v5h-5z"/><path d="M14 45h28l-14 7z"/>',
  '<path d="M28 10 15 28h7l-10 12h32L34 28h7zM25 42h6v7h-6z"/><path d="M12 22 5 34h4l-3 6h4l8-10h-6l4-5zM44 22l7 12h-4l3 6h-4l-8-10h6l-4-5z"/>',
  '<circle cx="38" cy="19" r="6"/><path d="m6 42 17-28 11 18 5-6 12 16z"/><path fill="#2c674d" d="m23 22 6 10-6-3-6 4zM14 44h28l-14 8z"/>'
]
const colors=[['#418fc1','#184468'],['#dc6047','#872e29'],['#4da27b','#1b5643']]
let serial=0
export function shield(n){
  const id='s'+(++serial),[a,b]=colors[n]
  return '<svg viewBox="0 0 56 65" class="shield" aria-hidden="true"><defs><linearGradient id="'+id+'" x2=".35" y2="1"><stop stop-color="'+a+'"/><stop offset="1" stop-color="'+b+'"/></linearGradient></defs><path d="M1 5 28 1l27 4v27Q55 50 28 64 1 50 1 32Z" fill="#202820" stroke="#1b241f" stroke-width="2"/><path d="M3 6 28 3l25 3v26Q53 49 28 61 3 49 3 32Z" fill="url(#'+id+')" stroke="#e8dab4" stroke-width="2.3"/><path d="M6 9 28 6l22 3v22Q50 47 28 57 6 47 6 31Z" fill="none" stroke="#f8efcc" opacity=".58"/><g fill="#fff5d5">'+marks[n]+'</g><path fill="#fff" opacity=".08" d="M4 8 28 4v54Q4 47 4 32Z"/></svg>'
}
export function vehicle(kind){
  if(kind==='spyturtle'){
    return '<svg class="vehicle" viewBox="0 0 52 34" fill="currentColor" aria-hidden="true">'
      // Domed geometric turtle shell + flat horizontal rim
      +'<path d="M9 19.5C11 10.5 17 7.5 23.5 7.5c6.5 0 11 4.2 12.8 12H9z"/>'
      +'<path d="M16 10l4 4.5-2.5 5M24 8.2v6.3l4.5 5M30 11l-3.5 3.5" fill="none" stroke="#182523" stroke-width="1.35" stroke-linejoin="round"/>'
      +'<rect x="7" y="18.8" width="31" height="2.8" rx="1.4"/>'
      // Four sturdy columnar legs with cute scalloped toes
      +'<path d="M10.5 21.5h4.2v8.8h-4.2zM17.2 21.5h4.2v8.8h-4.2zM24.2 21.5h4.2v8.8h-4.2zM31.2 21.5h4.2v8.8h-4.2z"/>'
      +'<path d="M11.4 30.3v-1.8m1.2 1.8v-1.8m1.2 1.8v-1.8M18.1 30.3v-1.8m1.2 1.8v-1.8m1.2 1.8v-1.8M25.1 30.3v-1.8m1.2 1.8v-1.8m1.2 1.8v-1.8M32.1 30.3v-1.8m1.2 1.8v-1.8m1.2 1.8v-1.8" stroke="#182523" stroke-width=".9"/>'
      // Friendly round turtle head
      +'<circle cx="42.5" cy="17.8" r="5"/>'
      // Detective spy hat perched on top of head
      +'<path d="M36.5 13.4h12v1.6h-12zM38.5 13.4l1-4.2h6l1 4.2z"/>'
      // Cute round spy spectacles & smile
      +'<circle cx="41.2" cy="17.4" r="1.45" fill="#182523"/><circle cx="44.7" cy="17.4" r="1.45" fill="#182523"/>'
      +'<circle cx="41.2" cy="17.4" r=".7" fill="#9ce2ff"/><circle cx="44.7" cy="17.4" r=".7" fill="#9ce2ff"/>'
      +'<path d="M41.3 20.1q1.7 1.2 3.4 0" fill="none" stroke="#182523" stroke-width="1.15" stroke-linecap="round"/>'
      +'</svg>'
  }
  if(kind==='dragonbunny'){
    return '<svg class="vehicle" viewBox="0 0 52 34" fill="currentColor" aria-hidden="true">'
      // Tall bunny ears (one upright, one cute flopped tip)
      +'<path d="M26 11c-1.5-4.5-1-9 1.3-9.5 1.8-.4 2.8 3.6 2.3 8.5z"/>'
      +'<path d="M22.5 11.5c-2.5-4-4.5-7.5-7-6.5-1.5.6-.8 3.2 1.2 4.4l-1.5 2.1c2.2.2 4.5 1.1 6.2 2.2z"/>'
      // Spiky curled dragon tail + back spines
      +'<path d="M18 22c-5 2-9 5.5-12 3.5-2.2-1.5-1.2-5 1.8-5.2-1.5-1.5-1-3.5 1-3.5-1.2-1.6-.2-3.3 1.8-3l2 2.4c-1.5 2-.8 4.4 2.5 3.6z"/>'
      +'<path d="M17.5 14l-3.2-1.8 2.4 3.5-3.2-.6 2.5 3-3 .5 2.8 2z"/>'
      // Small dragon wing
      +'<path d="M20 17l-7-6.5 3.5 1.2-1.5-3 6 4.8z" opacity=".88"/>'
      // Cute round bunny head & plump body
      +'<ellipse cx="27.5" cy="14" rx="5.6" ry="5"/>'
      +'<ellipse cx="23.5" cy="23" rx="6.2" ry="6"/>'
      // Cute big eye sparkle cutout
      +'<circle cx="29.6" cy="13.2" r="1.45" fill="#182523"/>'
      +'<circle cx="30.1" cy="12.7" r=".5" fill="currentColor"/>'
      // Fire breath flame from mouth
      +'<path d="M33.2 15.2c3-1.4 6.5-1.6 9.8-.4-1.8 1.1-1.2 2.3 1.2 2.7-3.4 1.6-7.6 1.6-11 .2z" fill="#ff9e32"/>'
      // Shoulder bazooka held forward
      +'<path d="M24 20.5h18.5v3.2H24zM22 19.6l2.5 1v3l-2.5 1zM31 23.7h2.5v3H31z"/>'
      // Feet
      +'<ellipse cx="20.5" cy="29.5" rx="3.4" ry="1.8"/><ellipse cx="27.5" cy="29.5" rx="3.4" ry="1.8"/>'
      +'</svg>'
  }
  if(kind==='heli'){
    return '<svg class="vehicle" viewBox="0 0 52 34" fill="currentColor" aria-hidden="true">'
      // Sweeping overhead main rotor & mast
      +'<path d="M5 6.5h41v2H5zM25 8h3v4h-3z"/>'
      // Tail boom, vertical fin & tail rotor
      +'<path d="M2 12l3-4h3l-1 6h12v4H6l-3-2z"/>'
      +'<circle cx="4.5" cy="11.5" r="2.8" fill="none" stroke="currentColor" stroke-width="1.3"/>'
      // Classic Huey/Cobra rounded cabin fuselage
      +'<path d="M18 11.5h15c5 0 9.5 3.2 11 7.2.4 1.2-.2 2.8-1.6 3.3H18l-2-3.5v-4.5z"/>'
      // Tinted greenhouse canopy cutout
      +'<path d="M31 13.3h4.5c2.8 0 5.3 1.7 6.3 4.2H31z" fill="#182523"/>'
      // Side missile launcher pod (stub wing + tubes)
      +'<rect x="23" y="18.2" width="11" height="4.2" rx="1" fill="#182523"/>'
      +'<path d="M24.2 19.3h8.6v2h-8.6z" fill="currentColor" opacity=".88"/>'
      // Chin machine gun barrel
      +'<path d="M41.5 21.2l8.5 2-.5 1.7-8.5-2z"/>'
      // Twin landing skids & struts
      +'<path d="M21 22v5.5M34 22v5.5M16 28h25c1.6 0 2.7-.7 3.3-1.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
      +'</svg>'
  }
  const body={
    tank:'M14 11H26L31 16H40L45 22H6L10 16H14ZM26 12V9L48 7V10Z',
    scout:'M16 12H26L30 17H37L43 22H8L12 17H16ZM25 12L45 10V12L25 14Z',
    heavy:'M9 10L13 7H29L35 15H42L48 22H3L7 15H11ZM26 8H50V12H26Z',
    gun:'M6 25V17L10 11H41L46 17V25L49 29H3ZM25 18L50 12V16L25 21Z'
  }[kind]
  return '<svg class="vehicle" viewBox="0 0 52 34" fill="currentColor" aria-hidden="true"><path d="'+body+'"/>'+(kind==='gun'?'<path d="M12 16h10v4H12z" fill="#182523"/>':'<rect x="6" y="24" width="39" height="7" rx="3.5"/><path d="M11 27.5h29" stroke="#1b2623" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 5"/>')+'</svg>'
}
