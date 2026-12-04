import { randomInt } from 'node:crypto';
import { decodeCard, MAX_PLAYERS, MIN_PLAYERS, type Card, type Suit } from './contract.js';
import { ShootoutHandler } from './shootout.js';
import { PublicKnowledge, chooseExpertCard } from './expert.js';

type Play = { seat: number; card: Card };
type Violation = Play & { trick: number; lead: Suit };
const suits: Suit[] = ['clubs', 'diamonds', 'spades', 'hearts'];
const same = (a: Card, b: Card) => a.suit === b.suit && a.rank === b.rank;
const sort = (hand: Card[]) => hand.sort((a,b) => suits.indexOf(a.suit)-suits.indexOf(b.suit) || b.rank-a.rank);
function shuffle<T>(values: T[]): T[] {
  for (let i=values.length-1; i>0; i--) { const j=randomInt(i+1); [values[i],values[j]]=[values[j],values[i]]; }
  return values;
}

/** Server authority. Only view(seat) is sent over the network. */
export class MatchEngine {
  readonly seats: number;
  #hands: Card[][];
  #trick: Play[] = [];
  #lastTrick: Play[] = [];
  #discard: Card[] = [];
  #safe: number[] = [];
  #violations: Violation[] = [];
  #opening = true;
  #lastActive: number | null = null;
  #drawChoices: Card[] = [];
  #shootout: ShootoutHandler | null = null;
  #knowledge=new PublicKnowledge();
  turn: number;
  trickNumber = 1;
  finished = false;
  lastCollector: number | null = null;
  lastLeader: number | null = null;
  lastWasDeclared = false;
  shootoutWinner: number | null = null;
  lastCardWinner: number | null = null;

