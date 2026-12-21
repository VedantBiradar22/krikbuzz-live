import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, deliver, snapshot, OUTCOMES } from '../backend/engine.js';
import { summaryFacts } from '../backend/ai.js';
import { encodeState, decodeState, encodeBall, decodeBall } from '../backend/storage.js';

test('compact history round trips exact states and events, including existing object rows', () => {
  let state=createMatch(), previousBytes=0, compactBytes=0;
  const outcomes=Object.keys(OUTCOMES);
  for(let index=0;index<200;index++){
    const next=deliver(state,outcomes[index%outcomes.length],1700000000000+index*2500);
    state=next.state;
    if(next.summary)state.inningsSummary={cycle:state.cycle,innings:state.innings,highlights:summaryFacts(next.summary),source:'data'};
    const ball={...next.ball,commentary:'Stored commentary',commentarySource:'gemini'};
    const savedState=encodeState(state),savedBall=encodeBall(ball);
    assert.deepEqual(decodeState(savedState),state);
    assert.deepEqual(snapshot(decodeState(savedState)),snapshot(state));
    assert.deepEqual(decodeBall(savedBall),ball);
    assert.deepEqual(decodeState(JSON.stringify(state)),state);
    assert.deepEqual(decodeBall(JSON.stringify(ball)),ball);
    previousBytes+=Buffer.byteLength(JSON.stringify(state))+Buffer.byteLength(JSON.stringify(ball));
    compactBytes+=Buffer.byteLength(savedState)+Buffer.byteLength(savedBall);
  }
  assert.ok(compactBytes<previousBytes*0.3,`Storage ratio ${compactBytes/previousBytes}`);
});
