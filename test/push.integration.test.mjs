import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { createECDH } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

test('Worker sends wicket push to an opted-in fan and prunes a gone subscription',async t=>{
  const admin={email:'admin@example.test',password:'disposable-test-password'};
  const signer=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const publicKey=Buffer.from(await crypto.subtle.exportKey('raw',signer.publicKey)).toString('base64url');
  const privateKey=(await crypto.subtle.exportKey('jwk',signer.privateKey)).d;
  const deliveries=[];
  const mf=new Miniflare(convertV4MiniflareOptions({workers:[{
    name:'wicket-push-test',compatibilityDate:'2026-12-21',
    modulesRoot:fileURLToPath(new URL('../backend/',import.meta.url)),
    modules:['worker.js','engine.js','auth.js','email.js','ai.js','commentary-bank.js','storage.js','history.js','push.js','demo-crowd.js'].map(file=>({
      type:'ESModule',path:fileURLToPath(new URL('../backend/'+file,import.meta.url)),
    })),
    durableObjects:{MATCH:{className:'MatchRoom',useSQLite:true}},
    bindings:{ADMIN_EMAIL:admin.email,ADMIN_PASSWORD:admin.password,VAPID_PUBLIC_KEY:publicKey,VAPID_PRIVATE_KEY:privateKey,VAPID_SUBJECT:'mailto:test@example.test'},
    outboundService:async request=>{
      deliveries.push({url:request.url,encoding:request.headers.get('Content-Encoding'),body:await request.arrayBuffer()});
      return new Response(null,{status:410});
    },
  }]}));
  t.after(()=>mf.dispose());
  async function api(path, body, expected, token){
    const headers={'Content-Type':'application/json'};
    if(token)headers.Authorization=`Bearer ${token}`;
    const res=await mf.dispatchFetch('http://localhost'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});
    const raw=await res.text();
    assert.match(res.headers.get('Content-Type')||'',/application\/json/,`${path}: ${raw}`);
    const data=JSON.parse(raw);
    assert.equal(res.status,expected,`${path}: ${data.error||''}`);
    return data;
  }
  const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/workers-test',keys:{
    p256dh:createECDH('prime256v1').generateKeys().toString('base64url'),auth:Buffer.alloc(16,8).toString('base64url'),
  }};
  const fan=(await api('/api/auth/signup',{email:'fan@example.test',name:'Fan',password:'test-fan-password'},201)).token;
  const other=(await api('/api/auth/signup',{email:'other@example.test',name:'Other',password:'test-other-password'},201)).token;
  const administrator=(await api('/api/auth/login',admin,200)).token;
  assert.equal((await api('/api/push/key',undefined,200)).publicKey,publicKey);
  await api('/api/push/subscribe',subscription,401);
  await api('/api/push/subscribe',subscription,200,fan);
  await api('/api/push/subscribe',subscription,409,other);
  await api('/api/push/unsubscribe',{endpoint:subscription.endpoint},200,other);
  const path='/api/matches/demo/simulate';
  const first=await api(path,{outcome:'wicket'},200,administrator);
  if(!first.ball.wicket)throw new Error('First scripted manual delivery must be a wicket');
  for(let i=0;i<20&&!deliveries.length;i++)await delay(25);
  assert.equal(deliveries.length,1);
  assert.equal(deliveries[0].url,subscription.endpoint);
  assert.equal(deliveries[0].encoding,'aes128gcm');
  assert.ok(deliveries[0].body.byteLength>100);
  // The former owner conflict disappears only after the 410 cleanup runs.
  await delay(100);
  await api('/api/push/subscribe',subscription,200,other);
  await api('/api/push/unsubscribe',{endpoint:subscription.endpoint},200,other);
});
