import {NextRequest,NextResponse} from 'next/server';
import {z} from 'zod';
import {openDatabase} from '../../../../server/db/connection';
import * as auth from '../../../../server/business/auth';
import * as store from '../../../../server/business/store';
import {listCalls} from '../../../../server/business/audit';
import {editMessage,deleteMessage,messagePatch} from '../../../../server/business/messages';
export const runtime='nodejs';export const dynamic='force-dynamic';
function cookies(response:NextResponse,tokens:{access:string;refresh:string}){
 const secure=process.env.NODE_ENV==='production';
 response.cookies.set('access',tokens.access,{httpOnly:true,secure,sameSite:'strict',path:'/',maxAge:600});
 response.cookies.set('refresh',tokens.refresh,{httpOnly:true,secure,sameSite:'strict',path:'/api/v1/auth',maxAge:30*86400});
 return response;
}
async function handle(req:NextRequest){
 const path=req.nextUrl.pathname.replace('/api/v1/','').split('/');const method=req.method;
 if(method!=='GET' && (req.headers.get('origin')!==(process.env.PUBLIC_ORIGIN||req.nextUrl.origin)||req.headers.get('x-chatreply')!=='1'))return NextResponse.json({error:'ORIGIN_REJECTED'},{status:403});
 if(Number(req.headers.get('content-length')||0)>65536)return NextResponse.json({error:'INPUT_TOO_LARGE'},{status:413});
 const db=openDatabase();
 const ok=(data:unknown,status=200)=>NextResponse.json({data},{status,headers:{'Cache-Control':'no-store'}});
 try{
 const raw=method==='GET'?{}:await req.text();if(typeof raw==='string'&&raw.length>65536)throw new Error('VALIDATION_ERROR');
 const body=typeof raw==='string'&&raw?JSON.parse(raw):{};
 if(path[0]==='auth'){
  if(method==='POST'&&['register','login'].includes(path[1])){
   const input=auth.credentials.parse(body);auth.throttle(db,'login:'+input.email);auth.throttle(db,'auth-global',200);
   if(path[1]==='register')await auth.register(db,input.email,input.password);
   const session=await auth.login(db,input.email,input.password);return cookies(ok(session.user),session);
  }
  if(method==='POST'&&path[1]==='refresh')return cookies(ok({refreshed:true}),auth.rotate(db,req.cookies.get('refresh')?.value||''));
 }
 const identity=auth.authenticate(db,req.cookies.get('access')?.value||'');if(!identity)throw new Error('AUTH_REQUIRED');const user=identity.user.id;
 if(path.join('/')==='auth/me'&&method==='GET')return ok(identity.user);
 if(path.join('/')==='ai-calls'&&method==='GET')return ok(listCalls(db,user));
 if(path[0]==='messages'&&path.length===2){if(method==='PATCH')return ok(editMessage(db,user,path[1],messagePatch.parse(body)));if(method==='DELETE'){deleteMessage(db,user,path[1],z.object({revision:z.number().int().positive()}).parse(body).revision);return ok({deleted:true});}}
 if(path.join('/')==='auth/logout'&&method==='POST'){auth.revoke(db,identity.sessionId);const response=ok({loggedOut:true});response.cookies.set('access','',{path:'/',maxAge:0});response.cookies.set('refresh','',{path:'/api/v1/auth',maxAge:0});return response;}
 if(path[0]==='conversations'){
  if(path.length===1&&method==='GET')return ok(store.listConversations(db,user,z.enum(['active','archived','trashed']).parse(req.nextUrl.searchParams.get('status')||'active')));
  if(path.length===1&&method==='POST')return ok(store.createConversation(db,user,z.object({name:z.string()}).strict().parse(body).name),201);
  const id=path[1];
  if(path.length===2&&method==='GET')return ok({conversation:store.conversation(db,user,id),messages:store.history(db,user,id),generations:store.generations(db,user,id).map(dto)});
  if(path.length===2&&method==='PATCH'){const value=z.object({action:z.enum(['rename','archive','trash','restore']),name:z.string().optional()}).strict().parse(body);return ok(store.changeConversation(db,user,id,value.action,value.name));}
  if(path[2]==='generations'&&method==='POST'){
   if(!process.env.OPENAI_API_KEY)throw new Error('MODEL_NOT_CONFIGURED');
   const key=z.string().min(1).max(100).parse(req.headers.get('idempotency-key'));return ok(dto(store.submitGeneration(db,user,id,body,key)),202);
  }
 }
 if(path[0]==='generations'){
  const g=store.generation(db,user,path[1]);if(method==='GET')return ok(dto(g));
  if(method==='POST'&&path[2]==='actions'){
   const value=z.object({action:z.enum(['cancel','select','sent']),index:z.number().int().min(0).max(2).optional()}).strict().parse(body);
   if(value.action==='cancel'){db.prepare("UPDATE generations SET status='cancelled' WHERE id=? AND status IN ('queued','running')").run(g.id);return ok({cancelled:true});}
   if(g.status!=='succeeded'||value.index===undefined)throw new Error('VALIDATION_ERROR');
   const result=store.replySchema.parse(JSON.parse(g.result_json!));
   if(value.action==='select')db.prepare('UPDATE generations SET selected=? WHERE id=?').run(value.index,g.id);
   else db.transaction(()=>{const change=db.prepare('UPDATE generations SET sent=1,selected=? WHERE id=? AND sent=0').run(value.index!,g.id);if(change.changes)db.prepare('INSERT INTO messages(id,user_id,conversation_id,generation_id,role,content,created_at) VALUES (?,?,?,?,?,?,?)').run(crypto.randomUUID(),user,g.conversation_id,g.id,'sent',result.candidates[value.index!].text,Date.now());}).immediate();
   return ok(dto(store.generation(db,user,g.id)));
  }
 }
 throw new Error('NOT_FOUND');
 }catch(error){const code=error instanceof z.ZodError||error instanceof SyntaxError?'VALIDATION_ERROR':error instanceof Error?error.message:'INTERNAL_ERROR';
 const statuses:Record<string,number>={VALIDATION_ERROR:400,AUTH_REQUIRED:401,INVALID_CREDENTIALS:401,NOT_FOUND:404,NAME_CONFLICT:409,EMAIL_EXISTS:409,IDEMPOTENCY_CONFLICT:409,REVISION_CONFLICT:409,CONVERSATION_INACTIVE:409,RATE_LIMITED:429,MODEL_NOT_CONFIGURED:503};
 return NextResponse.json({error:statuses[code]?code:'INTERNAL_ERROR'},{status:statuses[code]||500,headers:{'Cache-Control':'no-store'}});
 }finally{db.close();}
}
function dto(g:store.Generation){return {id:g.id,status:g.status,input:JSON.parse(g.input_json),result:g.result_json?JSON.parse(g.result_json):null,error:g.error_code,model:g.model,usage:g.usage_json?JSON.parse(g.usage_json):null,selected:g.selected,sent:!!g.sent,createdAt:g.created_at};}
export const GET=handle;export const POST=handle;export const PATCH=handle;export const DELETE=handle;
