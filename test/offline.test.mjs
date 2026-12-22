import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

test('the installed service worker serves its cached scorecard shell offline', async()=>{
  const handlers=new Map(), cached=new Map();
  const origin='https://krikbuzz.test';
  const cache={
    async addAll(paths){for(const path of paths)cached.set(path,new Response(path));},
    async match(path){return cached.get(typeof path==='string'?path:new URL(path.url).pathname)?.clone();},
    async put(path,response){cached.set(path,response);},
  };
  vm.runInNewContext(await readFile(new URL('../frontend/service-worker.js',import.meta.url),'utf8'),{
    URL,Response,Request,
    caches:{open:async()=>cache},
    fetch:async()=>{throw new TypeError('offline');},
    self:{location:{origin},addEventListener:(name,callback)=>handlers.set(name,callback)},
  });
  let installed;
  handlers.get('install')({waitUntil:promise=>{installed=promise;}});
  await installed;
  for(const path of ['/','/app.js','/styles.css','/manifest.json']){
    let result;
    handlers.get('fetch')({request:new Request(origin+path),respondWith:promise=>{result=promise;}});
    const response=await result;
    assert.equal(await response.text(),path);
  }
  handlers.get('fetch')({request:new Request(origin+'/api/auth/me'),respondWith:()=>assert.fail('Private API must never use the offline cache')});
});

test('wicket notifications display and clicks stay on the match site', async()=>{
  const handlers=new Map(), shown=[], opened=[];
  const origin='https://krikbuzz.test';
  vm.runInNewContext(await readFile(new URL('../frontend/service-worker.js',import.meta.url),'utf8'),{
    URL,
    self:{location:{origin},addEventListener:(name,callback)=>handlers.set(name,callback),
      registration:{showNotification:async (...args)=>shown.push(args)},
      clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}},
  });
  let completed;
  const waitUntil=promise=>{completed=promise;};
  handlers.get('push')({waitUntil,data:{json:()=>({title:'Wicket',body:'IND 32/2',url:'https://outside.example/'})}});
  await completed;
  assert.equal(shown[0][0],'Wicket');
  assert.equal(shown[0][1].body,'IND 32/2');
  handlers.get('notificationclick')({waitUntil,notification:{close(){},data:shown[0][1].data}});
  await completed;
  assert.deepEqual(opened,[origin+'/#live']);
});
