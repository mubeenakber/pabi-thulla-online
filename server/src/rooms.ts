import { randomBytes, randomInt } from 'node:crypto';
import { MatchEngine } from './match/engine.js';
import { decodeCommand, MAX_PLAYERS, MIN_PLAYERS, TURN_SECONDS } from './match/contract.js';

export type Member = { id: string; name: string; ready: boolean; ai?:boolean };
type Room = { code: string; owner: string; capacity: number; members: Member[];
  game: MatchEngine|null; version: number; deadline: number|null; touched: number;
  actions: Map<string,string>; lastMove: {version:number;seat:number;origin:string}|null;
  fillExpertAI:boolean;botDue:number|null;managedBy?:string };
const names=['Ali','Sara','Hamza','Zara','Bilal','Noor','Omar','Hira','Usman','Ayesha','Saad','Mariam'];
export type RoomMessage = ReturnType<RoomService['snapshot']>;

/** Single-process private-room pilot. All mutations are synchronous/serialized. */
export class RoomService {
  #sessions=new Map<string,{id:string; seen:number}>();
  #rooms=new Map<string,Room>();
  #membership=new Map<string,string>();
  #socialAt=new Map<string,number>();
  #now: ()=>number;
  constructor(now: ()=>number=Date.now) { this.#now=now; }
  session(token?: unknown) {
    const now=this.#now();
    if (typeof token==='string' && token.length>0) {
      const session=this.#sessions.get(token);
      if (!session || now-session.seen>24*60*60*1000) throw Error('Session expired. Reconnect without a saved session.');
      session.seen=now; return {token,id:session.id};
    }
    if (this.#sessions.size>=2000) throw Error('Server is full');
    const fresh=randomBytes(32).toString('hex');
    const id=randomBytes(16).toString('hex'); this.#sessions.set(fresh,{id,seen:now});
    return {token:fresh,id};
  }
  create(id:string, capacity:unknown) {
    if (this.#membership.has(id)) throw Error('Leave your current room first');
    if (!Number.isInteger(capacity) || Number(capacity)<MIN_PLAYERS || Number(capacity)>MAX_PLAYERS) throw Error('Choose 3 to 7 players');
    if (this.#rooms.size>=100) throw Error('Server is full');
    let code: string;
    do { code=Array.from({length:6},()=> 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join(''); } while(this.#rooms.has(code));
    const room:Room={code,owner:id,capacity:Number(capacity),members:[],game:null,version:0,
      deadline:null,touched:this.#now(),actions:new Map(),lastMove:null,fillExpertAI:false,botDue:null};
    this.#rooms.set(code,room); this.#add(room,id); return code;
  }
  #add(room:Room,id:string) {
    if (room.game) throw Error('Game already started');
    if (room.members.length>=room.capacity) throw Error('Room is full');
    const options=names.filter(n=>!room.members.some(m=>m.name===n));
    room.members.push({id,name:options[randomInt(options.length)],ready:false});
    room.touched=this.#now(); this.#membership.set(id,room.code);
  }
  join(id:string,code:unknown) {
    if (typeof code!=='string' || !/^[A-Z2-9]{6}$/.test(code)) throw Error('Invalid room code');
    if (this.#membership.has(id)) throw Error('Leave your current room first');
    const room=this.#rooms.get(code); if (!room) throw Error('Room not found');
    this.#add(room,id); return code;
  }
  roomCode(id:string) { return this.#membership.get(id); }
  tournamentForRoom(code:string){return this.#rooms.get(code)?.managedBy;}
  canCreateTables(count:number) {return this.#rooms.size+count<=100;}
  createTournamentTable(members:Member[],tournament:string) {
    if(!this.canCreateTables(1) || members.length<3 || members.length>7)throw Error('Server table capacity reached');
    if(members.some(m=>this.#membership.has(m.id)))throw Error('Player already has a table');
    let code:string;do {code=randomBytes(6).toString('hex').toUpperCase();}while(this.#rooms.has(code));
    const game=new MatchEngine(members.length);
    const room:Room={code,owner:members.find(m=>!m.ai)?.id??members[0].id,capacity:members.length,
      members:members.map(m=>({...m,ready:true})),game,version:0,deadline:this.#now()+TURN_SECONDS*1000,
      touched:this.#now(),actions:new Map(),lastMove:null,fillExpertAI:true,botDue:null,managedBy:tournament};
    this.#rooms.set(code,room);for(const m of members)this.#membership.set(m.id,code);
    this.#scheduleBot(room);return code;
  }
  tournamentResult(code:string) {
    const room=this.#rooms.get(code);
    if(!room?.managedBy || !room.game?.finished)return null;
    const v=room.game.view(0);
    return {safe:v.safeOrder.filter(s=>!v.losers.includes(s)).map(s=>room.members[s].id),
      losers:v.losers.map(s=>room.members[s].id)};
  }
  removeTournamentTable(code:string,tournament:string) {
    const room=this.#rooms.get(code);if(!room || room.managedBy!==tournament)return;
    for(const m of room.members)if(this.#membership.get(m.id)===code)this.#membership.delete(m.id);
    this.#rooms.delete(code);
  }
  releaseTournamentSeat(id:string,tournament:string) {
    const room=this.#rooms.get(this.#membership.get(id)??'');
    if(room?.managedBy===tournament&&room.game?.finished)this.#membership.delete(id);
  }
  #room(id:string) {
    const room=this.#rooms.get(this.#membership.get(id)??'');
    if (!room) throw Error('Join a room first'); return room;
  }
  ready(id:string,ready:unknown) {
    const room=this.#room(id);
    if (room.game || typeof ready!=='boolean') throw Error('Invalid readiness');
    room.members.find(m=>m.id===id)!.ready=ready; room.touched=this.#now();
  }
  setExpertFill(id:string,enabled:unknown) {
    const room=this.#room(id);
    if(room.owner!==id || room.game || typeof enabled!=='boolean')throw Error('Only the owner can change AI filling before start');
    room.fillExpertAI=enabled;room.touched=this.#now();
  }
  start(id:string) {
    const room=this.#room(id);
    if (room.owner!==id || room.game) throw Error('Only the owner can start a waiting room');
    if(room.members.some(m=>!m.ready))throw Error('All players must join and be ready');
    if(room.members.length!==room.capacity && !room.fillExpertAI)throw Error('All players must join and be ready');
    while(room.members.length<room.capacity) {
      const available=names.filter(n=>!room.members.some(m=>m.name===n));
      room.members.push({id:`ai_${randomBytes(16).toString('hex')}`,name:available[randomInt(available.length)],ready:true,ai:true});
    }
    room.game=new MatchEngine(room.capacity); room.version=0;
    room.deadline=this.#now()+TURN_SECONDS*1000; room.touched=this.#now();
    this.#scheduleBot(room);
  }
  leave(id:string) {
    const room=this.#room(id);
    if(room.managedBy)throw Error('Use Leave tournament from the tournament lobby');
    if (room.game && !room.game.finished) throw Error('Active seats are reserved. Reconnect to resume; turns continue automatically.');
    room.members=room.members.filter(m=>m.id!==id); this.#membership.delete(id);
    if (!room.members.length) this.#rooms.delete(room.code);
    else if (room.owner===id) room.owner=room.members[0].id;
  }
  command(id:string,payload:unknown) {
    const command=decodeCommand(payload); const room=this.#room(id); const game=room.game;
    const key=`${id}:${command.actionId}`; const signature=JSON.stringify(command);
    const previous=room.actions.get(key);
    if (previous) { if (previous!==signature) throw Error('Action ID reused'); return; }
    if (!game || game.finished || command.matchId!==room.code || command.version!==room.version || command.turnId!==room.version) throw Error('Stale turn. Sync again.');
    if (this.#now()>=room.deadline!) { this.tick(); throw Error('Turn expired'); }
    const seat=room.members.findIndex(m=>m.id===id);
    if (game.turn!==seat) throw Error('Wait for your turn');
    const ok=command.type==='draw'?game.draw(seat,command.index):game.play(seat,command.card,command.type==='declareWrong');
    if (!ok) throw Error('Invalid move');
    room.actions.set(key,signature);
    if (room.actions.size>4096) room.actions.delete(room.actions.keys().next().value!);
    this.#advance(room,seat,'player');
  }
  social(id:string,payload:unknown) {
    const room=this.#room(id);
    if(!room.game || room.game.finished || !payload || typeof payload!=='object' || Array.isArray(payload)) throw Error('Invalid social event');
    const p=payload as Record<string,unknown>;
    if(Object.keys(p).sort().join(',')!=='kind,target,value')throw Error('Invalid social event');
    const seat=room.members.findIndex(m=>m.id===id);
    const choices:Record<string,string[]>={
      item:['tomato','egg','slipper','poop','confetti','laugh','heart','clap','fire','skeleton'],
      reaction:['😂','😎','😮','😤','😭','👏','👍','🤔','😅','❤️','🔥','😴','🤦','👎','💃'],
      chat:['Nice move!','Haha!','Well played!','Oh no!','Lucky!','Thulla! 😂','Better luck next time!','What a move!','Are you serious?',"Let's go!"],
    };
    if(typeof p.kind!=='string' || !Object.hasOwn(choices,p.kind) || typeof p.value!=='string' || !choices[p.kind].includes(p.value) ||
       !Number.isInteger(p.target) || Number(p.target)<0 || Number(p.target)>=room.capacity || p.kind==='item'&&p.target===seat) throw Error('Invalid social event');
    const now=this.#now(),last=this.#socialAt.get(id);
    if(last!==undefined && now-last<2000)throw Error('Wait 2 seconds before another expression');
    this.#socialAt.set(id,now);
    return {id:randomBytes(12).toString('hex'),kind:p.kind,value:p.value,sender:seat,
      target:p.kind==='item'?Number(p.target):seat,at:now};
  }
  #advance(room:Room,seat:number,origin:string) {
    room.version++; room.lastMove={version:room.version,seat,origin};
    room.deadline=room.game!.finished?null:this.#now()+TURN_SECONDS*1000;
    room.touched=this.#now();
    this.#scheduleBot(room);
  }
  #scheduleBot(room:Room) {
    room.botDue=room.game && !room.game.finished && room.members[room.game.turn].ai
      ? this.#now()+(room.members.every(m=>m.ai)?250:1500+randomInt(2001)):null;
  }
  tick(): string[] {
    const changed:string[]=[]; const now=this.#now();
    for (const room of this.#rooms.values()) {
      if(room.game && !room.game.finished && room.botDue!==null && now>=room.botDue && now<room.deadline!) {
        const seat=room.game.turn;room.game.expertMove();this.#advance(room,seat,'computer');changed.push(room.code);
      } else if (room.game && !room.game.finished && room.deadline!==null && now>=room.deadline) {
        const seat=room.game.turn; room.game.timeout(); this.#advance(room,seat,'timeout'); changed.push(room.code);
      }
      if (!room.managedBy && (!room.game || room.game.finished) && now-room.touched>2*60*60*1000) {
        for (const m of room.members) this.#membership.delete(m.id);
        this.#rooms.delete(room.code);
      }
    }
    for (const [token,s] of this.#sessions) if (now-s.seen>24*60*60*1000 && !this.#membership.has(s.id)) {
      this.#sessions.delete(token);this.#socialAt.delete(s.id);
    }
    return changed;
  }
  snapshot(id:string) {
    const room=this.#room(id); const seat=room.members.findIndex(m=>m.id===id);
    return {code:room.code,capacity:room.capacity,seat,owner:room.owner===id,
      fillExpertAI:room.fillExpertAI,tournament:room.managedBy??null,
      members:room.members.map((m,i)=>({seat:i,name:m.name,ready:m.ready,ai:m.ai===true,difficulty:m.ai?'expert':null})),
      version:room.version,turnId:room.version,deadline:room.deadline,serverNow:this.#now(),
      lastMove:room.lastMove,game:room.game?.view(seat)??null};
  }
}
