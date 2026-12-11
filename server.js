'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const root = path.join(__dirname, 'dist');
const rooms = new Map();
const ttl = 30 * 60 * 1000;
const token = () => crypto.randomBytes(24).toString('base64url');
const int = n => crypto.randomInt(n);
function makeQuestion() {
  const op = int(4); let a, b, result, text;
  if (op === 0) { a = 10 + int(80); b = 2 + int(40); result = a+b; text = a+' + '+b; }
  if (op === 1) { a = 20 + int(80); b = 2 + int(a-1); result = a-b; text = a+' − '+b; }
  if (op === 2) { a = 2 + int(11); b = 2 + int(11); result = a*b; text = a+' × '+b; }
  if (op === 3) { b = 2 + int(10); result = 2 + int(11); text = (b*result)+' ÷ '+b; }
  return { text, result };
}
function send(res, status, obj) { res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); res.end(JSON.stringify(obj)); }
function getBody(req) { return new Promise((resolve,reject)=>{ let body=''; req.on('data',chunk=>{body+=chunk;if(body.length>4096){reject(new Error('Request too large'));req.destroy()}});req.on('end',()=>{try{resolve(body?JSON.parse(body):{})}catch{reject(new Error('Invalid JSON'))}});req.on('error',reject)}); }
function snapshot(room, player) {
  const now=Date.now(), started=!!room.startAt && now>=room.startAt, finished=!!room.startAt && now>=room.startAt+60000;
  return {state:finished?'finished':started?'playing':room.startAt?'countdown':'waiting',serverTime:now,startAt:room.startAt, endAt:room.startAt?room.startAt+60000:null,
    me:{name:player.name,score:player.score,correct:player.correct,wrong:player.wrong,index:player.index},
    opponent:room.players.filter(p=>p!==player).map(p=>({name:p.name,score:p.score,correct:p.correct}))[0]||null,
    question:started&&!finished?{index:player.index,text:room.questions[player.index]?.text}:null};
}
const server=http.createServer(async(req,res)=>{
 try {
  const url=new URL(req.url,'http://localhost'), pathname=url.pathname;
  if(pathname.startsWith('/api/')){
   if(req.method==='POST' && pathname==='/api/rooms'){
    const body=await getBody(req);const name=String(body.name||'').trim().slice(0,20);if(!name)return send(res,400,{error:'Enter your name.'});
    const id=token(),p={token:token(),name,score:0,correct:0,wrong:0,index:0,actions:new Map()};
    rooms.set(id,{id,created:Date.now(),startAt:null,players:[p],questions:Array.from({length:300},makeQuestion)});
    return send(res,201,{id,token:p.token});
   }
   const match=pathname.match(/^\/api\/rooms\/([A-Za-z0-9_-]+)(?:\/(join|answer))?$/);
   if(!match)return send(res,404,{error:'Not found.'});
   const room=rooms.get(match[1]);if(!room||Date.now()-room.created>ttl){if(room)rooms.delete(room.id);return send(res,404,{error:'This room has expired or is unavailable.'})}
   if(req.method==='POST'&&match[2]==='join'){
    const body=await getBody(req),name=String(body.name||'').trim().slice(0,20);if(!name)return send(res,400,{error:'Enter your name.'});
    if(room.players.length>=2)return send(res,409,{error:'This room already has two players.'});
    const p={token:token(),name,score:0,correct:0,wrong:0,index:0,actions:new Map()};room.players.push(p);room.startAt=Date.now()+5000;return send(res,200,{id:room.id,token:p.token});
   }
   const bearer=(req.headers.authorization||'').replace(/^Bearer /,'');
   const player=room.players.find(p=>p.token===bearer);if(!player)return send(res,401,{error:'Your player session is missing.'});
   if(req.method==='GET'&&!match[2])return send(res,200,snapshot(room,player));
   if(req.method==='POST'&&match[2]==='answer'){
    const body=await getBody(req); if(typeof body.actionId!=='string'||body.actionId.length>100)return send(res,400,{error:'Invalid action.'});
    if(player.actions.has(body.actionId))return send(res,200,player.actions.get(body.actionId));
    const now=Date.now();if(!room.startAt||now<room.startAt||now>=room.startAt+60000)return send(res,409,{error:'This round is not accepting answers.'});
    if(!Number.isInteger(body.index)||body.index!==player.index)return send(res,409,{error:'Question changed. Refreshing the game.'});
    if(!body.skip&&(!Number.isSafeInteger(body.answer)||Math.abs(body.answer)>1000000))return send(res,400,{error:'Enter a whole number.'});
    let q=room.questions[player.index];if(!q)return send(res,409,{error:'Question limit reached.'});
    let correct=!body.skip&&body.answer===q.result;
    if(!body.skip){if(correct){player.correct++;player.score+=10}else{player.wrong++;player.score-=3}}
    player.index++;let result={correct,skipped:!!body.skip,answer:q.result,snapshot:snapshot(room,player)};player.actions.set(body.actionId,result);return send(res,200,result);
   }
   return send(res,405,{error:'Method not allowed.'});
  }
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405).end();return}
  let file=pathname==='/'?'index.html':pathname.slice(1);
  if(!/^[a-zA-Z0-9._-]+$/.test(file)){res.writeHead(404).end();return}
  let content=await fs.readFile(path.join(root,file));let type=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8';
  res.writeHead(200,{'content-type':type,'x-content-type-options':'nosniff','referrer-policy':'no-referrer'});res.end(req.method==='HEAD'?undefined:content);
 } catch(err){if(!res.headersSent)send(res,400,{error:'Unable to process request.'});}
});
setInterval(()=>{let now=Date.now();for(const [id,room] of rooms)if(now-room.created>ttl)rooms.delete(id)},60000).unref();
server.listen(PORT,HOST,()=>console.log('Numble running at http://'+HOST+':'+PORT));

