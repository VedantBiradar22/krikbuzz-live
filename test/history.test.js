import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, deliver, snapshot } from '../backend/engine.js';
import { completedMatch } from '../backend/history.js';

test('recent fixtures are derived from completed innings and preserve final scores',()=>{
  let state=createMatch();
  for(let i=0;i<30;i++)state=deliver(state,'single',i*2500).state;
  assert.equal(completedMatch(state),null,'first innings alone is not a finished fixture');
  for(let i=30;i<60;i++)state=deliver(state,'dot',i*2500).state;
  const result=completedMatch(state);
  assert.equal(result.cycle,1);
  assert.deepEqual(result.firstInnings,{runs:30,wickets:0,overs:'5.0'});
  assert.deepEqual(result.secondInnings,{runs:0,wickets:0,overs:'5.0'});
  assert.equal(result.result,snapshot(state).result);
  assert.equal(result.lastSeq,60);
  assert.equal(completedMatch(deliver(state,'single',150000).state),null);
});
