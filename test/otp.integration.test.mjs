import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { fileURLToPath } from 'node:url';

test('signup OTP and password recovery work in an isolated SQLite Durable Object', async t => {
  const messages=[];
  let releaseRace, emailStarted;
  const delayedEmail=new Promise(resolve=>{releaseRace=resolve;});
  const emailInProgress=new Promise(resolve=>{emailStarted=resolve;});
  const mf=new Miniflare(convertV4MiniflareOptions({workers:[{
    name:'otp-test',
    modulesRoot:fileURLToPath(new URL('../backend/',import.meta.url)),
    modules:['worker.js','engine.js','auth.js','email.js','ai.js','commentary-bank.js','storage.js','history.js','push.js','demo-crowd.js'].map(file=>({
      type:'ESModule',path:fileURLToPath(new URL('../backend/'+file,import.meta.url)),
    })),
    compatibilityDate:'2026-12-21',
    durableObjects:{MATCH:{className:'MatchRoom',useSQLite:true}},
    bindings:{BREVO_API_KEY:'test-secret',BREVO_SENDER_EMAIL:'sender@example.test'},
    outboundService:async request=>{
      assert.equal(request.url,'https://api.brevo.com/v3/smtp/email');
      assert.equal(request.headers.get('api-key'),'test-secret');
      const message=await request.json();
      messages.push(message);
      if(message.to[0].email==='race@example.test'){
        emailStarted();
        await delayedEmail;
      }
      return Response.json({messageId:'mocked'}, {status:201});
    },
  }]}));
  t.after(()=>mf.dispose());
  async function api(path,body,expected,token){
    const headers={'Content-Type':'application/json'};
    if(token)headers.Authorization=`Bearer ${token}`;
    const result=await mf.dispatchFetch('http://localhost'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});
    const data=await result.json();
    assert.equal(result.status,expected,`${path}: ${data.error||''}`);
    return data;
  }
  const email='fan@example.test',name='OTP fan',password='old-password-123',newPassword='new-password-456';
  await api('/api/auth/otp/request',{email,purpose:'signup'},200);
  assert.equal(messages.length,1);
  const signupCode=messages.at(-1).textContent.match(/\b\d{6}\b/)[0];
  const invalidCode=signupCode==='000000'?'111111':'000000';
  await api('/api/auth/signup',{email,name,password,code:invalidCode},400);
  const registered=await api('/api/auth/signup',{email,name,password,code:signupCode},201);
  assert.equal(registered.user.emailVerified,true);
  await api('/api/auth/signup',{email,name,password,code:signupCode},409);

  await api('/api/auth/otp/request',{email,purpose:'reset'},200);
  const resetCode=messages.at(-1).textContent.match(/\b\d{6}\b/)[0];
  await api('/api/auth/reset',{email,password:newPassword,code:resetCode},200);
  await api('/api/auth/me',undefined,401,registered.token);
  await api('/api/auth/reset',{email,password,code:resetCode},400);
  await api('/api/auth/login',{email,password},401);
  const loggedIn=await api('/api/auth/login',{email,password:newPassword},200);
  assert.equal(loggedIn.user.emailVerified,true);

  await api('/api/auth/otp/request',{email:'missing@example.test',purpose:'reset'},200);
  assert.equal(messages.length,2);
  const direct=await api('/api/auth/signup',{email:'contract@example.test',name,password},201);
  assert.equal(direct.user.emailVerified,false);

  const lockedEmail='locked@example.test';
  await api('/api/auth/otp/request',{email:lockedEmail,purpose:'signup'},200);
  const lockedCode=messages.at(-1).textContent.match(/\b\d{6}\b/)[0];
  const wrong=lockedCode==='000000'?'111111':'000000';
  for(let i=0;i<5;i++)await api('/api/auth/signup',{email:lockedEmail,name,password,code:wrong},400);
  await api('/api/auth/signup',{email:lockedEmail,name,password,code:lockedCode},400);

  const raceEmail='race@example.test';
  const firstSend=api('/api/auth/otp/request',{email:raceEmail,purpose:'signup'},200);
  await emailInProgress;
  try{
    await api('/api/auth/otp/request',{email:raceEmail,purpose:'signup'},429);
  }finally{releaseRace();}
  await firstSend;
  const raceCode=messages.at(-1).textContent.match(/\b\d{6}\b/)[0];
  await api('/api/auth/signup',{email:raceEmail,name,password,code:raceCode},201);
});
