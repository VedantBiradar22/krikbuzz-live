import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, deliver, snapshot, pointsFor, MAX_OVERS } from '../backend/engine.js';

test('illegal deliveries never consume legal balls; run rate and over settlement are exact', () => {
  let state = createMatch();
  let tick = deliver(state, 'wide', 1);
  state = tick.state;
  assert.equal(state.runs, 1);
  assert.equal(state.legalBalls, 0);
  assert.equal(snapshot(state).overs, '0.0');
  assert.equal(tick.ball.legal, false);
  assert.equal(snapshot(state).predictionTarget.over, 2, 'wide locks first over');
  for (const outcome of ['no-ball','single','two','dot','four','dot','wicket']) {
    tick = deliver(state, outcome, 2);
    state = tick.state;
  }
  assert.equal(state.legalBalls, 6);
  assert.equal(state.runs, 9);
  assert.equal(state.wickets, 1);
  assert.equal(snapshot(state).overs, '1.0');
  assert.equal(snapshot(state).runRate, 9);
  assert.deepEqual(tick.completed, {cycle:1,innings:1,over:1,runs:9});
});

test('innings and demo cycles roll on the next delivery, sequences never reset', () => {
  let state = createMatch();
  for (let i = 0; i < MAX_OVERS * 6; i++) state = deliver(state, 'single', i).state;
  assert.equal(state.ended, true);
  assert.equal(snapshot(state).predictionTarget.innings, 2);
  let tick = deliver(state, 'six', 99);
  assert.equal(tick.ball.innings, 2);
  assert.equal(tick.ball.seq, MAX_OVERS * 6 + 1);
  assert.equal(tick.state.target, MAX_OVERS * 6 + 1);
  state = tick.state;
  while (!state.ended) state = deliver(state, 'six', 100).state;
  assert.equal(state.innings, 2);
  assert.match(snapshot(state).result, /won/);
  tick = deliver(state, 'dot', 101);
  assert.equal(tick.ball.cycle, 2);
  assert.equal(tick.ball.innings, 1);
  assert.equal(tick.ball.seq, state.seq + 1);
});

test('prediction bands score exact, adjacent and distant correctly', () => {
  assert.equal(pointsFor('0-5', 0), 10);
  assert.equal(pointsFor('0-5', 5), 10);
  assert.equal(pointsFor('6-10', 6), 10);
  assert.equal(pointsFor('6-10', 10), 10);
  assert.equal(pointsFor('11+', 11), 10);
  assert.equal(pointsFor('0-5', 10), 3);
  assert.equal(pointsFor('11+', 5), 0);
});

test('all out and chase finish without waiting for a full over', () => {
  let state = createMatch();
  for (let i = 0; i < 10; i++) state = deliver(state, 'wicket', i).state;
  assert.equal(state.ended, true);
  assert.equal(state.wickets, 10);
  const tick = deliver(state, 'single', 15);
  assert.equal(tick.state.ended, true);
  assert.equal(tick.state.target, 1);
  assert.equal(tick.completed.runs, 1);
});
