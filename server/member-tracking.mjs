import { hasSession } from "./toolbox-auth.mjs";
import { normalizeRecords } from "../apps/member-tracking/model.mjs";

const limit = 900000;
const headers = {"Cache-Control":"private, no-store","CDN-Cache-Control":"no-store","X-Content-Type-Options":"nosniff",Vary:"Cookie"};
const reply = (body,status=200,extra={}) => Response.json(body,{status,headers:{...headers,...extra}});
class RequestError extends Error { constructor(status){ super(); this.status=status; } }
async function readBody(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type")||"")) throw new RequestError(415);
  if (Number(request.headers.get("Content-Length"))>limit) throw new RequestError(413);
  const reader=request.body?.getReader();
  if (!reader) throw new RequestError(400);
  const decoder=new TextDecoder("utf-8",{fatal:true});
  let bytes=0, text="";
  try {
    while (true) {
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.length;
      if(bytes>limit){await reader.cancel();throw new RequestError(413);}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  } catch(error) { throw error instanceof RequestError ? error : new RequestError(400); }
  finally {reader.releaseLock();}
}
export async function handleMemberTracking(request,env) {
  if(!await hasSession(request,env))return reply({error:"auth"},401);
  if(!["GET","PUT"].includes(request.method))return reply({error:"method"},405,{Allow:"GET, PUT"});
  if(request.method==="PUT"&&request.headers.get("Origin")!==new URL(request.url).origin)return reply({error:"origin"},403);
  const db=env.MEMBER_TRACKING_DB;
  if(!db)return reply({error:"unavailable"},503);
  try {
    if(request.method==="GET"){
      const row=await db.prepare("SELECT revision, payload FROM member_tracking WHERE id = 1").first();
      return reply(row?{revision:row.revision,records:normalizeRecords(JSON.parse(row.payload))}:{revision:0,records:[]});
    }
    const body=await readBody(request);
    if(!body||!Number.isSafeInteger(body.revision)||body.revision<0)return reply({error:"invalid"},400);
    let records;
    try{records=normalizeRecords(body.records);}catch{return reply({error:"invalid"},400);}
    const payload=JSON.stringify(records);
    const written=body.revision===0
      ?await db.prepare("INSERT INTO member_tracking (id, revision, payload) VALUES (1, 1, ?) ON CONFLICT(id) DO NOTHING RETURNING revision").bind(payload).first()
      :await db.prepare("UPDATE member_tracking SET revision = revision + 1, payload = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1 AND revision = ? RETURNING revision").bind(payload,body.revision).first();
    return written?reply({revision:written.revision}):reply({error:"conflict"},409);
  }catch(error){return error instanceof RequestError?reply({error:"request"},error.status):reply({error:"unavailable"},503);}
}
