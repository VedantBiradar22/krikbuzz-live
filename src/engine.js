// Cricket scoring is intentionally independent of HTTP, SQL, and Gemini.
export const MAX_OVERS = 5;
export const TEAMS = [
  { name: 'India', short: 'IND', players: ['Rohit Sharma','Shubman Gill','Virat Kohli','Suryakumar Yadav','Hardik Pandya','Rishabh Pant','Ravindra Jadeja','Axar Patel','Jasprit Bumrah','Kuldeep Yadav','Arshdeep Singh'], bowlers: ['Jasprit Bumrah','Arshdeep Singh','Hardik Pandya','Axar Patel','Kuldeep Yadav'] },
  { name: 'Australia', short: 'AUS', players: ['Travis Head','Mitchell Marsh','David Warner','Glenn Maxwell','Marcus Stoinis','Tim David','Pat Cummins','Mitchell Starc','Josh Hazlewood','Adam Zampa','Nathan Ellis'], bowlers: ['Mitchell Starc','Josh Hazlewood','Pat Cummins','Adam Zampa','Nathan Ellis'] }
];

export const OUTCOMES = {
  dot: { runs: 0, batterRuns: 0, legal: true },
  single: { runs: 1, batterRuns: 1, legal: true },
  two: { runs: 2, batterRuns: 2, legal: true },
  three: { runs: 3, batterRuns: 3, legal: true },
  four: { runs: 4, batterRuns: 4, legal: true },
  six: { runs: 6, batterRuns: 6, legal: true },
  wide: { runs: 1, batterRuns: 0, legal: false, extra: 'wide' },
  'no-ball': { runs: 1, batterRuns: 0, legal: false, extra: 'no-ball' },
  wicket: { runs: 0, batterRuns: 0, legal: true, wicket: true }
};
const BAGS = ['dot','dot','dot','single','single','single','single','two','two','three','four','four','six','wide','no-ball','wicket'];
export const BUCKETS = ['0-5', '6-10', '11+'];
export const bucketFor = runs => runs <= 5 ? BUCKETS[0] : runs <= 10 ? BUCKETS[1] : BUCKETS[2];
export function pointsFor(bucket, runs) {
  const distance = Math.abs(BUCKETS.indexOf(bucket) - BUCKETS.indexOf(bucketFor(runs)));
  return !BUCKETS.includes(bucket) ? 0 : distance === 0 ? 10 : distance === 1 ? 3 : 0;
}
export const randomOutcome = (random = Math.random) => BAGS[Math.floor(random() * BAGS.length)];
const overs = balls => `${Math.floor(balls / 6)}.${balls % 6}`;
const publicTeam = ({ name, short }) => ({ name, short });
const batting = innings => TEAMS[innings - 1];
const bowling = innings => TEAMS[2 - innings];
const newBatter = name => ({ name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false });

