import assert from 'node:assert/strict';
import {test} from 'node:test';
import {io} from 'socket.io-client';
import {createOnlineApp} from '../dist/online.js';

test('real client creates/starts a 128-entrant tournament, receives private table and resumes guest identity',async()=>{
  const app=await createOnlineApp();await app.listen(0,'127.0.0.1');
  const address=`http://127.0.0.1:${app.getHttpServer().address().port}`;
  const sockets=[];
  const connect=async(token='')=>{
    const s=io(address,{transports:['websocket'],autoConnect:false,forceNew:true,reconnection:false,auth:{token}});sockets.push(s);
    const session=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Session handshake timed out')),5000);
      s.once('session',v=>{clearTimeout(timer);resolve(v);});s.once('connect_error',reject);s.connect();
    });return {socket:s,token:session.token};
  };
  const request=(socket,message)=>new Promise((resolve,reject)=>socket.timeout(3000).emit('request',message,(error,r)=>error?reject(error):resolve(r)));
  try {
    const a=await connect();
    let r=await request(a.socket,{type:'tournamentCreate',capacity:128,tableSize:5});
    assert.equal(r.ok,true);const code=r.tournament.code;assert.equal(r.room,null);
    await request(a.socket,{type:'tournamentReady',ready:true});
    r=await request(a.socket,{type:'tournamentStart'});
    assert.equal(r.ok,true);assert.equal(r.tournament.entrantCount,128);assert.equal(r.tournament.aiCount,127);
    assert.equal(r.tournament.humanCount,1);
    assert.equal(JSON.stringify(r.tournament).includes('hand'),false);
    if(r.room){assert.equal(r.room.game.seats,5);assert.equal(r.room.game.hand.length,r.room.game.counts[r.room.seat]);}
    assert.equal((await request(a.socket,{type:'create',capacity:3})).ok,false);
    a.socket.disconnect();const b=await connect(a.token);
    r=await request(b.socket,{type:'sync'});
    assert.equal(r.ok,true);assert.equal(r.tournament.code,code);assert.equal(r.tournament.humanCount,1);
    assert.equal(r.tournament.entrants.filter(e=>e.you).length,1);
  }finally{sockets.forEach(s=>s.disconnect());await app.close();}
});
