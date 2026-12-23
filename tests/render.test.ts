import {expect,it,vi,afterEach} from 'vitest';
import {clientAddress,renderOrigin,renderRequest} from '../server/limits';

afterEach(()=>vi.unstubAllEnvs());
it('pins the public HTTPS host and ignores untrusted leftmost forwarding entries',()=>{
  vi.stubEnv('RENDER','true');
  vi.stubEnv('RENDER_EXTERNAL_HOSTNAME','game-test.onrender.com');
  const headers={host:'game-test.onrender.com','x-forwarded-for':'203.0.113.8, 192.0.2.3'};
  const socket={remoteAddress:'10.0.0.7'};
  expect(renderOrigin()).toBe('https://game-test.onrender.com');
  expect(renderRequest(headers)).toBe(true);
  expect(renderRequest({host:'evil.onrender.com'})).toBe(false);
  expect(clientAddress({headers,socket})).toBe('192.0.2.3');
  vi.stubEnv('RENDER','false');
  expect(clientAddress({headers,socket})).toBe('10.0.0.7');
});