function inningsState(cycle, innings, seq, firstInnings = null) {
  return {
    cycle, innings, seq, firstInnings, target: firstInnings ? firstInnings.runs + 1 : null,
    runs: 0, wickets: 0, legalBalls: 0, overDeliveries: 0, overRuns: 0,
    batters: batting(innings).players.map(newBatter),
    striker: 0, nonStriker: 1, nextBatter: 2, ended: false, result: null, lastTimestamp: 0,
    extras: 0, fours: 0, sixes: 0, inningsSummary: null, freeHit: false
  };
}
export function createMatch() { return inningsState(1, 1, 0); }
function finishInfo(state) {
  const top = [...state.batters].filter(b => b.balls || b.runs).sort((a,b) => b.runs-a.runs)[0] || null;
  return { team: batting(state.innings).short, runs: state.runs, wickets: state.wickets, overs: overs(state.legalBalls),
    legalBalls: state.legalBalls, topBatter: top, fours: state.fours, sixes: state.sixes, extras: state.extras };
}
function nextInnings(state) {
  return state.innings === 1
    ? inningsState(state.cycle, 2, state.seq, finishInfo(state))
    : inningsState(state.cycle + 1, 1, state.seq);
}
export function predictionTarget(state) {
  if (state.ended) return { cycle: state.cycle + (state.innings === 2 ? 1 : 0), innings: state.innings === 1 ? 2 : 1, over: 1 };
  let over = Math.floor(state.legalBalls / 6) + 1;
  if (state.overDeliveries) over++;
  if (over > MAX_OVERS) return { cycle: state.cycle + (state.innings === 2 ? 1 : 0), innings: state.innings === 1 ? 2 : 1, over: 1 };
  return { cycle: state.cycle, innings: state.innings, over };
}
export function snapshot(state) {
  const team = batting(state.innings);
  const opponent = bowling(state.innings);
  const currentOver = Math.min(MAX_OVERS, Math.floor(state.legalBalls / 6) + 1);
  return {
    id:'demo', status:'live', format:`${MAX_OVERS}-over demo`, maxOvers:MAX_OVERS, cycle:state.cycle, innings:state.innings,
    teamA:publicTeam(TEAMS[0]), teamB:publicTeam(TEAMS[1]), battingTeam:team.short, bowlingTeam:opponent.short,
    runs:state.runs, wickets:state.wickets, legalBalls:state.legalBalls, overs:overs(state.legalBalls),
    runRate:state.legalBalls ? Number((state.runs * 6 / state.legalBalls).toFixed(2)) : 0,
    target:state.target, firstInnings:state.firstInnings, lastSeq:state.seq,
    currentOver, predictionTarget:predictionTarget(state), inningsEnded:state.ended,
    batters:state.batters.slice(0, state.nextBatter).map((b,i) => ({...b, striker:i===state.striker && !state.ended})),
    bowler:opponent.bowlers[(currentOver-1)%opponent.bowlers.length],
    result:state.result, inningsSummary:state.inningsSummary, extras:state.extras, freeHit:state.freeHit
  };
}
export function deliver(previous, requestedOutcome, timestamp = Date.now()) {
  const state = previous.ended ? nextInnings(previous) : structuredClone(previous);
  // A free hit cannot produce a normal bowled/caught wicket in our simple simulator.
  const outcome = state.freeHit && requestedOutcome === 'wicket' ? 'dot' : requestedOutcome;
  const detail = OUTCOMES[outcome];
  if (!detail) throw new Error('Unknown delivery outcome');
  const over = Math.floor(state.legalBalls / 6) + 1;
  const ballNumber = state.legalBalls % 6 + 1;
  const batter = state.batters[state.striker];
  const bowler = bowling(state.innings).bowlers[(over-1)%bowling(state.innings).bowlers.length];
  const name = batter.name;
  state.seq++;
  state.lastTimestamp = timestamp;
  state.overDeliveries++;
  state.overRuns += detail.runs;
  state.runs += detail.runs;
  if (detail.extra) state.extras += detail.runs;
  else if (detail.legal) {
    state.legalBalls++;
    batter.balls++;
    batter.runs += detail.batterRuns;
    if (detail.batterRuns === 4) { batter.fours++; state.fours++; }
    if (detail.batterRuns === 6) { batter.sixes++; state.sixes++; }
  }
  if (detail.extra === 'no-ball') state.freeHit = true;
  else if (detail.legal) state.freeHit = false;
  if (detail.wicket) {
    state.wickets++;
    batter.out = true;
    if (state.nextBatter < state.batters.length) state.striker = state.nextBatter++;
  } else if (detail.batterRuns % 2) {
    [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
  }
  state.ended = state.legalBalls >= MAX_OVERS * 6 || state.wickets === 10 || (state.target !== null && state.runs >= state.target);
  const overFinished = detail.legal && state.legalBalls % 6 === 0;
  let completed = null;
  if (overFinished || state.ended) {
    completed = {cycle:state.cycle, innings:state.innings, over, runs:state.overRuns};
    state.overDeliveries = 0;
    state.overRuns = 0;
    if (overFinished && !state.ended) [state.striker, state.nonStriker] = [state.nonStriker, state.striker];
  }
  let summary = null;
  if (state.ended) {
    summary = finishInfo(state);
    if (state.innings === 2) {
      const first = state.firstInnings.runs;
      state.result = state.runs > first ? `${batting(2).name} won by ${10-state.wickets} wickets`
        : state.runs === first ? 'Match tied' : `${batting(1).name} won by ${first-state.runs} runs`;
    }
  }
  return {state, completed, summary, ball: {
    type:'ball', seq:state.seq, matchId:'demo', cycle:state.cycle, innings:state.innings, over, ball:ballNumber,
    legal:detail.legal, runs:detail.runs, batterRuns:detail.batterRuns, extra:detail.extra ?? null,
    wicket:detail.wicket ?? false, outcome, batter:name, bowler, timestamp
  }};
}
