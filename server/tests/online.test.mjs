import assert from 'node:assert/strict';
import { test } from 'node:test';
import { io } from 'socket.io-client';
import { MatchEngine } from '../dist/match/engine.js';
import { RoomService } from '../dist/rooms.js';
import { createOnlineApp } from '../dist/online.js';
import { readFileSync } from 'node:fs';

const c=(suit,rank)=>({suit,rank});
const replays=JSON.parse(readFileSync(new URL('../../shared/fixtures/game-replays.json',import.meta.url)));
for(const replay of replays.cases)test(`Dart full-rules replay ${replay.seats} players seed ${replay.seed}`,()=>{
  const g=new MatchEngine(replay.seats,replay.deal);
  for(const [index,move] of replay.moves.entries()) {
    assert.equal(g.play(move.seat,move.card,move.declared),true,`move ${index}`);
    const view=g.view(0);const actual=Object.fromEntries(Object.keys(move.after).map(k=>[k,view[k]]));
    actual.losers.sort();assert.deepEqual(actual,move.after,`move ${index}`);
  }
});
test('highest lead-suit collector and declared violations',()=>{
  const deal=[[c('spades',14),c('clubs',2)],[c('spades',4),c('hearts',3)],[c('spades',6),c('diamonds',2)]];
  const g=new MatchEngine(3,deal);
  assert.equal(g.play(1,c('spades',4)),false);
  assert.equal(g.play(0,c('spades',14)),true);
  assert.equal(g.play(1,c('hearts',3),true),true);
  assert.equal(g.lastCollector,1);assert.equal(g.turn,1);assert.equal(g.count(1),3);
  assert.equal(g.view(0).matchViolations.length,0);
  const h=new MatchEngine(3,deal);
  h.play(0,c('spades',14));h.play(1,c('hearts',3));
  assert.equal(h.lastCollector,0);assert.equal(h.count(0),3);
  assert.equal(h.view(2).matchViolations.length,0);
});
for(let seats=3;seats<=7;seats++)test(`complete ${seats}-player game: conservation, private views, timeout`,()=>{
  for(let run=0;run<12;run++) {
    const g=new MatchEngine(seats);
    let moves=0;
    while(!g.finished && moves++<15000) {
      const v=g.view(g.turn);
      const table=v.showingCompletedTrick?0:v.table.length;
      assert.equal(v.counts.reduce((a,b)=>a+b,0)+v.discardedCount+table,52);
      assert.equal(v.hand.length,v.counts[g.turn]);
      assert.equal(Object.hasOwn(v,'hands'),false);
      assert.equal(v.matchViolations.length,0);
      // Mutating the returned projection cannot alter the engine.
      if(v.hand.length) {v.hand[0].rank=99;assert.notEqual(g.view(g.turn).hand[0].rank,99);}
      assert.equal(g.timeout(),true);
    }
    assert.equal(g.finished,true);assert.equal(g.view(0).losers.length,1);
    assert.equal(g.view(0).matchViolations.length,0);
  }
});
test('room ownership, readiness, capacity, duplicate/stale/forged commands and deadline',()=>{
  let now=0;const s=new RoomService(()=>now);
  const players=Array.from({length:4},()=>s.session());
  const code=s.create(players[0].id,3);
  s.join(players[1].id,code);s.join(players[2].id,code);
  assert.throws(()=>s.join(players[3].id,code),/full/);
  assert.throws(()=>s.start(players[1].id),/owner/);
  assert.throws(()=>s.start(players[0].id),/ready/);
  players.slice(0,3).forEach(p=>s.ready(p.id,true));s.start(players[0].id);
  const views=players.slice(0,3).map(p=>s.snapshot(p.id));
  const turn=views[0].game.turn; const actor=players[turn];
  const cmd={type:'play',matchId:code,version:0,turnId:0,actionId:'first',card:c('spades',14)};
  assert.throws(()=>s.command(players[(turn+1)%3].id,cmd),/turn/);
  s.command(actor.id,cmd);s.command(actor.id,cmd);
  assert.equal(s.snapshot(actor.id).version,1);
  assert.throws(()=>s.command(actor.id,{...cmd,actionId:'stale'}),/Stale/);
  assert.throws(()=>s.command(actor.id,{...cmd,card:c('hearts',2)}),/reused/);
  assert.equal(s.session(actor.token).id,actor.id);
  assert.throws(()=>s.session('forged'),/expired/);
  now=30000;s.tick();assert.equal(s.snapshot(actor.id).version,2);
  assert.equal(s.snapshot(actor.id).deadline,60000);
  const event=s.social(actor.id,{kind:'reaction',target:turn,value:'😂'});
  assert.equal(event.sender,turn);
  assert.throws(()=>s.social(actor.id,{kind:'reaction',target:turn,value:'😂'}),/2 seconds/);
  assert.throws(()=>s.social(players[(turn+1)%3].id,{kind:'victory',target:turn,value:'win'}),/Invalid/);
  assert.throws(()=>s.social(players[(turn+1)%3].id,{kind:'reaction',sender:turn,target:turn,value:'😂'}),/Invalid/);
  assert.throws(()=>s.leave(actor.id),/reserved/);
});
test('real Socket.IO clients receive separate hands and reconnect to the same seat',async()=>{
  const app=await createOnlineApp({requestLimit:100000});await app.listen(0,'127.0.0.1');
  const port=app.getHttpServer().address().port;
  const clients=[];
  const connect=async(token='')=>{
    const socket=io(`http://127.0.0.1:${port}`,{transports:['websocket'],autoConnect:false,forceNew:true,reconnection:false,auth:{token}});
    clients.push(socket);
    const session=await new Promise((resolve,reject)=> {socket.once('session',resolve);socket.once('connect_error',reject);socket.connect();});
    return {socket,token:session.token};
  };
  const request=(s,msg)=>new Promise((resolve,reject)=>s.timeout(3000).emit('request',msg,(err,data)=>err?reject(err):resolve(data)));
  try {
    const a=await connect(),b=await connect(),c=await connect();
    const made=await request(a.socket,{type:'create',capacity:3});assert.equal(made.ok,true);
    const code=made.room.code;
    for(const p of [b,c])assert.equal((await request(p.socket,{type:'join',code})).ok,true);
    for(const p of [a,b,c])await request(p.socket,{type:'ready',ready:true});
    assert.equal((await request(a.socket,{type:'start'})).ok,true);
    const states=await Promise.all([a,b,c].map(p=>request(p.socket,{type:'sync'})));
    assert.equal(new Set(states.flatMap(s=>s.room.game.hand.map(c=>c.suit+c.rank))).size,52);
    const before=states[1].room;
    b.socket.disconnect();const resumed=await connect(b.token);
    const after=(await request(resumed.socket,{type:'sync'})).room;
    assert.equal(after.seat,before.seat);assert.deepEqual(after.game.hand,before.game.hand);
    assert.equal(after.deadline,before.deadline);
    const players=[a,resumed,c];let current=after;let moves=0;
    while(!current.game.finished && moves++<15000) {
      const seat=current.game.turn;
      const actor=players[seat].socket;
      current=(await request(actor,{type:'sync'})).room;
      const game=current.game;
      let action;
      if(game.shootout && game.shootout.challenge===null)action={type:'draw',index:0};
      else {
        const challenge=game.shootout?.challenge;
        let cards=game.playable;
        const lower=challenge?cards.filter(c=>c.suit===challenge.suit && c.rank<challenge.rank):[];
        const matching=cards.filter(c=>c.suit===game.activeSuit);
        if(lower.length)cards=lower;else if(matching.length)cards=matching;
        action={type:'play',card:cards[0]};
      }
      const result=await request(actor,{type:'command',command:{...action,matchId:code,
        version:current.version,turnId:current.turnId,actionId:`play_${moves}`}});
      assert.equal(result.ok,true,result.error);current=result.room;
    }
    assert.equal(current.game.finished,true);
    assert.deepEqual(current.game.matchViolations,[]);
  } finally {clients.forEach(s=>s.disconnect());await app.close();}
});
