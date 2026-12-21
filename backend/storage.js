import { TEAMS } from './engine.js';

// Keep the public event and engine shapes stable while storing fixed-order values.
// Versioned tuples remove repeated field names and unused batter rows. Existing
// object-shaped records remain readable during a rolling/local migration.
const STATE_FIELDS = ['cycle','innings','seq','target','runs','wickets','legalBalls','overDeliveries','overRuns',
  'striker','nonStriker','nextBatter','ended','result','lastTimestamp','extras','fours','sixes','inningsSummary','freeHit'];
const EVENT_FIELDS = ['seq','cycle','innings','over','ball','legal','runs','batterRuns','extra','wicket','outcome',
  'batter','bowler','timestamp','commentary','commentarySource'];
const BATTER_FIELDS = ['name','runs','balls','fours','sixes','out'];
const INNINGS_FIELDS = ['team','runs','wickets','overs','legalBalls','fours','sixes','extras'];

const pack = (record, fields) => fields.map(field => record[field]);
const unpack = (values, fields) => Object.fromEntries(fields.map((field,index) => [field,values[index]]));

export function encodeState(state) {
  const active = state.batters.slice(0,state.nextBatter).map(batter => pack(batter,BATTER_FIELDS));
  const first = state.firstInnings;
  const firstPacked = first ? [pack(first,INNINGS_FIELDS),first.topBatter ? pack(first.topBatter,BATTER_FIELDS) : null] : null;
  return JSON.stringify([1,pack(state,STATE_FIELDS),active,firstPacked]);
}

export function decodeState(value) {
  const record = JSON.parse(value);
  if(!Array.isArray(record)) return record;
  if(record[0]!==1) throw new Error('Unsupported stored state version');
  const state = unpack(record[1],STATE_FIELDS);
  state.batters = TEAMS[state.innings-1].players.map((name,index) => record[2][index]
    ? unpack(record[2][index],BATTER_FIELDS) : {name,runs:0,balls:0,fours:0,sixes:0,out:false});
  state.firstInnings = record[3] ? {...unpack(record[3][0],INNINGS_FIELDS),topBatter:record[3][1]
    ? unpack(record[3][1],BATTER_FIELDS) : null} : null;
  return state;
}

export function encodeBall(ball) {
  return JSON.stringify([1,...pack(ball,EVENT_FIELDS)]);
}

export function decodeBall(value) {
  const record=JSON.parse(value);
  if(!Array.isArray(record)) return record;
  if(record[0]!==1) throw new Error('Unsupported stored delivery version');
  return {type:'ball',matchId:'demo',...unpack(record.slice(1),EVENT_FIELDS)};
}
