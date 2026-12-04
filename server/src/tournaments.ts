import {randomBytes,randomInt} from 'node:crypto';
import {RoomService,type Member} from './rooms.js';

type Entry=Member & {seed:number;state:'waiting'|'playing'|'bye'|'eliminated'|'winner';byes:number};
type Tournament={code:string;owner:string;capacity:64|128;tableSize:number;fillAI:boolean;
  entries:Entry[];phase:number;status:'waiting'|'playing'|'betweenPhases'|'complete'|'cancelled';
  tables:string[];byes:string[];next:string[];winners:string[];advanceAt:number|null;touched:number;reason:string|null};
const first=['Ali','Sara','Hamza','Zara','Bilal','Noor','Omar','Hira','Usman','Ayesha','Saad','Mariam','Rehan','Iqra','Hassan','Sana'];
const last=['Khan','Malik','Shah','Ahmed','Iqbal','Raza','Farooq','Ali','Butt','Mirza','Dar','Saeed','Qureshi','Zafar','Nadeem','Abbas'];
function shuffled<T>(values:T[]):T[] {
  const copy=[...values];for(let i=copy.length-1;i>0;i--){const j=randomInt(i+1);[copy[i],copy[j]]=[copy[j],copy[i]];}return copy;
}
/** Invitation-only tournament pilot; no scores, payments or client-decided results. */
export class TournamentService {
  #tournaments=new Map<string,Tournament>();
  #membership=new Map<string,string>();
  #rooms:RoomService;#now:()=>number;
  constructor(rooms:RoomService,now:()=>number=Date.now){this.#rooms=rooms;this.#now=now;}
  tournamentCode(id:string){return this.#membership.get(id);}
  #get(id:string){const t=this.#tournaments.get(this.#membership.get(id)??'');if(!t)throw Error('Join a tournament first');return t;}
  #checkFree(id:string){if(this.#membership.has(id)||this.#rooms.roomCode(id))throw Error('Leave your existing room or tournament first');}
  create(id:string,size:unknown,tableSize:unknown) {
    this.#checkFree(id);
    if(size!==64&&size!==128)throw Error('Choose 64 or 128 entrants');
    if(![5,6,7].includes(Number(tableSize))||typeof tableSize!=='number')throw Error('Choose 5 to 7 players per table');
    if([...this.#tournaments.values()].filter(t=>['waiting','playing','betweenPhases'].includes(t.status)).length>=2)throw Error('Tournament pilot is full. Try after an event finishes.');
    let code:string;do{code=`T${randomBytes(3).toString('hex').toUpperCase()}`;}while(this.#tournaments.has(code));
    const t:Tournament={code,owner:id,capacity:size,tableSize,fillAI:true,entries:[],phase:0,status:'waiting',
      tables:[],byes:[],next:[],winners:[],advanceAt:null,touched:this.#now(),reason:null};
    this.#tournaments.set(code,t);this.#add(t,id,false);return code;
  }
  #add(t:Tournament,id:string,ai:boolean) {
    const available=first.flatMap(a=>last.map(b=>`${a} ${b}`)).filter(n=>!t.entries.some(e=>e.name===n));
    t.entries.push({id,name:available[randomInt(available.length)],ready:ai,ai,
      seed:Math.max(-1,...t.entries.map(e=>e.seed))+1,state:'waiting',byes:0});
    if(!ai)this.#membership.set(id,t.code);t.touched=this.#now();
  }
  join(id:string,code:unknown) {
    this.#checkFree(id);
    if(typeof code!=='string'||!/^T[0-9A-F]{6}$/.test(code))throw Error('Invalid tournament code');
    const t=this.#tournaments.get(code);if(!t)throw Error('Tournament not found');
    if(t.status!=='waiting')throw Error('Tournament has already started');
    if(t.entries.length>=t.capacity)throw Error('Tournament is full');this.#add(t,id,false);
  }
  ready(id:string,value:unknown) {
    const t=this.#get(id);if(t.status!=='waiting'||typeof value!=='boolean')throw Error('Invalid tournament readiness');
    t.entries.find(e=>e.id===id)!.ready=value;t.touched=this.#now();
  }
  setFill(id:string,value:unknown) {
    const t=this.#get(id);if(t.owner!==id||t.status!=='waiting'||typeof value!=='boolean')throw Error('Only the waiting tournament owner can change filling');
    t.fillAI=value;
  }
  start(id:string) {
    const t=this.#get(id);
    if(t.owner!==id||t.status!=='waiting')throw Error('Only the owner can start a waiting tournament');
    if(t.entries.some(e=>!e.ready))throw Error('Every joined human must be ready');
    if(t.entries.length<t.capacity&&!t.fillAI)throw Error('Wait for more entrants or enable Expert AI filling');
    if(!this.#rooms.canCreateTables(Math.floor(t.capacity/t.tableSize)+1))throw Error('Not enough server table capacity');
    while(t.entries.length<t.capacity)this.#add(t,`ai_${randomBytes(16).toString('hex')}`,true);
    this.#beginPhase(t,shuffled(t.entries.map(e=>e.id)));
  }
  #beginPhase(t:Tournament,ids:string[]) {
    t.phase++;t.tables=[];t.byes=[];t.next=[];t.advanceAt=null;t.status='playing';t.touched=this.#now();
    if(ids.length<=2){this.#finish(t,ids);return;}
    const entries=ids.map(id=>t.entries.find(e=>e.id===id)!);
    if(ids.length<=7) {
      // A 3/4-player final is possible only after multiple disqualifications.
      t.tables=[this.#rooms.createTournamentTable(entries,t.code)];
      entries.forEach(e=>e.state='playing');return;
    }
    const remainder=ids.length%t.tableSize;
    const byeCount=remainder>0&&remainder<5?remainder:0;
    const byeEntries=shuffled(entries).sort((a,b)=>a.byes-b.byes).slice(0,byeCount);
    for(const e of byeEntries){e.state='bye';e.byes++;t.byes.push(e.id);}
    const playing=shuffled(entries.filter(e=>!t.byes.includes(e.id)));
    for(let i=0;i<playing.length;i+=t.tableSize) {
      const group=playing.slice(i,i+t.tableSize);group.forEach(e=>e.state='playing');
      t.tables.push(this.#rooms.createTournamentTable(group,t.code));
    }
  }
  #finish(t:Tournament,winners:string[]) {
    t.status=winners.length===2?'complete':'cancelled';t.winners=winners.length===2?winners:[];
    if(t.status==='cancelled')t.reason='Not enough eligible players remain to award two winners.';
    for(const e of t.entries)e.state=t.winners.includes(e.id)?'winner':'eliminated';
    t.advanceAt=null;t.touched=this.#now();
  }
  tick():string[] {
    const changed:string[]=[];
    for(const t of this.#tournaments.values()) {
      if(t.status==='playing') {
        const results=t.tables.map(code=>this.#rooms.tournamentResult(code));
        if(results.some(r=>r===null))continue;
        const safe=results.flatMap(r=>r!.safe);
        if(t.tables.length===1&&t.byes.length===0) {
          this.#finish(t,safe.slice(0,2));changed.push(t.code);continue;
        }
        t.next=[...t.byes,...safe];
        for(const e of t.entries)if(e.state==='playing'||e.state==='bye')e.state=t.next.includes(e.id)?'waiting':'eliminated';
        t.status='betweenPhases';t.advanceAt=this.#now()+10000;changed.push(t.code);
      } else if(t.status==='betweenPhases'&&this.#now()>=t.advanceAt!) {
        if(!this.#rooms.canCreateTables(Math.floor(t.next.length/t.tableSize)+1)) {
          // Remove this event's finished tables before checking the next allocation.
          for(const code of t.tables)this.#rooms.removeTournamentTable(code,t.code);
          t.tables=[];
          if(!this.#rooms.canCreateTables(Math.floor(t.next.length/t.tableSize)+1)){t.advanceAt=this.#now()+10000;continue;}
        } else for(const code of t.tables)this.#rooms.removeTournamentTable(code,t.code);
        this.#beginPhase(t,t.next);changed.push(t.code);
      }
      if(['waiting','complete','cancelled'].includes(t.status)&&this.#now()-t.touched>2*60*60*1000) {
        for(const e of t.entries)if(this.#membership.get(e.id)===t.code)this.#membership.delete(e.id);
        for(const code of t.tables)this.#rooms.removeTournamentTable(code,t.code);
        this.#tournaments.delete(t.code);changed.push(t.code);
      }
    }
    return changed;
  }
  leave(id:string) {
    const t=this.#get(id),e=t.entries.find(e=>e.id===id)!;
    if(['playing','betweenPhases'].includes(t.status)&&e.state!=='eliminated')throw Error('Your active tournament seat is reserved. Reconnect to resume.');
    this.#membership.delete(id);
    this.#rooms.releaseTournamentSeat(id,t.code);
    if(t.status==='waiting') {
      t.entries=t.entries.filter(e=>e.id!==id);
      if(!t.entries.length){this.#tournaments.delete(t.code);return;}
      if(t.owner===id)t.owner=t.entries[0].id;
    }
  }
  snapshot(id:string) {
    const t=this.#get(id),entry=t.entries.find(e=>e.id===id)!;
    return {code:t.code,capacity:t.capacity,tableSize:t.tableSize,fillExpertAI:t.fillAI,
      owner:t.owner===id,phase:t.phase,status:t.status,advanceAt:t.advanceAt,serverNow:this.#now(),
      entrantCount:t.entries.length,humanCount:t.entries.filter(e=>!e.ai).length,
      aiCount:t.entries.filter(e=>e.ai).length,tableCount:t.tables.length,
      completedTables:t.tables.filter(code=>this.#rooms.tournamentResult(code)!==null).length,
      state:entry.state,ready:entry.ready,reason:t.reason,
      winners:t.winners.map(w=>{const e=t.entries.find(e=>e.id===w)!;return {name:e.name,ai:e.ai===true};}),
      entrants:t.entries.map(e=>({seed:e.seed,name:e.name,ai:e.ai===true,state:e.state,ready:e.ready,you:e.id===id})),
    };
  }
}
