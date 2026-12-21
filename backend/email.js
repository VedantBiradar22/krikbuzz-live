const encoder = new TextEncoder();

export function emailConfigured(env) {
  return Boolean(env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL);
}

export function generateCode() {
  const value = new Uint32Array(1);
  // Reject the incomplete range to keep all six-digit codes equally likely.
  do { crypto.getRandomValues(value); } while (value[0] >= 4294000000);
  return String(value[0] % 1000000).padStart(6, '0');
}

export async function codeDigest(secret, email, purpose, code) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
    {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(JSON.stringify([email,purpose,code])));
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2,'0')).join('');
}

export async function sendCode(env, email, purpose, code) {
  const action = purpose === 'signup' ? 'verify your email address' : 'reset your password';
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method:'POST',
    headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json','Accept':'application/json'},
    body:JSON.stringify({
      sender:{name:'Krikbuzz Live',email:env.BREVO_SENDER_EMAIL},
      to:[{email}],
      subject:purpose === 'signup' ? 'Your Krikbuzz signup code' : 'Your Krikbuzz password reset code',
      textContent:`Use ${code} to ${action} on Krikbuzz Live. It expires in 10 minutes. If you did not request this code, ignore this email.`,
    }),
    signal:AbortSignal.timeout(8000),
  });
  return response.ok;
}
