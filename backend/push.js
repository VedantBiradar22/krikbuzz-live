const encoder = new TextEncoder();
const text = value => encoder.encode(value);
const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function decode(value,size){
  if(typeof value!=='string'||value.length!==Math.ceil(size*4/3)||!/^[A-Za-z0-9_-]+$/.test(value))return null;
  const bytes=Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),character=>character.charCodeAt(0));
  return bytes.length===size&&encode(bytes)===value?bytes:null;
}
function concat(...arrays){
  const result=new Uint8Array(arrays.reduce((sum,array)=>sum+array.length,0));
  let offset=0;
  for(const array of arrays){result.set(array,offset);offset+=array.length;}
  return result;
}

export function pushEndpoint(value){
  if(typeof value!=='string'||value.length>2048)return null;
  let url;
  try{url=new URL(value);}catch{return null;}
  if(url.href!==value||url.protocol!=='https:'||url.username||url.password||url.port||url.search||url.hash)return null;
  const path=url.pathname;
  if(!/^\/[A-Za-z0-9_./:=-]+$/.test(path))return null;
  const host=url.hostname;
  if(host==='fcm.googleapis.com'&&/^\/(?:fcm\/send|wp)\/[^/]+$/.test(path))return url;
  if(host==='updates.push.services.mozilla.com'&&/^\/wpush\/v2\/[^/]+$/.test(path))return url;
  if((host==='web.push.apple.com'||/^[a-z0-9-]+\.web\.push\.apple\.com$/.test(host))&&/^\/[^/]+$/.test(path))return url;
  if(/^[a-z0-9-]+\.notify\.windows\.com$/.test(host)&&path.startsWith('/'))return url;
  return null;
}

export async function validSubscription({endpoint,keys}){
  const url=pushEndpoint(endpoint);
  const publicKey=decode(keys?.p256dh,65);
  if(!url||!publicKey||publicKey[0]!==4||!decode(keys?.auth,16))return false;
  try{await crypto.subtle.importKey('raw',publicKey,{name:'ECDH',namedCurve:'P-256'},false,[]);return true;}
  catch{return false;}
}

export function vapidConfig(env){
  const raw=decode(env.VAPID_PUBLIC_KEY,65),privateKey=decode(env.VAPID_PRIVATE_KEY,32),subject=env.VAPID_SUBJECT;
  if(raw?.[0]!==4||!privateKey||typeof subject!=='string'||!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject))return null;
  return {
    publicKey:env.VAPID_PUBLIC_KEY,
    subject,
    jwk:{kty:'EC',crv:'P-256',x:encode(raw.slice(1,33)),y:encode(raw.slice(33)),d:env.VAPID_PRIVATE_KEY,ext:false},
  };
}

async function hkdf(input,salt,info,size){
  const key=await crypto.subtle.importKey('raw',input,'HKDF',false,['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,size*8));
}

// RFC 8291 uses one aes128gcm record with the sender ECDH public key in its header.
export async function encryptPush(subscription,payload){
  const receiver=decode(subscription.p256dh,65),auth=decode(subscription.auth,16);
  const recipientKey=await crypto.subtle.importKey('raw',receiver,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const ephemeral=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const sender=new Uint8Array(await crypto.subtle.exportKey('raw',ephemeral.publicKey));
  const shared=await crypto.subtle.deriveBits({name:'ECDH',public:recipientKey},ephemeral.privateKey,256);
  const ikm=await hkdf(shared,auth,concat(text('WebPush: info\0'),receiver,sender),32);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const [cek,nonce]=await Promise.all([
    hkdf(ikm,salt,text('Content-Encoding: aes128gcm\0'),16),
    hkdf(ikm,salt,text('Content-Encoding: nonce\0'),12),
  ]);
  const key=await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']);
  const bytes=text(JSON.stringify(payload));
  if(bytes.length>3993)throw new Error('Push notification is too large');
  const sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},key,concat(bytes,Uint8Array.of(2))));
  return concat(salt,Uint8Array.of(0,0,16,0,sender.length),sender,sealed);
}

export async function sendPush(subscription,payload,config,transport=fetch){
  const endpoint=pushEndpoint(subscription.endpoint);
  if(!endpoint)throw new Error('Unrecognized push endpoint');
  const claims={aud:endpoint.origin,exp:Math.floor(Date.now()/1000)+3600,sub:config.subject};
  const token=encode(text(JSON.stringify({typ:'JWT',alg:'ES256'})))+'.'+encode(text(JSON.stringify(claims)));
  const key=await crypto.subtle.importKey('jwk',config.jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const signature=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,text(token)));
  const response=await transport(endpoint.href,{
    method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),
    headers:{Authorization:`vapid t=${token}.${encode(signature)}, k=${config.publicKey}`,
      'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'90',Urgency:'normal'},
    body:await encryptPush(subscription,payload),
  });
  const status=response.status;
  await response.body?.cancel();
  return status;
}
