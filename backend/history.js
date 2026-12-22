import { snapshot } from './engine.js';

export function completedMatch(state) {
  if(state.innings!==2||!state.ended||!state.result||!state.firstInnings)return null;
  const match=snapshot(state);
  return {
    cycle:state.cycle,teamA:match.teamA,teamB:match.teamB,
    firstInnings:{runs:state.firstInnings.runs,wickets:state.firstInnings.wickets,overs:state.firstInnings.overs},
    secondInnings:{runs:state.runs,wickets:state.wickets,overs:match.overs},
    result:state.result,lastSeq:state.seq,timestamp:state.lastTimestamp,
  };
}
