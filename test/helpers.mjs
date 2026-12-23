import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export const baseUrl = new URL(process.env.TEST_BASE_URL ?? 'http://127.0.0.1:8787');

export async function request(path, { method = 'GET', body, token, expected = 200 } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const raw = await response.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    assert.fail(`${method} ${path} returned a non-JSON response (HTTP ${response.status})`);
  }
  const statuses = Array.isArray(expected) ? expected : [expected];
  assert.ok(statuses.includes(response.status), `${method} ${path} returned HTTP ${response.status}; expected ${statuses.join(' or ')}`);
  return { status: response.status, data };
}

export function account() {
  const id = randomUUID();
  const names = ['Aarav Mehta', 'Meera Shah', 'Kabir Patel', 'Tara Nair', 'Ishaan Rao', 'Nisha Verma', 'Dev Malhotra', 'Riya Bose'];
  return { email: `integration-${id}@example.test`, name: `${names[Number.parseInt(id.slice(0, 2), 16) % names.length]} (Demo)`, password: `A1!${randomUUID()}` };
}

export async function poll(check, { timeout = 20000, interval = 250, message = 'Condition was not met' } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(interval);
  }
  assert.fail(message);
}

export function connectSocket(path) {
  const url = new URL(path, baseUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(url);
  const balls = [];
  const messages = [];
  let failure;
  const opened = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.close();
      reject(new Error('WebSocket did not open within 10 seconds'));
    }, 10000);
    socket.addEventListener('open', () => { clearTimeout(timeout); resolve(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('WebSocket connection failed')); }, { once: true });
    socket.addEventListener('close', () => { clearTimeout(timeout); reject(new Error('WebSocket closed before opening')); }, { once: true });
  });
  socket.addEventListener('message', (event) => {
    try {
      const message = JSON.parse(event.data);
      const received = { message, receivedAt: Date.now() };
      messages.push(received);
      if (message.type === 'ball') balls.push(received);
    } catch (error) {
      failure = error;
    }
  });
  async function waitForDelivery(source, predicate, timeout) {
    return poll(() => {
      if (failure) throw failure;
      const delivery = source.find(({ message }) => predicate(message));
      if (!delivery && socket.readyState === WebSocket.CLOSED) assert.fail('WebSocket closed unexpectedly');
      return delivery;
    }, { timeout, interval: 25, message: 'Expected event did not arrive through WebSocket' });
  }
  return {
    opened,
    balls,
    async close() {
      if (socket.readyState === WebSocket.CLOSED) return;
      socket.close(1000, 'Test complete');
      await poll(() => socket.readyState === WebSocket.CLOSED, { timeout: 5000, interval: 25, message: 'WebSocket close handshake did not finish' });
    },
    async waitFor(predicate, timeout = 15000) {
      return waitForDelivery(balls, predicate, timeout);
    },
    async waitForMessage(predicate, timeout = 15000) {
      return waitForDelivery(messages, predicate, timeout);
    },
  };
}
