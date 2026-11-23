import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { openDatabase } from '../src/server/db/connection';
import { enqueue } from '../src/server/jobs/queue';
async function main(){
 const db=openDatabase();
 try {const id=enqueue(db,randomUUID());
  for(let i=0;i<20;i++){const row=db.prepare('SELECT status FROM jobs WHERE id=?').get(id) as {status:string};
   if(row.status==='succeeded'){console.log('Queue probe succeeded');return;}await setTimeout(500);}
  throw new Error('WORKER_PROBE_TIMEOUT');
 }finally{db.close();}
}
main().catch(()=>{console.error('Queue probe failed');process.exitCode=1;});
