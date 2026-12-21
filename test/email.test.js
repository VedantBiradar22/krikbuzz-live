import test from 'node:test';
import assert from 'node:assert/strict';
import { codeDigest, emailConfigured, generateCode, sendCode } from '../backend/email.js';

test('OTP generation produces six digits and hashes bind email, purpose and secret', async () => {
  for(let i=0;i<50;i++) assert.match(generateCode(),/^\d{6}$/);
  const hash=await codeDigest('test-key','fan@example.com','signup','123456');
  assert.equal(hash.length,64);
  assert.equal(await codeDigest('test-key','fan@example.com','signup','123456'),hash);
  assert.notEqual(await codeDigest('test-key','fan@example.com','reset','123456'),hash);
  assert.notEqual(await codeDigest('test-key','other@example.com','signup','123456'),hash);
  assert.notEqual(await codeDigest('test-key','fan@example.com','signup','654321'),hash);
  assert.notEqual(await codeDigest('other-key','fan@example.com','signup','123456'),hash);
});

test('Brevo uses the configured sender, recipient and purpose without leaking credentials in the email', async t => {
  const env={BREVO_API_KEY:'test-secret',BREVO_SENDER_EMAIL:'sender@example.com'};
  assert.equal(emailConfigured(env),true);
  assert.equal(emailConfigured({}),false);
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'https://api.brevo.com/v3/smtp/email');
    assert.equal(options.headers['api-key'],'test-secret');
    const content=JSON.parse(options.body);
    assert.equal(content.sender.email,'sender@example.com');
    assert.deepEqual(content.to,[{email:'fan@example.com'}]);
    assert.match(content.textContent,/123456.*reset your password.*10 minutes/);
    assert.doesNotMatch(options.body,/test-secret/);
    return new Response(null,{status:201});
  });
  assert.equal(await sendCode(env,'fan@example.com','reset','123456'),true);
});
