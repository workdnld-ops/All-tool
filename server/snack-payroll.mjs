import { hasSession } from './toolbox-auth.mjs';
import { normalizePayroll } from '../apps/snack-ledger/model.mjs';

const limit = 4096;
const headers = {'Cache-Control':'private, no-store','CDN-Cache-Control':'no-store','X-Content-Type-Options':'nosniff',Vary:'Cookie'};
const reply = (body,status=200) => Response.json(body,{status,headers});
const schema = `CREATE TABLE IF NOT EXISTS snack_payroll (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL,
  account TEXT NOT NULL,
  holder TEXT NOT NULL
)`;

async function readInput(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||'')) return null;
  const reader=request.body?.getReader();
  if (!reader || Number(request.headers.get('Content-Length'))>limit) return null;
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0,text='';
  try {
    while (true) {
      const {done,value}=await reader.read();
      if (done) break;
      size+=value.length;
      if (size>limit) { await reader.cancel(); return null; }
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  } catch { return null; }
  finally { reader.releaseLock(); }
}

export async function handleSnackPayroll(request,env) {
  if (!await hasSession(request,env)) return reply({error:'auth'},401);
  if (!['GET','PUT'].includes(request.method)) return reply({error:'method'},405);
  if (request.method==='PUT' && request.headers.get('Origin')!==new URL(request.url).origin) return reply({error:'origin'},403);
  const db=env.MEMBER_TRACKING_DB;
  if (!db) return reply({error:'unavailable'},503);
  try {
    if (request.method==='GET') {
      const exists=await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'snack_payroll'").first();
      const row=exists ? await db.prepare('SELECT revision, account, holder FROM snack_payroll WHERE id = 1').first() : null;
      return reply(row?{revision:row.revision,payroll:normalizePayroll(row)}:{revision:0,payroll:null});
    }
    const body=await readInput(request), payroll=normalizePayroll(body?.payroll), revision=body?.revision;
    if (!payroll || !Number.isSafeInteger(revision) || revision<0) return reply({error:'invalid'},400);
    // Initialize the independent table on its first write, without changing the existing member table.
    if (revision===0) await db.prepare(schema).run();
    const row=revision===0
      ? await db.prepare('INSERT INTO snack_payroll (id, revision, account, holder) VALUES (1, 1, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING revision').bind(payroll.account,payroll.holder).first()
      : await db.prepare('UPDATE snack_payroll SET revision = revision + 1, account = ?, holder = ? WHERE id = 1 AND revision = ? RETURNING revision').bind(payroll.account,payroll.holder,revision).first();
    return row?reply({revision:row.revision,payroll}):reply({error:'conflict'},409);
  } catch { return reply({error:'unavailable'},503); }
}
