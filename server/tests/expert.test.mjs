import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MatchEngine} from '../dist/match/engine.js';
import {PublicKnowledge,chooseExpertCard} from '../dist/match/expert.js';
import {RoomService} from '../dist/rooms.js';

test('expert knowledge records only public plays, collected cards and cleared cards',()=>{
  const k=new PublicKnowledge();const ace={suit:'spades',rank:14},low={suit:'hearts',rank:2};
  k.played(1,low,'spades');assert.equal(k.voids.get(1).has('spades'),true);
  k.collect(1,[ace,low]);assert.equal(k.voids.get(1).has('spades'),false);
  k.played(1,ace);assert.equal(k.known.get(1).size,1);
  k.discard([ace]);assert.equal(k.discards.size,1);
  const card=chooseExpertCard({hand:[ace,low],options:[ace,low],counts:[2,3,3],turn:0,
    remaining:[1,2],trick:[],knowledge:new PublicKnowledge()},()=>0);
  assert.ok([ace,low].includes(card));
});
for(const seats of [3,5,7])test(`expert bots complete ${seats}-player match with conserved cards and no violations`,()=>{
  const g=new MatchEngine(seats);let moves=0;
  while(!g.finished && moves++<15000) {
    const v=g.view(g.turn);
    assert.equal(v.counts.reduce((a,b)=>a+b,0)+v.discardedCount+(v.showingCompletedTrick?0:v.table.length),52);
    assert.equal(g.expertMove(),true);
  }
  assert.equal(g.finished,true);assert.deepEqual(g.view(0).matchViolations,[]);
});
test('owner can fill vacant seats only; joined humans must be ready; expert turns run before deadline',()=>{
  let now=0;const service=new RoomService(()=>now);
  const owner=service.session(),friend=service.session();const code=service.create(owner.id,7);
  service.join(friend.id,code);
  assert.throws(()=>service.setExpertFill(friend.id,true),/owner/);
  service.setExpertFill(owner.id,true);service.ready(owner.id,true);
  assert.throws(()=>service.start(owner.id),/ready/);
  assert.equal(service.snapshot(owner.id).members.length,2);
  service.ready(friend.id,true);service.start(owner.id);
  const members=service.snapshot(owner.id).members;
  assert.equal(members.filter(m=>m.ai).length,5);
  assert.equal(new Set(members.map(m=>m.name)).size,7);
  assert.ok(members.filter(m=>m.ai).every(m=>m.difficulty==='expert'));
  assert.throws(()=>service.setExpertFill(owner.id,false),/before start/);
  let moved=false;
  for(let i=0;i<50&&!moved;i++) {
    const view=service.snapshot(owner.id);
    if(members[view.game.turn].ai) {
      now+=4000;const changed=service.tick();assert.ok(changed.includes(code));
      const next=service.snapshot(owner.id);
      assert.equal(next.lastMove.origin,'computer');
      assert.equal(next.version,view.version+1);moved=true;
    } else {
      const actor=view.game.turn===0?owner:friend;
      const own=service.snapshot(actor.id);
      let cards=own.game.playable;
      const matching=cards.filter(c=>c.suit===own.game.activeSuit);if(matching.length)cards=matching;
      service.command(actor.id,{type:'play',card:cards[0],matchId:code,version:own.version,
        turnId:own.turnId,actionId:`human_${i}`});
    }
  }
  assert.equal(moved,true);
});
