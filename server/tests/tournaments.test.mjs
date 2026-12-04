import assert from 'node:assert/strict';
import {test} from 'node:test';
import {RoomService} from '../dist/rooms.js';
import {TournamentService} from '../dist/tournaments.js';

class BracketRooms extends RoomService {
  tables=new Map();membership=new Map();counter=0;failCapacity=false;
  roomCode(id){return this.membership.get(id);}
  canCreateTables(n){return !this.failCapacity && this.tables.size+n<=100;}
  createTournamentTable(members,code){
    assert.ok(members.length>=3&&members.length<=7);
    assert.equal(new Set(members.map(m=>m.id)).size,members.length);
    for(const m of members)assert.equal(this.membership.has(m.id),false);
    const id=`match_${this.counter++}`;this.tables.set(id,{members,code,result:null});
    members.forEach(m=>this.membership.set(m.id,id));return id;
  }
  tournamentResult(code){return this.tables.get(code)?.result??null;}
  removeTournamentTable(code,tournament){const t=this.tables.get(code);if(t?.code!==tournament)return;
    t.members.forEach(m=>{if(this.membership.get(m.id)===code)this.membership.delete(m.id);});this.tables.delete(code);}
  finishAll(){for(const t of this.tables.values())if(!t.result)t.result={safe:t.members.slice(0,-1).map(m=>m.id),losers:[t.members.at(-1).id]};}
}
for(const size of [64,128])for(const tableSize of [5,6,7])test(`${size} entrants / ${tableSize} per table: phases, byes and exactly two reviewed winners`,()=>{
  let now=0;const rooms=new BracketRooms(),service=new TournamentService(rooms,()=>now);
  const code=service.create('owner',size,tableSize);service.ready('owner',true);service.start('owner');
  let snapshot=service.snapshot('owner');assert.equal(snapshot.code,code);
  assert.equal(snapshot.aiCount,size-1);assert.equal(snapshot.humanCount,1);
  assert.equal(new Set(snapshot.entrants.map(e=>e.name)).size,size);
  let phases=0;
  while(snapshot.status!=='complete'&&phases++<100) {
    for(const t of rooms.tables.values())assert.ok(t.members.length>=5&&t.members.length<=7);
    const before=snapshot.entrants.filter(e=>e.state==='playing'||e.state==='bye').length;
    rooms.finishAll();service.tick();snapshot=service.snapshot('owner');
    if(snapshot.status==='complete')break;
    assert.equal(snapshot.status,'betweenPhases');
    const qualified=snapshot.entrants.filter(e=>e.state==='waiting').length;
    assert.ok(qualified<before);assert.ok(qualified>=2);
    now+=10000;service.tick();snapshot=service.snapshot('owner');
  }
  assert.equal(snapshot.status,'complete');assert.equal(snapshot.winners.length,2);
  assert.equal(snapshot.entrants.filter(e=>e.state==='winner').length,2);
  const json=JSON.stringify(snapshot);assert.equal(json.includes('hand'),false);
  assert.equal(json.includes('ai_'),false);assert.equal(json.includes('token'),false);
});
test('tournament authority, readiness, no forced replacement of humans and no late takeover',()=>{
  const rooms=new BracketRooms(),s=new TournamentService(rooms);
  assert.throws(()=>s.create('owner',32,7),/64 or 128/);
  assert.throws(()=>s.create('owner',64,4),/5 to 7/);
  const code=s.create('owner',64,7);s.join('friend',code);
  assert.throws(()=>s.start('friend'),/owner/);
  assert.throws(()=>s.setFill('friend',true),/owner/);
  s.setFill('owner',false);s.ready('owner',true);s.ready('friend',true);
  assert.throws(()=>s.start('owner'),/more entrants/);
  s.setFill('owner',true);rooms.failCapacity=true;
  assert.throws(()=>s.start('owner'),/capacity/);assert.equal(s.snapshot('owner').entrantCount,2);
  rooms.failCapacity=false;s.start('owner');
  assert.equal(s.snapshot('owner').humanCount,2);
  assert.throws(()=>s.join('new',code),/already started/);
  assert.throws(()=>s.leave('owner'),/reserved/);
  assert.throws(()=>s.ready('owner',false),/readiness/);
});
for(const capacity of [64,128])test(`real ${capacity}-entrant tournament with server-driven games reaches two winners`,()=>{
  let now=0;const rooms=new RoomService(()=>now),s=new TournamentService(rooms,()=>now);
  const owner=rooms.session();s.create(owner.id,capacity,7);s.ready(owner.id,true);s.start(owner.id);
  let iterations=0;
  while(!['complete','cancelled'].includes(s.snapshot(owner.id).status)&&iterations++<30000) {
    // Advance real authoritative deadlines. Humans time out legally; expert AI
    // moves between deadlines. No client supplies an outcome or qualification.
    now+=4000;rooms.tick();s.tick();
  }
  const result=s.snapshot(owner.id);
  assert.equal(result.status,'complete');assert.equal(result.winners.length,2);
  assert.ok(iterations<30000);
});
