import { chat } from '../src/server/ai/chat';
async function main(){
 if(process.env.ALLOW_PAID_PROBE!=='1')throw new Error('PAID_PROBE_DISABLED');
 const apiKey=process.env.OPENAI_API_KEY,model=process.env.OPENAI_MODEL;
 if(!apiKey||!model)throw new Error('MODEL_CONFIGURATION_REQUIRED');
 const result=await chat({apiKey,model,baseURL:process.env.OPENAI_BASE_URL||'https://api.openai.com/v1'},'Reply with exactly OK.');
 console.log(JSON.stringify({success:result.text.trim()==='OK',usage:result.usage}));
 if(result.text.trim()!=='OK')process.exitCode=1;
}
main().catch((error:Error)=>{console.error(error.message);process.exitCode=1;});