  constructor(seats: number, deal?: readonly (readonly Card[])[]) {
    if (!Number.isInteger(seats) || seats < MIN_PLAYERS || seats > MAX_PLAYERS) throw Error('Invalid player count');
    this.seats=seats;
    if (deal) {
      if (deal.length!==seats || deal.some(h=>h.length===0)) throw Error('Invalid deal');
      this.#hands=deal.map(h=>h.map(decodeCard));
      const all=this.#hands.flat();
      if (new Set(all.map(c=>`${c.suit}:${c.rank}`)).size!==all.length) throw Error('Duplicate cards');
    } else {
      const deck=shuffle(suits.flatMap(suit=>Array.from({length:13},(_,i)=>({suit,rank:i+2}))));
      this.#hands=Array.from({length:seats},()=>[]);
      deck.forEach((c,i)=>this.#hands[i%seats].push(c));
    }
    this.#hands.forEach(sort);
    this.turn=this.#hands.findIndex(h=>h.some(c=>c.suit==='spades' && c.rank===14));
    if (this.turn<0) throw Error('Deal must include ace of spades');
  }
  count(seat: number) { return this.#hands[seat].length; }
  isSafe(seat: number) { return this.#safe.includes(seat); }
  playable(seat: number): Card[] {
    if (this.finished || seat!==this.turn || this.isSafe(seat) || this.#shootout?.awaitingDraw) return [];
    return this.#opening ? this.#hands[seat].filter(c=>c.suit==='spades'&&c.rank===14) : [...this.#hands[seat]];
  }
  #violation(seat: number, card: Card): boolean {
    return this.playable(seat).some(c=>same(c,card)) && this.#trick.length>0 &&
      card.suit!==this.#trick[0].card.suit && this.#hands[seat].some(c=>this.#shootout
        ? this.#shootout.isLowerResponse(c) : c.suit===this.#trick[0].card.suit);
  }
  #remove(seat: number, card: Card, observeVoid=true) {
    const index=this.#hands[seat].findIndex(c=>same(c,card));
    if (index<0) throw Error('Card not owned');
    this.#hands[seat].splice(index,1);
    this.#knowledge.played(seat,card,observeVoid?this.#trick[0]?.card.suit:undefined);
  }
  play(seat: number, card: Card, declared=false): boolean {
    if (!this.playable(seat).some(c=>same(c,card))) return false;
    const violation=this.#violation(seat,card);
    if (declared) {
      if (!violation) return false;
      this.#remove(seat,card); this.#trick.push({seat,card});
      this.#shootout=null; this.#drawChoices=[];
      this.#finishTrick(true,seat); return true;
    }
    if (violation) this.#violations.push({seat,card,trick:this.trickNumber,
      lead:this.#shootout?.challenge?.suit ?? this.#trick[0].card.suit});
    this.#remove(seat,card); this.#trick.push({seat,card});
    if (this.#shootout) {
      const challenge=this.#shootout;
      const outcome=challenge.respond(card,this.count(seat));
      if (outcome==='thulla') { this.#shootout=null; this.#finishTrick(true); }
      else if (outcome==='holderWins') this.#finishWinner(seat);
      else {
        this.#knowledge.discard(this.#trick.map(p=>p.card));
        this.#discard.push(...this.#trick.map(p=>p.card)); this.#lastTrick=this.#trick; this.#trick=[];
        this.lastCollector=null; this.lastWasDeclared=false; this.trickNumber++;
        this.turn=challenge.drawer; this.#prepareDraw();
      }
      return true;
    }
    this.#opening=false;
    const thulla=this.#trick[0].card.suit!==card.suit;
    if (this.seats-this.#safe.length===2 && this.count(seat)===0 && this.#trick.length===2 && !thulla && card.rank<this.#trick[0].card.rank) {
      this.lastCardWinner=seat; this.#finishWinner(seat); return true;
    }
    if (this.seats-this.#safe.length===2 && this.count(seat)===0 && this.#trick.length===1) {
      this.#beginShootout(seat,this.#next(seat),card); return true;
    }
    if (thulla || this.#trick.length===this.seats-this.#safe.length) this.#finishTrick(thulla);
    else this.turn=this.#next(seat);
    return true;
  }
  #next(seat: number) {
    do { seat=(seat+1)%this.seats; } while(this.isSafe(seat));
    return seat;
  }
  #finishTrick(thulla: boolean, declared?: number) {
    const lead=declared ?? this.#trick.filter(p=>p.card.suit===this.#trick[0].card.suit)
      .reduce((a,b)=>a.card.rank>=b.card.rank?a:b).seat;
    const collector=thulla?lead:null;
    const cards=this.#trick.map(p=>p.card);
    if (collector===null) {this.#discard.push(...cards);this.#knowledge.discard(cards);}
    else { this.#hands[collector].push(...cards); sort(this.#hands[collector]);this.#knowledge.collect(collector,cards); }
    const emptied=this.#trick.map(p=>p.seat).filter(s=>this.count(s)===0);
    const beginDraw=!thulla && this.seats-this.#safe.length===2 && emptied.length===1;
    if (!beginDraw) this.#safe.push(...emptied);
    this.lastCollector=collector; this.lastWasDeclared=declared!==undefined;
    this.#lastTrick=this.#trick; this.#trick=[];
    if (beginDraw) { this.trickNumber++; this.#beginShootout(emptied[0],this.#next(emptied[0])); return; }
    const active=Array.from({length:this.seats},(_,i)=>i).filter(s=>!this.isSafe(s));
    this.finished=active.length<=1;
    this.#lastActive=active.length===1?active[0]:null;
    this.lastLeader=this.finished?null:this.isSafe(lead)?this.#next(lead):lead;
    if (!this.finished) { this.turn=this.lastLeader!; this.trickNumber++; }
  }
  #beginShootout(drawer: number, holder: number, initial: Card|null=null) {
    this.#shootout=new ShootoutHandler(drawer,holder,initial);
    this.turn=initial===null?drawer:holder; this.#prepareDraw();
  }
  #prepareDraw() {
    this.#drawChoices=this.#shootout?.awaitingDraw?shuffle([...this.#hands[this.#shootout.holder]]):[];
  }
  draw(seat: number, index: number): boolean {
    const c=this.#shootout;
    if (this.finished || !c?.awaitingDraw || seat!==c.drawer || !Number.isInteger(index) || index<0 || index>=this.#drawChoices.length) return false;
    const card=this.#drawChoices[index]; this.#drawChoices=[];
    this.#remove(c.holder,card,false); this.#trick.push({seat,card});
    const outcome=c.draw(card,this.count(c.holder));
    if (outcome==='drawerWins') this.#finishWinner(c.drawer);
    else if (outcome==='holderWins') this.#finishWinner(c.holder);
    else this.turn=c.holder;
    return true;
  }
  #finishWinner(winner: number) {
    this.#lastActive=this.#next(winner);
    this.#knowledge.discard(this.#trick.map(p=>p.card));
    this.#discard.push(...this.#trick.map(p=>p.card)); this.#lastTrick=this.#trick; this.#trick=[];
    if (this.#shootout) this.shootoutWinner=winner;
    if (!this.isSafe(winner)) this.#safe.push(winner);
    this.#shootout=null; this.#drawChoices=[]; this.lastCollector=null; this.lastLeader=null; this.finished=true;
  }
  /** Timeout is always legal; clients cannot choose its card or deadline. */
  timeout(): boolean {
    if (this.finished) return false;
    if (this.#shootout?.awaitingDraw) return this.draw(this.turn,randomInt(this.#drawChoices.length));
    let cards=this.playable(this.turn).filter(c=>!this.#violation(this.turn,c));
    const lower=this.#shootout ? cards.filter(c=>this.#shootout!.isLowerResponse(c)) : [];
    if (lower.length) cards=lower;
    return this.play(this.turn,cards[randomInt(cards.length)]);
  }
  expertMove():boolean {
    if(this.finished)return false;
    if(this.#shootout?.awaitingDraw)return this.draw(this.turn,randomInt(this.#drawChoices.length));
    let options=this.playable(this.turn).filter(c=>!this.#violation(this.turn,c));
    if(this.#shootout) {
      const lower=options.filter(c=>this.#shootout!.isLowerResponse(c));
      if(lower.length)options=lower;
      else {const off=options.filter(c=>c.suit!==this.#shootout!.challenge?.suit);if(off.length)options=off;}
    }
    if(this.#trick.length===0 && this.lastCollector===this.turn && !this.lastWasDeclared && options.length>1) {
      const received=this.#lastTrick.find(p=>p.seat===this.turn)?.card;
      if(received)options=options.filter(c=>!same(c,received));
    }
    const remaining=Array.from({length:this.seats-1},(_,i)=>(this.turn+i+1)%this.seats)
      .filter(s=>!this.isSafe(s)&&!this.#trick.some(p=>p.seat===s));
    const card=chooseExpertCard({hand:[...this.#hands[this.turn]],options,
      counts:this.#hands.map(h=>h.length),turn:this.turn,remaining,trick:[...this.#trick],knowledge:this.#knowledge});
    return this.play(this.turn,card);
  }
  view(seat: number) {
    if (!Number.isInteger(seat) || seat<0 || seat>=this.seats) throw Error('Invalid seat');
    // Clone everything, including card objects: callers cannot mutate authority.
    return structuredClone({
      seats:this.seats, turn:this.turn, hand:this.#hands[seat], counts:this.#hands.map(h=>h.length),
      safeOrder:this.#safe, table:this.#trick.length?this.#trick:this.#lastTrick,
      playable:this.playable(seat), activeSuit:this.#trick[0]?.card.suit??null,
      trickNumber:this.trickNumber, discardedCount:this.#discard.length,
      showingCompletedTrick:this.#trick.length===0&&this.#lastTrick.length>0,
      finished:this.finished, lastCollector:this.lastCollector,lastLeader:this.lastLeader,
      lastWasDeclared:this.lastWasDeclared,shootoutWinner:this.shootoutWinner,lastCardWinner:this.lastCardWinner,
      drawChoiceCount:this.#drawChoices.length,
      losers:!this.finished?[]:this.#violations.length?[...new Set(this.#violations.map(v=>v.seat))]:this.#lastActive===null?[]:[this.#lastActive],
      matchViolations:this.finished?this.#violations:[],
      shootout:this.#shootout?{drawer:this.#shootout.drawer,holder:this.#shootout.holder,
        challenge:this.#shootout.challenge,previousResponse:this.#shootout.previousResponse}:null,
    });
  }
}
