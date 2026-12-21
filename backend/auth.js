const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
export const randomHex = size => hex(crypto.getRandomValues(new Uint8Array(size)));
export async function digest(text) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))));
}
export async function hashPassword(password, salt = randomHex(16)) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name:'PBKDF2', salt:encoder.encode(salt), iterations:100000, hash:'SHA-256'}, key, 256);
  return salt + ':' + hex(new Uint8Array(bits));
}
export async function verifyPassword(password, hash) {
  const [salt] = hash.split(':');
  const actual = await hashPassword(password, salt);
  if (actual.length !== hash.length) return false;
  let difference = 0;
  for (let i=0; i<hash.length; i++) difference |= hash.charCodeAt(i) ^ actual.charCodeAt(i);
  return difference === 0;
}
export const emailValid = email => typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export const passwordValid = password => typeof password === 'string' && password.length >= 8 && password.length <= 128;
export function publicUser({id,email,name,role,email_verified}) {
  return {id,email,name,role,emailVerified: Boolean(email_verified)};
}
