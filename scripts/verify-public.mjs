import assert from 'node:assert/strict';

const target = new URL(process.argv[2] || '');
assert.equal(target.protocol, 'https:', 'Use an HTTPS live Worker URL');
assert.match(target.hostname, /^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/, 'Use a workers.dev host');
process.env.TEST_BASE_URL = target.origin;

const { request, connectSocket } = await import('../test/helpers.mjs');
const { data: health } = await request('/api/health');
assert.equal(health.status, 'ok');
const { data } = await request('/api/matches');
const initial = data.matches.find(match => match.id === 'demo');
assert.ok(initial && Number.isInteger(initial.lastSeq));

const sockets = Array.from({ length: 50 }, () =>
  connectSocket(`/ws?matchId=demo&since=${initial.lastSeq}`));
let reconnect;
try {
  await Promise.all(sockets.map(socket => socket.opened));
  const { data: current } = await request('/api/matches');
  const baseline = current.matches.find(match => match.id === 'demo').lastSeq;
  const first = await sockets[0].waitFor(ball => ball.seq > baseline, 20000);
  const samples = await Promise.all(sockets.map(socket => socket.waitFor(ball => ball.seq === first.message.seq)));
  // The server and test machine have separate clocks; a small negative delta is clock skew.
  const timestampDelta = Math.max(...samples.map(sample => sample.receivedAt)) - first.message.timestamp;
  const spread = Math.max(...samples.map(sample => sample.receivedAt)) -
    Math.min(...samples.map(sample => sample.receivedAt));
  assert.ok(timestampDelta >= -250 && timestampDelta <= 1000,
    `Server timestamp to last receipt delta ${timestampDelta}ms exceeded tolerance`);
  assert.ok(spread <= 1000, `Receipt spread ${spread}ms exceeded 1 second`);
  for (const sample of samples) assert.deepEqual(sample.message, first.message);

  const second = await sockets[0].waitFor(ball => ball.seq === first.message.seq + 1, 20000);
  await sockets[0].close();
  reconnect = connectSocket(`/ws?matchId=demo&since=${first.message.seq}`);
  await reconnect.opened;
  const replayed = await reconnect.waitFor(ball => ball.seq === second.message.seq, 20000);
  assert.deepEqual(replayed.message, second.message);
  const { data: history } = await request(`/api/matches/demo/balls?since=${first.message.seq}`);
  assert.deepEqual(history.balls.find(ball => ball.seq === second.message.seq), second.message);

  console.log(JSON.stringify({ status: 'ok', listeners: sockets.length,
    firstSeq: first.message.seq, secondSeq: second.message.seq,
    serverTimestampDeltaMs: timestampDelta,
    receiptSpreadMs: spread, replay: 'ok' }));
} finally {
  if (reconnect) await reconnect.close();
  for (let start = 0; start < sockets.length; start += 25)
    await Promise.all(sockets.slice(start, start + 25).map(socket => socket.close()));
}
