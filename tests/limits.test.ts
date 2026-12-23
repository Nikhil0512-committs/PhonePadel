import {expect,it} from 'vitest';
import {clientAddress, RateLimit, SocketLimits} from '../server/limits';


it('uses the socket IP for LAN requests and the client IP behind local cloudflared',()=>{
  const id=(remoteAddress:string,ip:string)=>clientAddress({socket:{remoteAddress},
    headers:{'cf-connecting-ip':ip}});
  expect(id('192.168.1.7','203.0.113.1')).toBe('192.168.1.7');
  expect(id('::ffff:127.0.0.1','203.0.113.1')).toBe('203.0.113.1');
  expect(id('127.0.0.1','2001:db8::1')).toBe(id('::1','2001:db8::ab'));
  expect(id('::1','bad value')).toBe('0:0:0:0::/64');
});

it('isolates budgets, refills over time and bounds retained IPs',()=>{
  const limit=new RateLimit(2,1,2);
  expect(limit.take('a',2,0)).toBe(true);
  expect(limit.take('a',1,500)).toBe(false);
  expect(limit.take('b',1,500)).toBe(true);
  expect(limit.take('c',1,500)).toBe(false);
  expect(limit.take('a',1,1000)).toBe(true);
  expect(limit.take('c',1,70000)).toBe(true);
});

it('shares room and connection quotas across sockets without blocking unrelated peers',()=>{
  const limits=new SocketLimits();
  const clients=Array.from({length:24},()=>limits.track('a'));
  expect(limits.accept('a')).toBe(false);
  expect(limits.accept('b')).toBe(true);
  clients[0]!.release();
  expect(limits.accept('a')).toBe(true);
  for(let i=0;i<12;i++)expect(clients[1]!.room('create_room')).toBe(true);
  expect(clients[2]!.room('create')).toBe(false);
  expect(clients[2]!.room('join')).toBe(true);
  expect(clients[2]!.frame(512)).toBe(true);
  expect(clients[2]!.frame(1024*1024)).toBe(false);
});
