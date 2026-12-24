import {afterEach,expect,it,vi} from 'vitest';
import {AccountConnection} from '../server/recovery';
import {WebSocketTransport} from '../src/shared/wsTransport';

afterEach(()=>{
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('coalesces startup retries and stops trying when Neon recovers',async()=>{
  vi.useFakeTimers();
  const db={query:vi.fn().mockResolvedValue({rows:[]}),end:vi.fn()};
  const connect=vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue(db);
  const accounts=new AccountConnection(connect);
  await Promise.all([accounts.start(),accounts.start()]);
  expect(accounts.available).toBe(false);
  expect(connect).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2500);
  expect(accounts.available).toBe(true);
  await vi.advanceTimersByTimeAsync(90000);
  expect(connect).toHaveBeenCalledTimes(2);
  expect(db.query).not.toHaveBeenCalled();
});

it('checks a dropped pool without replaying writes or retrying constraint errors',async()=>{
  vi.useFakeTimers();
  const failure=Object.assign(Error('reset'),{code:'ECONNRESET'});
  const query=vi.fn().mockRejectedValueOnce({code:'23505'}).mockRejectedValueOnce(failure)
    .mockRejectedValueOnce(failure).mockResolvedValue({rows:[]});
  const accounts=new AccountConnection(async()=>({query,end:vi.fn()}));
  await accounts.start();
  await expect(accounts.query('duplicate')).rejects.toMatchObject({code:'23505'});
  expect(accounts.available).toBe(true);
  await expect(accounts.query('write')).rejects.toThrow('reset');
  expect(accounts.available).toBe(false);
  await expect(accounts.query('other')).rejects.toThrow('reconnecting');
  await vi.advanceTimersByTimeAsync(2000);
  expect(accounts.available).toBe(false);
  await vi.advanceTimersByTimeAsync(4000);
  expect(accounts.available).toBe(true);
  expect(query.mock.calls.map(c=>c[0])).toEqual(['duplicate','write','SELECT 1','SELECT 1']);
});

it('recovers an unresponsive socket and ignores the old close event',()=>{
  vi.useFakeTimers();
  vi.stubGlobal('window',globalThis);
  const sockets:FakeSocket[]=[];
  class FakeSocket extends EventTarget {
    static OPEN=1;
    readyState=1;
    close=vi.fn();
    send=vi.fn();
    constructor(){super();sockets.push(this);}
  }
  vi.stubGlobal('WebSocket',FakeSocket);
  const transport=new WebSocketTransport({url:'ws://localhost/ws',pingIntervalMs:1000});
  transport.connect();
  sockets[0]!.dispatchEvent(new Event('open'));
  vi.advanceTimersByTime(22000);
  expect(sockets[0]!.close).toHaveBeenCalledOnce();
  expect(sockets).toHaveLength(2);
  sockets[1]!.dispatchEvent(new Event('open'));
  sockets[0]!.dispatchEvent(new Event('close'));
  expect(transport.status).toBe('connected');
  transport.disconnect();
  vi.advanceTimersByTime(60000);
  expect(sockets).toHaveLength(2);
});
