import test from 'node:test';
import assert from 'node:assert/strict';
import { demoReaction, isDemoFan } from '../backend/demo-crowd.js';

test('fictional crowd reacts to a boundary with a stable, labelled message', () => {
  const ball={seq:7,cycle:1,innings:1,over:2,outcome:'four'};
  const first=demoReaction(ball,1234);
  assert.equal(first.demo,true);
  assert.equal(first.createdAt,1234);
  assert.match(first.text,/four|boundary/i);
  assert.ok(isDemoFan(first.userId));
  assert.deepEqual(demoReaction(ball,1234),first);
});

test('crowd stays sparse for routine deliveries and never invents outcomes', () => {
  assert.equal(demoReaction({seq:1,cycle:1,innings:1,over:1,outcome:'dot'}),null);
  assert.match(demoReaction({seq:4,cycle:1,innings:1,over:1,outcome:'dot'}).text,/dot|pressure|next/i);
  assert.match(demoReaction({seq:5,cycle:1,innings:1,over:1,outcome:'wicket'}).text,/wicket/i);
  assert.equal(demoReaction({seq:5,cycle:1,innings:1,over:1,outcome:'unknown'}),null);
  assert.equal(isDemoFan('real-user-id'),false);
});
