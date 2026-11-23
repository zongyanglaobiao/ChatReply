import { openDatabase } from '../../../../server/db/connection';
import { readiness } from '../../../../server/health';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export function GET(){
 let ready=false;
 try {const db=openDatabase();try {ready=readiness(db);}finally{db.close();}}catch{ready=false;}
 return Response.json({status:ready?'ready':'unavailable'},{status:ready?200:503,headers:{'Cache-Control':'no-store'}});
}
