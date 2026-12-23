import test from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {fileURLToPath} from 'node:url';

test('emoji chat survives authentication, moderation, storage and history',async t=>{
  const files=['worker.js','engine.js','auth.js','email.js','ai.js','commentary-bank.js','storage.js','history.js','push.js','demo-crowd.js'];
  const mf=new Miniflare(convertV4MiniflareOptions({workers:[{
    name:'emoji-chat-test',compatibilityDate:'2026-12-21',
    modulesRoot:fileURLToPath(new URL('../backend/',import.meta.url)),
    modules:files.map(file=>({type:'ESModule',path:fileURLToPath(new URL('../backend/'+file,import.meta.url))})),
    durableObjects:{MATCH:{className:'MatchRoom',useSQLite:true}}
  }]}));
  t.after(()=>mf.dispose());
  const post=async(path,body,token)=>{
    const headers={'Content-Type':'application/json'};
    if(token)headers.Authorization=`Bearer ${token}`;
    return mf.dispatchFetch('http://localhost'+path,{method:'POST',headers,body:JSON.stringify(body)});
  };
  const signup=await post('/api/auth/signup',{email:'emoji@example.test',name:'Meera Shah (Demo)',password:'local-test-password'});
  assert.equal(signup.status,201,await signup.clone().text());
  const {token}=await signup.json();
  const message='What a six! 🏏🔥👏';
  const sent=await post('/api/matches/demo/chat',{text:message},token);
  assert.equal(sent.status,201);
  const result=await sent.json();
  assert.equal(result.message.text,message);
  assert.equal(result.message.name,'Meera Shah (Demo)');
  const history=await mf.dispatchFetch('http://localhost/api/matches/demo/chat');
  assert.equal(history.status,200);
  const {messages}=await history.json();
  assert.ok(messages.some(item=>item.id===result.message.id&&item.text===message&&item.demo===false));
});
