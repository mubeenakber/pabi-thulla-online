import { randomInt } from 'node:crypto';
import type { Card, Suit } from './contract.js';
const suits:Suit[]=['clubs','diamonds','spades','hearts'];
const key=(c:Card)=>`${c.suit}:${c.rank}`;
type Play={seat:number;card:Card};

/** Knowledge comes exclusively from public plays and public pile transfers. */
export class PublicKnowledge {
  readonly known=new Map<number,Map<string,Card>>();
  readonly voids=new Map<number,Set<Suit>>();
  readonly discards=new Map<string,Card>();
  played(seat:number,card:Card,lead?:Suit) {
    this.known.get(seat)?.delete(key(card));
    if(lead && lead!==card.suit) {
      if(!this.voids.has(seat))this.voids.set(seat,new Set());
      this.voids.get(seat)!.add(lead);
    }
  }
  collect(seat:number,cards:Card[]) {
    if(!this.known.has(seat))this.known.set(seat,new Map());
    for(const c of cards) {this.known.get(seat)!.set(key(c),c);this.voids.get(seat)?.delete(c.suit);}
  }
  discard(cards:Card[]) {for(const c of cards)this.discards.set(key(c),c);}
}

/** Expert information-set sampling. No opponent hand or hidden deck is accepted. */
export function chooseExpertCard(input:{hand:Card[];options:Card[];counts:number[];
  turn:number;remaining:number[];trick:Play[];knowledge:PublicKnowledge}, roll:(max:number)=>number=randomInt):Card {
  const {hand,options,counts,turn,remaining,trick,knowledge:k}=input;
  if(!options.length)throw Error('No legal expert move');
  if(options.length===1)return options[0];
  const visible=new Set([...hand,...k.discards.values(),...trick.map(p=>p.card),
    ...[...k.known.values()].flatMap(m=>[...m.values()])].map(key));
  const unseen=suits.flatMap(suit=>Array.from({length:13},(_,i)=>({suit,rank:i+2}))).filter(c=>!visible.has(key(c)));
  const scores=options.map(()=>0),samples=48;
  for(let sample=0;sample<samples;sample++) {
    const pool=[...unseen];
    for(let i=pool.length-1;i>0;i--) {const j=roll(i+1);[pool[i],pool[j]]=[pool[j],pool[i]];}
    const estimates=new Map<number,Card[]>();
    const order=[...remaining];
    for(let i=order.length-1;i>0;i--) {const j=roll(i+1);[order[i],order[j]]=[order[j],order[i]];}
    for(const seat of order) {
      const cards=[...(k.known.get(seat)?.values()??[])];
      while(cards.length<counts[seat] && pool.length) {
        const voids=k.voids.get(seat);
        const preferred=voids && roll(5)!==0?pool.findIndex(c=>!voids.has(c.suit)):-1;
        cards.push(pool.splice(preferred<0?pool.length-1:preferred,1)[0]);
      }
      estimates.set(seat,cards);
    }
    options.forEach((card,index)=> {
      const lead=trick[0]?.card.suit??card.suit;
      let highest:Play={seat:turn,card};
      for(const p of trick)if(p.card.suit===lead && (highest.card.suit!==lead || p.card.rank>highest.card.rank))highest=p;
      let pile=trick.length+1,stopped=card.suit!==lead,clearing=0;
      if(!stopped)for(const seat of remaining) {
        pile++;
        const matching=estimates.get(seat)!.filter(c=>c.suit===lead);
        if(!matching.length) {stopped=true;if(counts[seat]===1)clearing++;break;}
        const low=matching.reduce((a,b)=>a.rank<=b.rank?a:b);
        if(low.rank>highest.card.rank)highest={seat,card:low};
        if(counts[seat]===1)clearing++;
      }
      let score=-clearing*1.8;
      if(stopped && highest.seat===turn)score-=pile*2.6;
      else {if(hand.length===1)score+=12;if(stopped && counts[highest.seat]>1)score+=pile*.25;if(!stopped && highest.seat===turn)score+=.35;}
      scores[index]+=score;
    });
  }
  const value=(i:number)=>scores[i]/samples+options[i].rank*.045+(hand.filter(c=>c.suit===options[i].suit).length===1?.45:0);
  return options.reduce((best,c,i)=>value(i)>value(options.indexOf(best))?c:best);
}
