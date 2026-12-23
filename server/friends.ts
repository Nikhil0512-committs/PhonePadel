import type { Store } from './accounts.js';
import type { RoomManager } from './roomManager.js';

type Invite={from:string; to:string; code:string; token:string; expires:number; key:string};
export class Friends {
  private invites=new Map<string,Invite>();
  private rates=new Map<string,{count:number;until:number}>();
  constructor(private rooms:RoomManager) {}

  private pending(from:string,to:string) {
    const invite=this.invites.get(from);
    if(!invite || invite.to!==to || invite.expires<=Date.now()) return;
    const pair=this.rooms.matchSessions(invite.code,invite.token);
    if(pair?.host===invite.key && !pair.guest) return invite.code;
  }

  async list(db:Store,id:string) {
    const {rows}=await db.query(`select p.id,p.name,
      case when f.accepted then 'friend' when f.sender=$1 then 'outgoing' else 'incoming' end status,
      f.accepted and exists(select 1 from phonepadel.sessions s where s.player=p.id
        and s.expires>now() and s.token=any($2::text[])) as online
      from phonepadel.friends f join phonepadel.players p
        on p.id=case when f.sender=$1 then f.recipient else f.sender end
      where f.sender=$1 or f.recipient=$1 order by online desc,p.name`,[id,this.rooms.onlineSessions()]);
    return rows.map(r=>({name:r.name,status:r.status,online:r.online,
      invite:r.status==='friend'?this.pending(r.id,id):undefined,
      sent:r.status==='friend' && !!this.pending(id,r.id)}));
  }

  async change(db:Store,id:string,key:string,b:Record<string,unknown>) {
    const now=Date.now();
    for(const [k,v] of this.rates) if(v.until<=now) this.rates.delete(k);
    for(const [k,v] of this.invites) if(v.expires<=now) this.invites.delete(k);
    const rate=this.rates.get(id)??{count:0,until:now+60000};
    this.rates.set(id,rate);
    if(++rate.count>24) return 'Please wait a minute before trying again.';
    if(typeof b.name!=='string'||!/^[a-z0-9_]{3,20}$/i.test(b.name)) return 'Enter a valid player name.';
    const other=(await db.query('select id from phonepadel.players where name=$1 and id<>$2',[b.name.toLowerCase(),id])).rows[0]?.id;
    if(!other) return 'Enter another player’s exact username.';
    const args=[id,other];
    const pair='((sender=$1 and recipient=$2) or (sender=$2 and recipient=$1))';
    let sql:string;
    switch(b.action){
      case 'request':
        sql='insert into phonepadel.friends(sender,recipient) values($1,$2) on conflict do nothing';break;
      case 'accept':
        sql='update phonepadel.friends set accepted=true where recipient=$1 and sender=$2 and not accepted';break;
      case 'decline':
        sql='delete from phonepadel.friends where recipient=$1 and sender=$2 and not accepted';break;
      case 'cancel':
        sql='delete from phonepadel.friends where sender=$1 and recipient=$2 and not accepted';break;
      case 'remove':
        sql='delete from phonepadel.friends where accepted and '+pair;break;
      case 'invite': {
        if(typeof b.room!=='string'||typeof b.screenToken!=='string') return 'Open an online room first.';
        const session=this.rooms.matchSessions(b.room,b.screenToken);
        if(!session || session.host!==key || session.guest) return 'Your room must be connected and open.';
        if(!(await db.query('select 1 from phonepadel.friends where accepted and '+pair,args)).rows.length)
          return 'Only friends can challenge each other.';
        this.invites.set(id,{from:id,to:other,code:b.room,token:b.screenToken,key,expires:now+120000});
        return;
      }
      case 'dismiss':
        if(this.invites.get(other)?.to===id) this.invites.delete(other);
        return;
      case 'withdraw':
        if(this.invites.get(id)?.to===other) this.invites.delete(id);
        return;
      default: return 'Unknown friend action.';
    }
    if(!(await db.query(sql+' returning sender',args)).rows.length) return 'Relationship already changed. Refresh your friends list.';
    if(b.action==='remove'){
      if(this.invites.get(id)?.to===other) this.invites.delete(id);
      if(this.invites.get(other)?.to===id) this.invites.delete(other);
    }
  }
}
