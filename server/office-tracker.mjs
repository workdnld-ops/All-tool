import { hasSession } from './toolbox-auth.mjs';
import { BoardConflict, changeBoard, cleaningRoster, emptyBoard } from '../apps/office-tracker/model.mjs';

export const OFFICE_PATH='/apps/office-tracker/';
export const officeFiles=new Set(['','index.html','app.mjs','model.mjs','styles.css'].map(file=>OFFICE_PATH+file));
const COOKIE='__Secure-office-tracker';
const rosterUrl='https://money-card-6bf98-default-rtdb.firebaseio.com/users/single-user/cleaningSchedule/staff.json';
const schema=`CREATE TABLE IF NOT EXISTS office_tracker (
  id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL, payload TEXT NOT NULL, invite_hash TEXT
)`;
const maxRequestBytes=400000;
const noStore={'Cache-Control':'private, no-store','CDN-Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',Vary:'Cookie'};
const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{...noStore,...headers}});
const tokenValid=token=>typeof token==='string'&&/^[a-f0-9]{64}$/.test(token);
const hex=bytes=>Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
const digest=async token=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)));
const cookieToken=request=>(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
const accessCookie=token=>`${COOKIE}=${token}; Path=${OFFICE_PATH}; HttpOnly; Secure; SameSite=Lax; Max-Age=${60*60*24*30}`;

async function getRow(db) {
  const table=await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'office_tracker'").first();
  return table ? db.prepare('SELECT version, payload, invite_hash FROM office_tracker WHERE id = 1').first() : null;
}
async function initialize(db) {
  await db.prepare(schema).run();
  await db.prepare('INSERT INTO office_tracker (id, version, payload) VALUES (1, 0, ?) ON CONFLICT(id) DO NOTHING').bind(JSON.stringify(emptyBoard())).run();
}
async function getRoster(fetcher) {
  const response=await fetcher(rosterUrl,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(6500)});
  if (!response.ok) throw new Error('Roster unavailable');
  return cleaningRoster(await response.json());
}
async function readInput(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||'') || Number(request.headers.get('Content-Length'))>maxRequestBytes) return null;
  const reader=request.body?.getReader();
  if (!reader) return null;
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0, data='';
  try {
    while (true) {
      const {done,value}=await reader.read();
      if (done) break;
      size+=value.length;
      if (size>maxRequestBytes) { await reader.cancel(); return null; }
      data+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(data+decoder.decode());
  } catch { return null; }
  finally { reader.releaseLock(); }
}

export async function handleOfficeTracker(request,env,fetcher=fetch) {
  const url=new URL(request.url);
  if (!['GET','POST'].includes(request.method)) return json({error:'method'},405);
  if (request.method==='POST' && request.headers.get('Origin')!==url.origin) return json({error:'origin'},403);
  const owner=url.searchParams.get('share')!=='1'&&await hasSession(request,env), token=cookieToken(request);
  if (request.method==='GET' && !owner && !tokenValid(token)) return json({error:'invite'},401);
  if (!env.MEMBER_TRACKING_DB) return json({error:'庶務追蹤尚未連線'},503);
  const db=env.MEMBER_TRACKING_DB;
  try {
    const body=request.method==='POST'?await readInput(request):null;
    if (request.method==='POST' && !body) return json({error:'資料格式不正確'},400);
    let current=await getRow(db);
    if (body?.action==='join') {
      if (!tokenValid(body.token) || !current?.invite_hash || current.invite_hash!==await digest(body.token)) return json({error:'邀請連結無效或已撤銷'},401);
      return json({joined:true},200,{'Set-Cookie':accessCookie(body.token)});
    }
    const guestHash=(!owner && tokenValid(token))?await digest(token):'';
    if (!owner && (!guestHash || guestHash!==current?.invite_hash)) return json({error:'invite'},401);
    if (request.method==='GET') {
      if (url.searchParams.get('view')==='roster') return json({people:await getRoster(fetcher)});
      return json({role:owner?'owner':'guest',sharing:Boolean(current?.invite_hash),version:current?.version??0,board:current?JSON.parse(current.payload):emptyBoard()});
    }
    if (body.action==='share' || body.action==='revoke') {
      if (!owner) return json({error:'只有管理者可以設定分享'},403);
      if (!current) await initialize(db);
      const token=body.action==='share'?hex(crypto.getRandomValues(new Uint8Array(32))):null;
      await db.prepare('UPDATE office_tracker SET invite_hash = ? WHERE id = 1').bind(token?await digest(token):null).run();
      return json({sharing:Boolean(token),url:token?url.origin+OFFICE_PATH+'?share=1#access='+token:null});
    }
    if (body.action!=='change') return json({error:'無效操作'},400);
    const command=body.command;
    if (!owner && command?.type!=='cell') return json({error:'同仁只能編輯現有儲存格'},403);
    if (!current) { await initialize(db); current=await getRow(db); }
    const needsRoster=command?.type==='cell'&&command.column==='assignee'&&command.value
      || command?.type==='paste-rows'&&Array.isArray(command.rows)&&command.rows.some(row=>row?.assignee);
    const roster=needsRoster?await getRoster(fetcher):[];
    const newId='field-'+crypto.randomUUID();
    for (let attempt=0;attempt<3;attempt++) {
      if (!owner && guestHash!==current.invite_hash) return json({error:'邀請連結已撤銷'},401);
      let next;
      try { next=changeBoard(JSON.parse(current.payload),command,{roster,newId}); }
      catch (error) {return json({error:error.message},error instanceof BoardConflict?409:400);}
      const payload=JSON.stringify(next);
      if (new TextEncoder().encode(payload).length>850000) return json({error:'表格已達容量上限'},413);
      const updated=await db.prepare('UPDATE office_tracker SET version = version + 1, payload = ? WHERE id = 1 AND version = ? AND (? = 1 OR invite_hash = ?) RETURNING version').bind(payload,current.version,Number(owner),guestHash).first();
      if (updated) return json({board:next,version:updated.version});
      current=await getRow(db);
    }
    return json({error:'同時有其他更新，請稍後再試'},409);
  } catch { return json({error:'暫時無法同步庶務追蹤，請稍後再試'},503); }
}
