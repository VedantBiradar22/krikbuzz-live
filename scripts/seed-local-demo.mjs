// Optional local walkthrough data. The URL is fixed so this cannot seed a public deployment.
import {randomUUID} from 'node:crypto';

const origin='http://127.0.0.1:8787';
const fans=[
  ['Meera Shah (Demo)','0-5'],
  ['Aarav Mehta (Demo)','6-10'],
  ['Kabir Patel (Demo)','11+']
];

async function json(path,options={}) {
  const response=await fetch(origin+path,{...options,headers:{'Content-Type':'application/json',...options.headers}});
  const data=await response.json();
  return {status:response.status,data};
}

for(const [name,bucket] of fans){
  const id=randomUUID();
  const signed=await json('/api/auth/signup',{method:'POST',body:JSON.stringify({
    email:`demo-${id}@example.test`,password:`Local-${id}`,name
  })});
  if(signed.status!==201)throw new Error(`Could not create ${name}: ${signed.data.error||signed.status}`);
  let placed=false;
  for(let attempt=0;attempt<8&&!placed;attempt++){
    const matches=await json('/api/matches');
    const target=matches.data.matches?.find(match=>match.id==='demo')?.predictionTarget;
    if(!target)throw new Error('Demo prediction window unavailable');
    const result=await json('/api/matches/demo/predictions',{method:'POST',headers:{Authorization:`Bearer ${signed.data.token}`},body:JSON.stringify({...target,bucket})});
    if(result.status===201)placed=true;
    else if(result.status!==409)throw new Error(`Could not place a pick for ${name}: ${result.data.error||result.status}`);
  }
  if(!placed)throw new Error(`Prediction window changed repeatedly for ${name}`);
  process.stdout.write(`${name}: ${bucket} runs\n`);
}
process.stdout.write('Demo picks are in. They will score when their predicted over ends.\n');
