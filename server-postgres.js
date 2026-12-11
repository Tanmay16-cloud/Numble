'use strict';
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {promisify}=require('node:util'),{Pool}=require('pg');
const scrypt=promisify(crypto.scrypt),root=path.join(__dirname,'dist');
if(!process.env.DATABASE_URL)throw Error('DATABASE_URL is required');
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.PGSSL==='true'?{rejectUnauthorized:true}:undefined,max:Number(process.env.DB_POOL_SIZE||10)});
const port=Number(process.env.PORT||3000),host=process.env.HOST||'127.0.0.1';
const hash=s=>crypto.createHash('sha256').update(s).digest('hex'),random=()=>crypto.randomBytes(24).toString('base64url');
const send=(res,status,data,headers={})=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers});res.end(JSON.stringify(data))};
const cookie=(value,max)=>'numble_session='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+max+(process.env.NODE_ENV==='production'?'; Secure':'');
function body(req){return new Promise((resolve,reject)=>{let s='';req.on('data',b=>{s+=b;if(s.length>4096){reject(Error('Request too large'));req.destroy()}});req.on('end',()=>{try{resolve(JSON.parse(s||'{}'))}catch{reject(Error('Invalid JSON'))}});req.on('error',reject)})}
function questions(){return Array.from({length:300},()=>{let i=n=>crypto.randomInt(n),op=i(4),a,b,answer,text;if(op===0){a=10+i(80);b=2+i(40);answer=a+b;text=a+' + '+b}if(op===1){a=20+i(80);b=2+i(a-1);answer=a-b;text=a+' − '+b}if(op===2){a=2+i(11);b=2+i(11);answer=a*b;text=a+' × '+b}if(op===3){b=2+i(10);answer=2+i(11);text=(b*answer)+' ÷ '+b}return{text,answer}})}
async function identity(req,db=pool){let m=(req.headers.cookie||'').match(/(?:^|; )numble_session=([A-Za-z0-9_-]+)/);if(!m)return null;let r=await db.query('SELECT u.id,u.email,u.display_name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()',[hash(m[1])]);return r.rows[0]||null}
async function newSession(db,user,res){let t=random();await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",[hash(t),user.id]);send(res,200,{user:{id:user.id,name:user.display_name}}, {'set-cookie':cookie(t,604800)})}
async function locked(fn){let db=await pool.connect();try{await db.query('BEGIN');let out=await fn(db);await db.query('COMMIT');return out}catch(e){await db.query('ROLLBACK');throw e}finally{db.release()}}
async function getSnapshot(db,room,user){let entries=await db.query('SELECT p.*,u.display_name FROM participants p JOIN users u ON u.id=p.user_id WHERE room_id=$1',[room.id]);let me=entries.rows.find(p=>p.user_id===user.id),other=entries.rows.find(p=>p.user_id!==user.id);if(!me)return null;let now=Date.now(),start=room.starts_at?+room.starts_at:null,state=!start?'waiting':now<start?'countdown':now<start+60000?'playing':'finished';return {state,serverTime:now,startAt:start,endAt:start?start+60000:null,me:{name:me.display_name,score:me.score,correct:me.correct,wrong:me.wrong,index:me.question_index},opponent:other?{name:other.display_name,score:other.score,correct:other.correct}:null,question:state==='playing'&&room.questions[me.question_index]?{index:me.question_index,text:room.questions[me.question_index].text}:null}}
function originOK(req){if(!['POST','PUT','DELETE'].includes(req.method))return true;let origin=req.headers.origin;if(!origin)return false;return origin===process.env.APP_ORIGIN}
const server=http.createServer(async(req,res)=>{try{
 let url=new URL(req.url,'http://localhost'),p=url.pathname;
 if(p.startsWith('/api/')){
  if(!originOK(req))return send(res,403,{error:'Invalid request origin.'});
  if(req.method==='GET'&&p==='/api/session'){let user=await identity(req);return send(res,200,{user:user?{id:user.id,name:user.display_name}:null})}
  if(req.method==='POST'&&(p==='/api/register'||p==='/api/login')){
   let b=await body(req),email=String(b.email||'').trim().toLowerCase(),password=String(b.password||''),name=String(b.name||'').trim().slice(0,20);
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||password.length<12||password.length>128)return send(res,400,{error:'Enter a valid email and a password of 12–128 characters.'});
   if(p==='/api/register'){
    if(!name)return send(res,400,{error:'Enter a display name.'});
    let salt=crypto.randomBytes(16).toString('hex'),digest=(await scrypt(password,salt,64)).toString('hex'),id=crypto.randomUUID();
    try{await pool.query('INSERT INTO users(id,email,display_name,password_hash) VALUES($1,$2,$3,$4)',[id,email,name,salt+':'+digest]);return await newSession(pool,{id,display_name:name},res)}catch(e){if(e.code==='23505')return send(res,409,{error:'Unable to create account.'});throw e}
   }
   let found=await pool.query('SELECT * FROM users WHERE email=$1',[email]),user=found.rows[0],parts=(user?.password_hash||'00000000000000000000000000000000:'+('0'.repeat(128))).split(':'),actual=await scrypt(password,parts[0],64),expected=Buffer.from(parts[1],'hex');
   if(!user||expected.length!==actual.length||!crypto.timingSafeEqual(expected,actual))return send(res,401,{error:'Email or password is incorrect.'});
   return await newSession(pool,user,res);
  }
  if(req.method==='POST'&&p==='/api/logout'){let m=(req.headers.cookie||'').match(/(?:^|; )numble_session=([A-Za-z0-9_-]+)/);if(m)await pool.query('DELETE FROM sessions WHERE token_hash=$1',[hash(m[1])]);return send(res,200,{ok:true},{'set-cookie':cookie('',0)})}
  let user=await identity(req);if(!user)return send(res,401,{error:'Please sign in.'});
  if(p==='/api/challenges'||p.startsWith('/api/challenges/')){let payload=req.method==='POST'?await body(req):{};let result=await require('./challenges')(req,p,user,payload,locked);return send(res,result[0],result[1])}
  if(req.method==='POST'&&p==='/api/rooms'){let id=random();await locked(async db=>{await db.query("INSERT INTO rooms(id,expires_at,questions) VALUES($1,now()+interval '30 minutes',$2)",[id,JSON.stringify(questions())]);await db.query('INSERT INTO participants(room_id,user_id) VALUES($1,$2)',[id,user.id])});return send(res,201,{id})}
  let m=p.match(/^\/api\/rooms\/([A-Za-z0-9_-]+)(?:\/(join|answer))?$/);if(!m)return send(res,404,{error:'Not found.'});
  let result=await locked(async db=>{
   let r=await db.query('SELECT * FROM rooms WHERE id=$1 AND expires_at>now() FOR UPDATE',[m[1]]),room=r.rows[0];if(!room)return [404,{error:'This room has expired or is unavailable.'}];
   if(req.method==='POST'&&m[2]==='join'){let people=await db.query('SELECT user_id FROM participants WHERE room_id=$1',[room.id]);if(people.rows.some(x=>x.user_id===user.id))return [200,{id:room.id}];if(people.rowCount>=2)return [409,{error:'This room already has two players.'}];await db.query('INSERT INTO participants(room_id,user_id) VALUES($1,$2)',[room.id,user.id]);await db.query("UPDATE rooms SET starts_at=now()+interval '5 seconds' WHERE id=$1",[room.id]);return [200,{id:room.id}]}
   let snap=await getSnapshot(db,room,user);if(!snap)return [403,{error:'You are not in this room.'}];
   if(req.method==='GET'&&!m[2])return [200,snap];
   if(req.method==='POST'&&m[2]==='answer'){
    let b=await body(req);if(typeof b.actionId!=='string'||!b.actionId||b.actionId.length>100)return [400,{error:'Invalid action.'}];
    let previous=await db.query('SELECT response FROM actions WHERE room_id=$1 AND user_id=$2 AND action_id=$3',[room.id,user.id,b.actionId]);if(previous.rowCount)return [200,previous.rows[0].response];
    if(snap.state!=='playing')return [409,{error:'This round is not accepting answers.'}];if(b.index!==snap.me.index)return [409,{error:'Question changed.'}];if(!b.skip&&(!Number.isSafeInteger(b.answer)||Math.abs(b.answer)>1000000))return [400,{error:'Enter a whole number.'}];
    let q=room.questions[b.index];if(!q)return [409,{error:'Question limit reached.'}];let correct=!b.skip&&b.answer===q.answer;await db.query('UPDATE participants SET question_index=question_index+1,score=score+$3,correct=correct+$4,wrong=wrong+$5 WHERE room_id=$1 AND user_id=$2',[room.id,user.id,b.skip?0:correct?10:-3,correct?1:0,!b.skip&&!correct?1:0]);
    let out={correct,skipped:!!b.skip,answer:q.answer,snapshot:await getSnapshot(db,room,user)};await db.query('INSERT INTO actions(room_id,user_id,action_id,question_index,response) VALUES($1,$2,$3,$4,$5)',[room.id,user.id,b.actionId,b.index,JSON.stringify(out)]);return [200,out]
   }return [405,{error:'Method not allowed.'}]
  });return send(res,result[0],result[1])
 }
 if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405).end();return}let file=p==='/'?'index.html':p.slice(1);if(!/^[a-zA-Z0-9._-]+$/.test(file)){res.writeHead(404).end();return}if(file==='friend.js')file='friend-postgres.js';let content=await fs.readFile(path.join(root,file)),type=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8';res.writeHead(200,{'content-type':type,'x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'});res.end(req.method==='HEAD'?undefined:content)
 }catch(e){console.error('Request failed',e.code||e.message);if(!res.headersSent)send(res,500,{error:'Something went wrong.'})}});
if(!process.env.APP_ORIGIN)throw Error('APP_ORIGIN is required');
if(process.env.NODE_ENV==='production'&&!process.env.APP_ORIGIN.startsWith('https://'))throw Error('Production requires an HTTPS APP_ORIGIN');
server.listen(port,host,()=>console.log('Numble listening on '+host+':'+port));



