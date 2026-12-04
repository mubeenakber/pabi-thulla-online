import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WebSocketGateway } from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { RoomService } from './rooms.js';
import { TournamentService } from './tournaments.js';

export async function createOnlineApp({requestLimit=40}:{requestLimit?:number}={}) {
  const rooms=new RoomService(); const clients=new Map<string,Socket>();
  const tournaments=new TournamentService(rooms);
  const ipCounts=new Map<string,number>();
  const publish=(code:string|undefined)=> {
    if (!code) return;
    for (const [id,socket] of clients) if (rooms.roomCode(id)===code) socket.emit('room',rooms.snapshot(id));
  };
  const publishTournament=(code:string|undefined)=> {
    if(!code)return;
    for(const [id,socket] of clients)if(tournaments.tournamentCode(id)===code) {
      socket.emit('tournament',tournaments.snapshot(id));
      if(rooms.roomCode(id))socket.emit('room',rooms.snapshot(id));
      else socket.emit('roomCleared');
    }
  };
  class RoomGateway {
    handleConnection(socket:Socket) {
      const ip=socket.handshake.address;
      const count=ipCounts.get(ip)??0;
      if (count>=20) { socket.disconnect(true); return; }
      ipCounts.set(ip,count+1);
      socket.once('disconnect',()=> { const n=(ipCounts.get(ip)??1)-1; if(n)ipCounts.set(ip,n);else ipCounts.delete(ip); });
      let session:ReturnType<RoomService['session']>;
      try { session=rooms.session(socket.handshake.auth?.token); }
      catch { socket.emit('sessionExpired'); socket.disconnect(true); return; }
      const {id,token}=session;
      clients.get(id)?.disconnect(true); clients.set(id,socket);
      socket.emit('session',{token});
      let windowStart=Date.now(),requests=0;
      socket.on('request',(message:unknown,ack:unknown)=> {
        if (typeof ack!=='function') return;
        const reply=ack as (value:unknown)=>void;
        try {
          if (Date.now()-windowStart>10000) { requests=0; windowStart=Date.now(); }
          if (++requests>requestLimit) throw Error('Too many requests. Wait a moment.');
          if (clients.get(id)!==socket) throw Error('Connection replaced');
          if (!message || typeof message!=='object' || Array.isArray(message)) throw Error('Invalid request');
          const m=message as Record<string,unknown>; const before=rooms.roomCode(id);
          const beforeTournament=tournaments.tournamentCode(id);
          if(beforeTournament&&['create','join'].includes(m.type as string))throw Error('Leave your tournament before joining a private room');
          switch(m.type) {
            case 'create': rooms.create(id,m.capacity); break;
            case 'join': rooms.join(id,m.code); break;
            case 'ready': rooms.ready(id,m.ready); break;
            case 'expertFill': rooms.setExpertFill(id,m.enabled); break;
            case 'tournamentCreate': tournaments.create(id,m.capacity,m.tableSize);break;
            case 'tournamentJoin': tournaments.join(id,m.code);break;
            case 'tournamentReady': tournaments.ready(id,m.ready);break;
            case 'tournamentFill': tournaments.setFill(id,m.enabled);break;
            case 'tournamentStart': tournaments.start(id);break;
            case 'tournamentLeave': tournaments.leave(id);break;
            case 'start': rooms.start(id); break;
            case 'leave': rooms.leave(id); break;
            case 'command': rooms.command(id,m.command); break;
            case 'social': {
              const event=rooms.social(id,m.event);
              for(const [memberId,client] of clients) if(rooms.roomCode(memberId)===before)client.emit('social',event);
              reply({ok:true,room:rooms.snapshot(id),tournament:beforeTournament?tournaments.snapshot(id):null});return;
            }
            case 'sync': break;
            default: throw Error('Invalid request');
          }
          publish(before); publish(rooms.roomCode(id));
          publishTournament(beforeTournament);publishTournament(tournaments.tournamentCode(id));
          reply({ok:true,room:rooms.roomCode(id)?rooms.snapshot(id):null,
            tournament:tournaments.tournamentCode(id)?tournaments.snapshot(id):null});
        } catch(error) { reply({ok:false,error:error instanceof Error?error.message:'Request failed'}); }
      });
      socket.once('disconnect',()=> { if(clients.get(id)===socket)clients.delete(id); });
      if (rooms.roomCode(id)) socket.emit('room',rooms.snapshot(id));
      if(tournaments.tournamentCode(id))socket.emit('tournament',tournaments.snapshot(id));
    }
  }
  WebSocketGateway({transports:['websocket'],maxHttpBufferSize:8192,perMessageDeflate:false})(RoomGateway);
  class OnlineModule {}
  Module({providers:[RoomGateway]})(OnlineModule);
  const app=await NestFactory.create(OnlineModule,{logger:false});
  app.getHttpAdapter().get('/healthz',(_req:unknown,res:{json:(body:unknown)=>void})=>res.json({status:'ok'}));
  const timer=setInterval(()=> {
    for(const code of rooms.tick()) {
      publish(code);
      if(rooms.tournamentResult(code))publishTournament(rooms.tournamentForRoom(code));
    }
    for(const code of tournaments.tick())publishTournament(code);
  },250);
  timer.unref();
  const close=app.close.bind(app);
  app.close=async()=> {clearInterval(timer);await close();};
  return app;
}
