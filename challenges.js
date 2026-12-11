'use strict';
const E=require('./challenge-engine'), crypto=require('node:crypto');
const id=()=>crypto.randomBytes(24).toString('base64url');
module.exports=async function challenges(req,path,user,body,locked){
 if(req.method==='POST'&&path==='/api/challenges'){
  if(!['code','merge','target'].includes(body.mode))return[400,{error:'Choose a game.'}];let game=E.create(body.mode),room=id();
  await locked(async db=>{await db.query('INSERT INTO challenge_rooms(id,game) VALUES($1,$2)',[room,JSON.stringify(game)]);await db.query('INSERT INTO challenge_players(room_id,user_id,state) VALUES($1,$2,$3)',[room,user.id,JSON.stringify(E.init(game))])});
  return[201,{id:room}];
 }
 let m=path.match(/^\/api\/challenges\/([A-Za-z0-9_-]+)(?:\/(join|move))?$/);if(!m)return[404,{error:'Not found.'}];
 return locked(async db=>{
  let r=await db.query('SELECT *,clock_timestamp() AS db_now FROM challenge_rooms WHERE id=$1 AND expires_at>clock_timestamp() FOR UPDATE',[m[1]]),room=r.rows[0];if(!room)return[404,{error:'This room has expired or is unavailable.'}];
  let players=(await db.query('SELECT p.*,u.display_name FROM challenge_players p JOIN users u ON p.user_id=u.id WHERE p.room_id=$1',[room.id])).rows;
  let me=players.find(x=>x.user_id===user.id);
  if(req.method==='POST'&&m[2]==='join'){if(me)return[200,{id:room.id}];if(players.length>=2)return[409,{error:'This room already has two players.'}];await db.query('INSERT INTO challenge_players(room_id,user_id,state) VALUES($1,$2,$3)',[room.id,user.id,JSON.stringify(E.init(room.game))]);await db.query("UPDATE challenge_rooms SET starts_at=clock_timestamp()+interval '5 seconds' WHERE id=$1",[room.id]);return[200,{id:room.id}]}
  if(!me)return[403,{error:'You are not in this room.'}];
  let now=+room.db_now,start=room.starts_at?+room.starts_at:null,phase=!start?'waiting':now<start?'countdown':now<start+90000?'playing':'finished';
  const snapshot=()=>{let other=players.find(x=>x.user_id!==user.id),done=phase==='finished'||(players.length===2&&players.every(x=>x.state.finished));return{mode:room.game.mode,state:done?'finished':phase,serverTime:now,startAt:start,endAt:start?start+90000:null,version:me.version,me:{name:me.display_name,...E.view(room.game,me.state,done)},opponent:other?{name:other.display_name,score:other.state.score,finished:other.state.finished}:null}};
  if(req.method==='GET'&&!m[2])return[200,snapshot()];
  if(req.method==='POST'&&m[2]==='move'){
   if(typeof body.actionId!=='string'||body.actionId.length<8||body.actionId.length>100)return[400,{error:'Invalid action.'}];
   let prev=await db.query('SELECT response FROM challenge_actions WHERE room_id=$1 AND user_id=$2 AND action_id=$3',[room.id,user.id,body.actionId]);if(prev.rowCount)return[200,prev.rows[0].response];
   if(phase!=='playing')return[409,{error:'This round is not accepting moves.'}];if(body.version!==me.version)return[409,{error:'Your game state changed. Try again.'}];
   try{me.state=E.play(room.game,me.state,body,now,start)}catch(e){return[400,{error:e.message}]};let version=me.version;me.version++;
   await db.query('UPDATE challenge_players SET state=$3,version=$4 WHERE room_id=$1 AND user_id=$2',[room.id,user.id,JSON.stringify(me.state),me.version]);
   let response=snapshot();await db.query('INSERT INTO challenge_actions(room_id,user_id,action_id,version,response) VALUES($1,$2,$3,$4,$5)',[room.id,user.id,body.actionId,version,JSON.stringify(response)]);return[200,response];
  }return[405,{error:'Method not allowed.'}];
 });
};

