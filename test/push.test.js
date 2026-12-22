import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, createDecipheriv, createECDH } from 'node:crypto';
import { pushEndpoint, sendPush, validSubscription, vapidConfig } from '../backend/push.js';

test('Web Push accepts supported HTTPS endpoints and blocks redirects or look-alikes',()=>{
  for(const valid of ['https://fcm.googleapis.com/fcm/send/abc:123','https://updates.push.services.mozilla.com/wpush/v2/abc','https://web.push.apple.com/abc'])assert.ok(pushEndpoint(valid));
  for(const invalid of ['http://fcm.googleapis.com/fcm/send/abc','https://fcm.googleapis.com.evil.test/fcm/send/abc',
    'https://fcm.googleapis.com@evil.test/fcm/send/abc','https://fcm.googleapis.com:444/fcm/send/abc',
    'https://fcm.googleapis.com/fcm/send/a?redirect=b','https://fcm.googleapis.com/fcm/send/%2F','https://127.0.0.1/push'])assert.equal(pushEndpoint(invalid),null);
});

test('wicket payload decrypts with subscriber credentials and VAPID verifies',async()=>{
  const browser=createECDH('prime256v1'), signer=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const receiver=browser.generateKeys(),auth=Buffer.alloc(16,5);
  const vapid=vapidConfig({VAPID_PUBLIC_KEY:Buffer.from(await crypto.subtle.exportKey('raw',signer.publicKey)).toString('base64url'),
    VAPID_PRIVATE_KEY:(await crypto.subtle.exportKey('jwk',signer.privateKey)).d,VAPID_SUBJECT:'mailto:test@example.test'});
  const endpoint='https://fcm.googleapis.com/fcm/send/integration';
  const subscription={endpoint,p256dh:receiver.toString('base64url'),auth:auth.toString('base64url')};
  assert.equal(await validSubscription({endpoint,keys:subscription}),true);
  assert.equal(await validSubscription({endpoint,keys:{...subscription,p256dh:Buffer.alloc(65).toString('base64url')}}),false);
  const payload={title:'Wicket: Test batter',body:'IND 10/1',url:'/#live',tag:'wicket-7'};
  const hmac=(salt,data)=>createHmac('sha256',salt).update(data).digest();
  const status=await sendPush(subscription,payload,vapid,async(url,options)=>{
    assert.equal(url,endpoint);
    assert.equal(options.redirect,'manual');
    assert.equal(options.headers['Content-Encoding'],'aes128gcm');
    const [,first,second,signature,advertised]=/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(options.headers.Authorization);
    assert.equal(advertised,vapid.publicKey);
    const claims=JSON.parse(Buffer.from(second,'base64url'));
    assert.equal(claims.aud,new URL(endpoint).origin);
    assert.equal(claims.sub,vapid.subject);
    assert.ok(claims.exp>Math.floor(Date.now()/1000));
    assert.equal(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},signer.publicKey,Buffer.from(signature,'base64url'),Buffer.from(`${first}.${second}`)),true);
    const record=Buffer.from(options.body);
    assert.equal(record.readUInt32BE(16),4096);
    assert.equal(record[20],65);
    const salt=record.subarray(0,16),sender=record.subarray(21,86);
    const info=Buffer.concat([Buffer.from('WebPush: info\0'),receiver,sender,Buffer.of(1)]);
    const ikm=hmac(hmac(auth,browser.computeSecret(sender)),info);
    const prk=hmac(salt,ikm);
    const cek=hmac(prk,Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0,16);
    const nonce=hmac(prk,Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0,12);
    const decipher=createDecipheriv('aes-128-gcm',cek,nonce);
    decipher.setAuthTag(record.subarray(-16));
    const clear=Buffer.concat([decipher.update(record.subarray(86,-16)),decipher.final()]);
    assert.equal(clear.at(-1),2);
    assert.deepEqual(JSON.parse(clear.subarray(0,-1)),payload);
    return new Response(null,{status:201});
  });
  assert.equal(status,201);
});
