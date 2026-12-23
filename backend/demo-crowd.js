// Fictional spectators make the perpetual demo feel active. Their identity is
// explicit in the API so the interface never presents them as real users.
const FANS = [
  ['Aarav K.', 'demo-aarav'], ['Meera S.', 'demo-meera'],
  ['Kabir P.', 'demo-kabir'], ['Tara N.', 'demo-tara'],
  ['Ishaan R.', 'demo-ishaan'], ['Nisha V.', 'demo-nisha'],
  ['Dev M.', 'demo-dev'], ['Riya B.', 'demo-riya']
];
const LINES = {
  dot: ['That is a tidy dot ball.', 'Good pressure from the bowler.', 'Waiting for the next one now.'],
  single: ['Smart single to keep things moving.', 'Good running between the wickets.', 'One more on the board.'],
  two: ['They pushed hard for that second run.', 'A useful couple there.', 'Nice running for two.'],
  three: ['Three! That took some running.', 'Three runs make a difference here.'],
  four: ['That boundary changes the mood!', 'Four! The batting side needed that.', 'What a time for a four.'],
  six: ['That one goes for six!', 'Maximum! What a moment.', 'Six runs in one swing!'],
  wide: ['A wide gives away a run.', 'Extra run and another delivery to come.'],
  'no-ball': ['No-ball. The next delivery is a free hit.', 'An extra run and a free hit now.'],
  wicket: ['Wicket! This changes the over.', 'A wicket at a big moment!', 'The fielding side has its breakthrough.']
};

export function demoReaction(ball, timestamp = Date.now()) {
  if (!LINES[ball.outcome] || (!['four', 'six', 'wicket'].includes(ball.outcome) && ball.seq % 4 !== 0)) return null;
  const fan = FANS[(ball.seq + ball.cycle + ball.innings) % FANS.length];
  const lines = LINES[ball.outcome];
  return {
    userId: fan[1], name: fan[0], text: lines[(ball.seq + ball.over) % lines.length],
    createdAt: timestamp, demo: true
  };
}

export function isDemoFan(userId) { return typeof userId === 'string' && userId.startsWith('demo-'); }
