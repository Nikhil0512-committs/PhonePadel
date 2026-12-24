import type { Store } from './accounts.js';

type Database = Store & {end():Promise<void>};

// A single reconnect loop per process. A failed write may already have
// committed, so recovery only probes the pool and never replays a query.
export class AccountConnection implements Store {
  private pool?:Database;
  private timer?:ReturnType<typeof setTimeout>;
  private attempt?:Promise<void>;
  private failures=0;
  private healthy=false;

  constructor(private readonly connect:()=>Promise<Database>) {}
  get available() {return this.healthy;}

  start(replace=false):Promise<void> {
    if(this.attempt) return this.attempt;
    if(this.healthy && !replace) return Promise.resolve();
    clearTimeout(this.timer);
    this.timer=undefined;
    this.attempt=this.open(replace).finally(()=>{this.attempt=undefined;});
    return this.attempt;
  }

  private async open(replace:boolean) {
    try {
      if(this.pool && !replace) {
        // pg discards broken sockets. Reuse the pool without rerunning migrations.
        await this.pool.query('SELECT 1');
      } else {
        const old=this.pool;
        this.pool=await this.connect();
        if(old && old!==this.pool) void old.end().catch(()=>{});
      }
      this.healthy=true;
      this.failures=0;
      console.log('Account database ready');
    } catch {
      this.schedule(replace);
    }
  }

  private schedule(replace=false) {
    if(this.timer) return;
    this.healthy=false;
    const delay=Math.min(60000,1500*2**Math.min(6,this.failures++));
    if(this.failures===1) console.warn('Account database unavailable. Retrying automatically.');
    this.timer=setTimeout(()=>{void this.start(replace);},delay+Math.random()*400);
    this.timer.unref();
  }

  async query(sql:string,args?:unknown[]) {
    const current=this.pool;
    if(!current || !this.healthy) throw Error('Accounts reconnecting');
    try {
      return await current.query(sql,args);
    } catch(err) {
      const code=String((err as {code?:string})?.code??'');
      // Don't take other accounts offline for SQL errors such as duplicate names.
      if(current===this.pool && !this.attempt &&
         (!code || /^(08|57P0[123]|53300|E(CONN|PIPE|TIMEDOUT|HOST|NET|AI_|NOTFOUND))/.test(code)))
        this.schedule();
      throw err;
    }
  }
}
