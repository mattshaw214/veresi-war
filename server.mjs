import http from 'node:http'
import os from 'node:os'
import {randomBytes} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {WebSocketServer,WebSocket} from 'ws'
import {Game,validGroups} from './game.mjs'
import {DEFAULT_LOADOUT,validLoadout} from './public/rules.js'

const root=path.dirname(fileURLToPath(import.meta.url))
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'}
const vendor=new Map(['three.module.js','three.core.js'].map(name=>['/vendor/'+name,'node_modules/three/build/'+name]))
for(const font of ['barlow','barlow-condensed'])for(const subset of ['latin','latin-ext'])for(const weight of [400,500,600,700,800,900]){
  const name=font+'-'+subset+'-'+weight+'-normal.woff2'
  vendor.set('/fonts/'+name,'node_modules/@fontsource/'+font+'/files/'+name)
}
async function serve(req,res){
  try{
    if(!['GET','HEAD'].includes(req.method))throw Error()
    let route=new URL(req.url,'http://localhost').pathname
    if(route==='/')route='/index.html'
    const ext=path.extname(route)
    if(!types[ext]||!/^\/[a-zA-Z0-9_./-]+$/.test(route)||route.includes('..'))throw Error()
    const content=await readFile(path.join(root,vendor.get(route)||'public'+route))
    res.writeHead(200,{'Content-Type':types[ext],'Cache-Control':vendor.has(route)?'public,max-age=86400':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'})
    res.end(content)
  }catch{res.writeHead(404);res.end('Not found')}
}
function wifi(){
  const nets=Object.entries(os.networkInterfaces()).sort(([a],[b])=>{
    const pref=n=>n==='en0'?0:n==='en1'?1:/^en\d+$/.test(n)?2:3
    return pref(a)-pref(b)||a.localeCompare(b)
  })
  return nets.flatMap(([,n])=>n).find(n=>n.family==='IPv4'&&!n.internal&&/^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(n.address))?.address
}
const seatOK=n=>Number.isInteger(n)&&n>=0&&n<=2
function send(socket,msg){
  if(socket?.readyState===WebSocket.OPEN&&socket.bufferedAmount<300000)socket.send(JSON.stringify(msg))
}
function listenOn(server,port,host){
  return new Promise((resolve,reject)=>{
    const onErr=e=>{server.off('listening',onOk);reject(e)}
    const onOk=()=>{server.off('error',onErr);resolve(server.address().port)}
    server.once('error',onErr)
    server.once('listening',onOk)
    server.listen(port,host)
  })
}
export async function startServer({port=8745,lan=false}={}){
  const wss=new WebSocketServer({noServer:true,maxPayload:4096})
  const rooms=new Map()
  const attachUpgrade=srv=>srv.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/ws'||(req.headers.origin&&!['http://','https://'].some(p=>req.headers.origin===p+req.headers.host)))return socket.destroy()
    wss.handleUpgrade(req,socket,head,s=>wss.emit('connection',s,req))
  })

  const address=lan?wifi():null
  const servers=[]
  let boundPort=port
  const maxAttempts=port===0?5:15

  for(let attempt=0;attempt<maxAttempts;attempt++){
    const tryPort=port===0?0:port+attempt
    const loopback=http.createServer(serve)
    attachUpgrade(loopback)
    try{
      boundPort=await listenOn(loopback,tryPort,'127.0.0.1')
    }catch(err){
      if(err?.code==='EADDRINUSE'&&attempt<maxAttempts-1)continue
      throw err
    }
    servers.push(loopback)
    if(address){
      const lanSrv=http.createServer(serve)
      attachUpgrade(lanSrv)
      try{
        await listenOn(lanSrv,boundPort,address)
        servers.push(lanSrv)
      }catch(err){
        loopback.close()
        servers.length=0
        if(err?.code==='EADDRINUSE'&&attempt<maxAttempts-1)continue
        throw err
      }
    }
    break
  }

  const url='http://127.0.0.1:'+boundPort
  const lanUrl=address?'http://'+address+':'+boundPort:null
  function lobby(r){
    for(const s of r.seats)if(s?.socket)send(s.socket,{
      type:'lobby',host:r.host,code:r.code,
      seats:r.seats.map(v=>!!v?.socket),
      groups:r.groups,
      loadouts:r.loadouts
    })
  }
  function autoPairCoop(r){
    if(r.game||new Set(r.groups).size!==2)return
    const humans=[0,1,2].filter(i=>r.seats[i]?.socket)
    if(humans.length===2){
      const bot=[0,1,2].find(i=>!r.seats[i]?.socket)
      if(bot!==undefined)r.groups=[0,1,2].map(i=>i===bot?1:0)
    }
  }
  function pushState(r){
    for(const [team,s] of r.seats.entries())if(s?.socket){
      send(s.socket,{type:'state',state:r.game.snapshot(team),host:r.host,connected:r.seats.map(v=>!!v?.socket)})
    }
  }
  function start(r){
    const bots=[0,1,2].filter(team=>!r.seats[team]?.socket)
    r.game=new Game(bots,0,r.groups,r.loadouts)
    pushState(r)
  }
  wss.on('connection',(socket,req)=>{
    let room=null,team=null,last=Date.now(),count=0
    const err=message=>send(socket,{type:'error',message})
    const local=/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host)
    function welcome(){
      const s=room.seats[team]
      send(socket,{type:'seat',team,token:s.token,host:room.host,code:room.code,lanUrl:local?lanUrl:null,solo:room.solo})
      if(room.game)pushState(room)
      else lobby(room)
    }
    function detach(leave=false){
      if(!room||room.seats[team]?.socket!==socket)return
      const seat=room.seats[team]
      seat.socket=null;seat.gone=Date.now()
      if(leave)room.seats[team]=null
      if(room.game){
        room.game.command(team,{type:'drive',id:null})
        if(leave&&room.game.paused&&room.game.pausedBy===team){
          room.game.paused=false;room.game.pausedBy=null
        }
        room.game.sides[team].bot=leave
      }
      if(leave&&team===room.host)room.host=room.seats.findIndex(s=>s?.socket)
      if(!room.seats.some(s=>s?.socket)){
        room.empty=Date.now()
        if(leave)rooms.delete(room.code)
      }else if(room.game)pushState(room)
      else lobby(room)
      room=null;team=null
    }
    socket.on('error',()=>socket.terminate())
    socket.on('close',()=>detach())
    socket.on('message',buffer=>{
      if(Date.now()-last>=1000){count=0;last=Date.now()}
      if(++count>90)return
      let m
      try{m=JSON.parse(buffer)}catch{return}
      if(!m||typeof m.type!=='string')return
      if(m.type==='leave'){detach(true);return}
      if(!room){
        if(m.type==='create'&&seatOK(m.team)){
          if(rooms.size>=32)return err('All rooms busy. Close unused games and retry.')
          let code
          do{code=randomBytes(3).toString('hex').toUpperCase()}while(rooms.has(code))
          room={
            code,host:m.team,seats:[null,null,null],game:null,solo:!!m.solo,
            groups:validGroups(m.groups)?[...m.groups]:[0,1,2],
            loadouts:[null,null,null]
          }
          rooms.set(code,room)
        }else if(['join','resume','inspect'].includes(m.type)){
          const existing=rooms.get(String(m.code).trim().toUpperCase())
          if(!existing)return err('Room unavailable. Check the code or start a new game.')
          if(m.type==='resume'){
            const n=existing.seats.findIndex(s=>s&&s.token===m.token)
            if(n===-1)return err('Seat expired. Join another room or start a new game.')
            team=n;room=existing
            const s=room.seats[team]
            const old=s.socket
            s.socket=socket;s.gone=null
            if(old&&old!==socket)old.close(4001,'Rejoined elsewhere')
            if(room.game)room.game.sides[team].bot=false
            if(room.host<0||!room.seats[room.host])room.host=team
            room.empty=null
            autoPairCoop(room)
            welcome();return
          }
          if(existing.game)return err('This battle is already underway.')
          if(m.type==='inspect')return send(socket,{type:'info',code:existing.code,seats:existing.seats.map(Boolean),groups:existing.groups})
          if(!seatOK(m.team)||existing.seats[m.team])return err('Village already claimed. Choose another.')
          room=existing
        }else return err('Create or join a room first.')
        team=m.team
        room.empty=null
        room.seats[team]={socket,token:randomBytes(20).toString('hex')}
        room.loadouts[team]=validLoadout(m.loadout)?[...m.loadout]:[...DEFAULT_LOADOUT]
        // In a 2v1 Co-op lobby, automatically pair 2 human players together against the 1 bot
        autoPairCoop(room)
        welcome()
        if(room.solo)start(room)
        return
      }
      if(room.seats[team]?.socket!==socket)return
      if(m.type==='loadout'){
        if(room.game&&room.game.winner===null)return err('Cannot change army loadout mid-battle.')
        if(!validLoadout(m.loadout))return err('Select 1–4 vehicles including at least one ground tank or scout.')
        room.loadouts[team]=[...m.loadout]
        lobby(room)
      }else if(m.type==='mode'){
        if(team!==room.host)return err('Only the host can change match mode.')
        if(room.game&&room.game.winner===null)return err('Cannot change teams mid-battle.')
        if(m.mode==='ffa'){
          room.groups=[0,1,2]
        }else if(m.mode==='coop'){
          const humans=[0,1,2].filter(i=>room.seats[i]?.socket)
          if(humans.length===2){
            const bot=[0,1,2].find(i=>!room.seats[i]?.socket)
            room.groups=[0,1,2].map(i=>i===bot?1:0)
          }else if(validGroups(m.groups)&&new Set(m.groups).size===2){
            room.groups=[...m.groups]
          }else{
            const solo=(team+2)%3
            room.groups=[0,1,2].map(i=>i===solo?1:0)
          }
        }else{
          if(!validGroups(m.groups))return err('Invalid team setup.')
          room.groups=[...m.groups]
        }
        lobby(room)
      }else if(m.type==='start'){
        if(team!==room.host)return err('Only the host can start the match.')
        if(room.game&&room.game.winner===null)return err('Battle already underway.')
        start(room)
      }else if(room.game){
        const ok=room.game.command(team,m)
        if(ok&&m.type==='pause')pushState(room)
        else if(!ok&&!['input','droneInput','bomb','drone','unmark','pause'].includes(m.type)){
          err(room.game.paused?'Game is paused. Press P to resume.':m.type==='build'?'Cannot build here. Check supply, unit limits and placement.':'Order unavailable.')
        }
      }
    })
  })
  let frame=0
  const timer=setInterval(()=>{
    frame++
    for(const room of rooms.values()){
      if(room.empty){
        if(Date.now()-room.empty>600000)rooms.delete(room.code)
        continue
      }
      for(const [i,s] of room.seats.entries())if(s?.gone&&Date.now()-s.gone>20000){
        if(room.game){
          room.game.command(i,{type:'drive',id:null})
          room.game.sides[i].bot=true
        }else room.seats[i]=null
        if(room.host===i)room.host=room.seats.findIndex(v=>v?.socket)
        if(!room.game)lobby(room)
      }
      if(!room.game)continue
      room.game.tick(.05)
      if(frame%2===0)pushState(room)
    }
  },50)
  return {
    url,lanUrl,port:boundPort,
    close(){
      clearInterval(timer)
      wss.clients.forEach(s=>s.terminate())
      wss.close()
      for(const srv of servers)srv.close()
    }
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const lan=process.argv.includes('--lan')
  const requested=Number(process.env.PORT||8745)
  const host=await startServer({lan,port:requested})
  if(host.port!==requested)console.log(`Port ${requested} was busy — listening on port ${host.port} instead.`)
  console.log('Veresi War    '+host.url)
  if(host.lanUrl)console.log('Same Wi-Fi    '+host.lanUrl)
  else if(lan)console.log('Same Wi-Fi    No private Wi-Fi address found (loopback only).')
  console.log('Keep this window open while playing. Press Control-C to stop.')
}
