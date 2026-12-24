import { DurableObject } from 'cloudflare:workers';
import { createMatch, deliver, snapshot, randomOutcome, bucketFor, BUCKETS, OUTCOMES, MAX_OVERS } from './engine.js';
import { randomHex, digest, hashPassword, verifyPassword, emailValid, passwordValid, publicUser } from './auth.js';
import { MatchAI, facts, summaryFacts, locallyAbusive } from './ai.js';
import { emailConfigured, generateCode, codeDigest, sendCode } from './email.js';
import { encodeState, decodeState, encodeBall, decodeBall } from './storage.js';
import { completedMatch } from './history.js';
import { pushEndpoint, validSubscription, vapidConfig, sendPush } from './push.js';
import { demoReaction, isDemoFan } from './demo-crowd.js';

const API_HEADERS = {'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type',
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(value,status=200)=>Response.json(value,{status,headers:API_HEADERS});
const fail=(status,error)=>json({error},status);
class HttpError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
function invalid(message){throw new HttpError(400,message);}
function parseSequence(value, fallback=0) {
  if (value===null) return fallback;
  if (!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))) invalid('since must be a non-negative integer');
  return Number(value);
}
async function body(request) {
  const length=Number(request.headers.get('Content-Length')||0);
  if(length>8192) throw new HttpError(413,'Request body too large');
  // Bound the streamed input before allocating an untrusted request body.
  const reader=request.body?.getReader();
  if(!reader) invalid('JSON object required');
  let bytes=0;const chunks=[];
  try {
    while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.length;if(bytes>8192){await reader.cancel();throw new HttpError(413,'Request body too large');}chunks.push(value);}
    const merged=new Uint8Array(bytes);let offset=0;
    for(const chunk of chunks){merged.set(chunk,offset);offset+=chunk.length;}
    const obj=JSON.parse(new TextDecoder().decode(merged));
    if(!obj || typeof obj!=='object' || Array.isArray(obj)) invalid('JSON object required');
    return obj;
  }catch(err){if(err instanceof HttpError)throw err;invalid('Invalid JSON body');}
}

export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if(request.method==='OPTIONS' && url.pathname.startsWith('/api/')) return new Response(null,{status:204,headers:API_HEADERS});
    if(url.pathname==='/api/health' && request.method==='GET') return json({status:'ok'});
    if(url.pathname.startsWith('/api/') || url.pathname==='/ws') {
      return env.MATCH.get(env.MATCH.idFromName('demo')).fetch(request);
    }
    const response=await env.ASSETS.fetch(request);
    const headers=new Headers(response.headers);
    headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','same-origin');
    headers.set('X-Frame-Options','DENY');
    headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    return new Response(response.body,{status:response.status,headers});
  },
  async scheduled(controller,env) {
    // Bootstraps an idle/new deployment. Alarms drive every subsequent delivery.
    await env.MATCH.get(env.MATCH.idFromName('demo')).fetch('https://internal.invalid/api/matches');
  }
};

export class MatchRoom extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    this.ctx=ctx;this.env=env;this.sql=ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY, state TEXT NOT NULL, event TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS match_results(cycle INTEGER PRIMARY KEY, result TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'fan');
      CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS throttles(key TEXT PRIMARY KEY, window INTEGER NOT NULL, count INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS email_codes(email TEXT NOT NULL, purpose TEXT NOT NULL, hash TEXT NOT NULL,
        expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(email,purpose)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS predictions(cycle INTEGER NOT NULL, innings INTEGER NOT NULL, over_no INTEGER NOT NULL, user_id TEXT NOT NULL,
        bucket TEXT NOT NULL, points INTEGER, status TEXT NOT NULL DEFAULT 'pending', PRIMARY KEY(cycle,innings,over_no,user_id)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS prediction_user ON predictions(user_id,cycle,innings,over_no);
      CREATE TABLE IF NOT EXISTS rankings(user_id TEXT PRIMARY KEY, points INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0, predictions INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS chat_user_time ON chat(user_id,created_at);
      CREATE TABLE IF NOT EXISTS push_subscriptions(endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS push_user ON push_subscriptions(user_id);
    `);
    if(!this.rows('PRAGMA table_info(users)').some(column=>column.name==='email_verified')){
      this.sql.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0');
    }
    if(!ctx.storage.kv.get('rankings-ready')){
      ctx.storage.transactionSync(()=>{
        this.sql.exec(`INSERT OR IGNORE INTO rankings(user_id,points,correct,predictions)
          SELECT user_id,COALESCE(SUM(points),0),SUM(CASE WHEN points=10 AND status='settled' THEN 1 ELSE 0 END),COUNT(*) FROM predictions GROUP BY user_id`);
        ctx.storage.kv.put('rankings-ready',true);
      });
    }
    const latest=this.one('SELECT state,event FROM balls ORDER BY seq DESC LIMIT 1');
    this.state=latest?decodeState(latest.state):createMatch();
    this.last=latest?this.deserialize(latest):null;
    if(!ctx.storage.kv.get('match-results-ready')){
      ctx.storage.transactionSync(()=>{
        for(const row of this.rows('SELECT state FROM balls ORDER BY seq DESC LIMIT 600')){
          const result=completedMatch(decodeState(row.state));
          if(result)this.sql.exec('INSERT OR IGNORE INTO match_results(cycle,result) VALUES(?,?)',result.cycle,JSON.stringify(result));
        }
        ctx.storage.kv.put('match-results-ready',true);
      });
    }
    this.ai=new MatchAI(ctx.storage,env);
    this.emailRequests=new Set();
    this.vapid=vapidConfig(env);
    this.latestSummary=ctx.storage.kv.get('latest-summary') || null;
    this.interval=Math.min(3000,Math.max(2500,Number(env.BALL_INTERVAL_MS)||2500));
    this.lastManual=0;
    ctx.blockConcurrencyWhile(async ()=>{
      if(await ctx.storage.getAlarm()===null) await ctx.storage.setAlarm(Date.now()+this.interval);
    });
    for(const ws of ctx.getWebSockets()){
      if(ws.deserializeAttachment()?.replaying) ctx.waitUntil(this.replay(ws));
    }
  }
  rows(query,...args){return this.sql.exec(query,...args).toArray();}
  one(query,...args){return this.rows(query,...args)[0];}
  current(){
    const match=snapshot(this.state);
    if(this.latestSummary) match.inningsSummary=this.latestSummary;
    return match;
  }
  deserialize(row){
    return {...decodeBall(row.event),scoreboard:snapshot(decodeState(row.state))};
  }
  broadcast(message, liveBall=false){
    const data=JSON.stringify(message);
    for(const ws of this.ctx.getWebSockets()){
      if(liveBall&&ws.deserializeAttachment()?.replaying)continue;
      try{
        if(ws.bufferedAmount>2_000_000){ws.close(1013,'Reconnect to catch up');continue;}
        ws.send(data);
      }catch{try{ws.close(1011,'Reconnect');}catch{}}
    }
  }
  leaderboard(){
    return this.rows(`SELECT u.id AS userId,u.name,r.points,r.correct,r.predictions
      FROM rankings r JOIN users u ON u.id=r.user_id ORDER BY r.points DESC,r.correct DESC,u.name LIMIT 100`);
  }
  advance(outcome=randomOutcome(),timestamp=Date.now()){
    const result=deliver(this.state,outcome,timestamp);
    const {state,completed,summary,ball}=result;
    Object.assign(ball,this.ai.commentary(ball));
    if(summary){
      state.inningsSummary={cycle:state.cycle,innings:state.innings,highlights:summaryFacts(summary),source:'data'};
    }
    const scoreboard=snapshot(state);
    const reaction=demoReaction(ball,timestamp);
    let rankingsChanged=false;
    this.ctx.storage.transactionSync(()=>{
      this.sql.exec('INSERT INTO balls(seq,state,event) VALUES(?,?,?)',ball.seq,encodeState(state),encodeBall(ball));
      if(reaction){
        const row=this.one('INSERT INTO chat(user_id,name,text,created_at) VALUES(?,?,?,?) RETURNING id',reaction.userId,reaction.name,reaction.text,reaction.createdAt);
        reaction.id=row.id;
      }
      const matchResult=completedMatch(state);
      if(matchResult)this.sql.exec('INSERT INTO match_results(cycle,result) VALUES(?,?)',matchResult.cycle,JSON.stringify(matchResult));
      if(completed){
        // Exactly one score update for a pending prediction, committed with its final ball.
        const correct=bucketFor(completed.runs), lower=BUCKETS.indexOf(correct)-1, upper=BUCKETS.indexOf(correct)+1;
        const graded=this.rows(`UPDATE predictions SET points=CASE WHEN bucket=? THEN 10 WHEN bucket=? OR bucket=? THEN 3 ELSE 0 END,status='settled'
          WHERE cycle=? AND innings=? AND over_no=? AND status='pending' RETURNING user_id,points`,correct,BUCKETS[lower]||'',BUCKETS[upper]||'',completed.cycle,completed.innings,completed.over);
        for(const row of graded)this.sql.exec('UPDATE rankings SET points=points+?,correct=correct+? WHERE user_id=?',row.points,row.points===10?1:0,row.user_id);
        rankingsChanged=graded.length>0;
        if(state.ended) this.sql.exec("UPDATE predictions SET points=0,status='cancelled' WHERE cycle=? AND innings=? AND status='pending'",state.cycle,state.innings);
      }
      if(summary) this.ctx.storage.kv.put('latest-summary',state.inningsSummary);
    });
    this.state=state;this.last={...ball,scoreboard};
    if(summary)this.latestSummary=state.inningsSummary;
    this.broadcast(this.last,true);
    if(reaction)this.broadcast({type:'chat',message:reaction});
    if(ball.wicket&&this.vapid)this.ctx.waitUntil(this.notifyWicket(ball,scoreboard).catch(()=>console.warn('Wicket push dispatch failed')));
    if(rankingsChanged) this.broadcast({type:'leaderboard',leaderboard:this.leaderboard()});
    if(summary){
      const baseline=state.inningsSummary;
      this.broadcast({type:'summary',summary:baseline});
      // No LLM call is awaited in the delivery path.
      this.ctx.waitUntil(this.ai.summarize(summary).then(generated=>{
        if(generated.source!=='gemini')return;
        const enhanced={...baseline,...generated};
        if(this.latestSummary?.cycle===baseline.cycle&&this.latestSummary?.innings===baseline.innings){
          this.latestSummary=enhanced;this.ctx.storage.kv.put('latest-summary',enhanced);
        }
        this.broadcast({type:'summary',summary:enhanced});
      }).catch(()=>{}));
    }
    this.ctx.waitUntil(Promise.resolve(this.ai.ensureBank()).catch(()=>{}));
    return this.last;
  }
  async alarm(){
    // Reschedule first; storage commits are ordered and retry cannot double score a delivery.
    await this.ctx.storage.setAlarm(Date.now()+this.interval);
    if(Date.now()-this.state.lastTimestamp>=this.interval-250) this.advance();
  }
  async replay(ws){
    let attachment=ws.deserializeAttachment();
    if(!attachment?.replaying) return;
    try{
      for(;;){
        const high=this.state.seq;
        const rows=this.rows('SELECT state,event FROM balls WHERE seq>? AND seq<=? ORDER BY seq LIMIT 150',attachment.lastSeq,high);
        for(const row of rows){
          if(ws.bufferedAmount>2_000_000){ws.close(1013,'Reconnect to catch up');return;}
          const ball=this.deserialize(row);ws.send(JSON.stringify(ball));attachment.lastSeq=ball.seq;
        }
        if(attachment.lastSeq>=this.state.seq||!rows.length){
          // No await between reaching high water and joining live broadcast.
          ws.serializeAttachment({...attachment,replaying:false});
          ws.send(JSON.stringify({type:'ready',seq:this.state.seq}));
          return;
        }
        ws.serializeAttachment(attachment);
        await scheduler.wait(0);
      }
    }catch{try{ws.close(1011,'Replay interrupted');}catch{}}
  }
  websocket(request,url){
    if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket') return fail(426,'WebSocket upgrade required');
    if(url.searchParams.get('matchId')!=='demo') return fail(404,'Match not found');
    const since=parseSequence(url.searchParams.get('since'),this.state.seq);
    const pair=new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({replaying:true,lastSeq:Math.min(since,this.state.seq)});
    this.ctx.waitUntil(this.replay(pair[1]));
    return new Response(null,{status:101,webSocket:pair[0]});
  }
  webSocketMessage(ws,message){
    if(message==='ping') ws.send('pong');
    else if(typeof message==='string' && message.length>1024) ws.close(1009,'Message too large');
  }
  webSocketClose(ws,code,reason){try{ws.close(code===1005||code===1006?1000:code,reason);}catch{}}
  webSocketError(ws){try{ws.close(1011,'Reconnect');}catch{}}
  balls(url){
    const since=parseSequence(url.searchParams.get('since'),Math.max(0,this.state.seq-60));
    const high=this.state.seq;
    // Stream the exact contract for long history instead of building a huge array.
    if(high-since<=250)return json({balls:this.rows('SELECT state,event FROM balls WHERE seq>? ORDER BY seq',since).map(row=>this.deserialize(row))});
    const encoder=new TextEncoder();
    let cursor=since,first=true,started=false;
    const stream=new ReadableStream({pull:controller=>{
      if(!started){controller.enqueue(encoder.encode('{"balls":['));started=true;return;}
      const rows=this.rows('SELECT state,event FROM balls WHERE seq>? AND seq<=? ORDER BY seq LIMIT 150',cursor,high);
      if(!rows.length){controller.enqueue(encoder.encode(']}'));controller.close();return;}
      const values=rows.map(row=>this.deserialize(row));cursor=values.at(-1).seq;
      controller.enqueue(encoder.encode((first?'':',')+values.map(value=>JSON.stringify(value)).join(',')));first=false;
    }});
    return new Response(stream,{headers:{...API_HEADERS,'Content-Type':'application/json; charset=utf-8'}});
  }
  async throttle(request,kind,max,windowMs,subject=request.headers.get('CF-Connecting-IP')||'local'){
    const id=kind+':'+await digest(subject);
    const now=Date.now();
    const window=Math.floor(now/windowMs)*windowMs;
    const row=this.one(`INSERT INTO throttles(key,window,count) VALUES(?,?,1)
      ON CONFLICT(key) DO UPDATE SET count=CASE WHEN throttles.window<>excluded.window THEN 1 ELSE throttles.count+1 END,window=excluded.window
      WHERE throttles.window<>excluded.window OR throttles.count<? RETURNING count`,id,window,max);
    if(!row)throw new HttpError(429,'Too many requests. Try again shortly.');
  }
  async currentUser(request){
    const match=/^Bearer ([0-9a-f]{64})$/i.exec(request.headers.get('Authorization')||'');
    if(!match)throw new HttpError(401,'Sign in to continue');
    const hash=await digest(match[1]);
    const user=this.one('SELECT u.id,u.email,u.name,u.role,u.email_verified FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>?',hash,Date.now());
    if(!user)throw new HttpError(401,'Session expired. Sign in again.');
    // A replaced administrator secret must immediately invalidate the previous identity.
    if(user.role==='admin'&&user.email!==this.env.ADMIN_EMAIL?.toLowerCase())throw new HttpError(401,'Session expired. Sign in again.');
    return user;
  }
  async managePush(request,subscribe){
    const user=await this.currentUser(request);
    if(!this.vapid&&subscribe)throw new HttpError(503,'Wicket alerts are unavailable');
    const input=await body(request);
    if(!pushEndpoint(input.endpoint))invalid('Unsupported push subscription');
    if(!subscribe){
      this.sql.exec('DELETE FROM push_subscriptions WHERE endpoint=? AND user_id=?',input.endpoint,user.id);
      return json({status:'ok'});
    }
    await this.throttle(request,'push-subscribe',12,3600000,user.id);
    if(!await validSubscription(input))invalid('Invalid push subscription keys');
    this.ctx.storage.transactionSync(()=>{
      const row=this.one('SELECT user_id FROM push_subscriptions WHERE endpoint=?',input.endpoint);
      if(row&&row.user_id!==user.id)throw new HttpError(409,'This browser subscription belongs to another account');
      const count=this.one('SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id=?',user.id).n;
      const total=this.one('SELECT COUNT(*) AS n FROM push_subscriptions').n;
      if(!row&&(count>=2||total>=24))throw new HttpError(429,'Wicket alert subscription limit reached');
      this.sql.exec(`INSERT INTO push_subscriptions(endpoint,user_id,p256dh,auth) VALUES(?,?,?,?)
        ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth=excluded.auth`,input.endpoint,user.id,input.keys.p256dh,input.keys.auth);
    });
    return json({status:'ok'});
  }
  async notifyWicket(ball,scoreboard){
    const day=Math.floor(Date.now()/86400000);
    const usage=this.ctx.storage.kv.get('wicket-push-budget');
    const used=usage?.day===day?usage.count:0;
    const remaining=1500-used;
    if(remaining<=0)return;
    const subscriptions=this.rows('SELECT endpoint,p256dh,auth FROM push_subscriptions LIMIT ?',Math.min(24,remaining));
    if(!subscriptions.length)return;
    this.ctx.storage.kv.put('wicket-push-budget',{day,count:used+subscriptions.length});
    const payload={title:`Wicket: ${ball.batter}`,body:`${scoreboard.battingTeam} ${scoreboard.runs}/${scoreboard.wickets} (${scoreboard.overs} ov) · Demo match`,url:'/#live',tag:`wicket-${ball.seq}`};
    for(let i=0;i<subscriptions.length;i+=6){
      const results=await Promise.allSettled(subscriptions.slice(i,i+6).map(async subscription=>{
        const status=await sendPush(subscription,payload,this.vapid);
        if(status===404||status===410)this.sql.exec('DELETE FROM push_subscriptions WHERE endpoint=? AND p256dh=? AND auth=?',subscription.endpoint,subscription.p256dh,subscription.auth);
        return status;
      }));
      for(const result of results){
        if(result.status==='rejected')console.warn('Wicket push request failed',result.reason?.name||'Error');
        else if(result.value<200||result.value>=300)console.warn('Wicket push provider status',result.value);
        else console.info('Wicket push accepted',ball.seq,result.value);
      }
    }
  }
  async issue(user,status=200,expectedPassword=null){
    const token=randomHex(32),hash=await digest(token);
    this.ctx.storage.transactionSync(()=>{
      if(expectedPassword!==null&&this.one('SELECT password FROM users WHERE id=?',user.id)?.password!==expectedPassword)
        throw new HttpError(401,'Invalid email or password');
      this.sql.exec('INSERT INTO sessions(hash,user_id,expires) VALUES(?,?,?)',hash,user.id,Date.now()+30*86400000);
    });
    return json({token,user:publicUser(user)},status);
  }
  async requestCode(request){
    const input=await body(request);
    if(!emailValid(input.email)||!['signup','reset'].includes(input.purpose))invalid('Valid email and code purpose required');
    if(!emailConfigured(this.env))throw new HttpError(503,'Email delivery is temporarily unavailable');
    const email=input.email.trim().toLowerCase(),purpose=input.purpose;
    await this.throttle(request,'email-code-ip',10,600000);
    await this.throttle(request,'email-code-recipient',3,600000,email);
    const user=this.one('SELECT role FROM users WHERE email=?',email);
    // Use identical acknowledgement for accounts ineligible for this operation.
    if(email===this.env.ADMIN_EMAIL?.toLowerCase()||user?.role==='admin'||
      (purpose==='signup'&&user)||(purpose==='reset'&&!user))return json({status:'ok'});
    const key=email+':'+purpose;
    const existing=this.one('SELECT expires FROM email_codes WHERE email=? AND purpose=?',email,purpose);
    if(this.emailRequests.has(key)||existing?.expires>Date.now()+540000)
      throw new HttpError(429,'Please wait one minute before requesting another code.');
    this.emailRequests.add(key);
    try{
      await this.throttle(request,'email-code-daily',200,86400000,'all');
      const code=generateCode(),hash=await codeDigest(this.env.BREVO_API_KEY,email,purpose,code);
      let sent=false;
      try{sent=await sendCode(this.env,email,purpose,code);}catch{/* Provider details are private. */}
      if(!sent)throw new HttpError(503,'Email delivery is temporarily unavailable. Try again later.');
      // A failed resend cannot overwrite the last successfully delivered code.
      this.sql.exec(`INSERT INTO email_codes(email,purpose,hash,expires,attempts) VALUES(?,?,?,?,0)
        ON CONFLICT(email,purpose) DO UPDATE SET hash=excluded.hash,expires=excluded.expires,attempts=0`,email,purpose,hash,Date.now()+600000);
      return json({status:'ok'});
    }finally{
      this.emailRequests.delete(key);
    }
  }
  async checkedCode(email,purpose,code){
    if(!emailConfigured(this.env))throw new HttpError(503,'Email delivery is temporarily unavailable');
    if(typeof code!=='string'||!/^\d{6}$/.test(code))invalid('Enter the six-digit email code');
    const hash=await codeDigest(this.env.BREVO_API_KEY,email,purpose,code);
    const row=this.one(`UPDATE email_codes SET attempts=attempts+1 WHERE email=? AND purpose=? AND expires>? AND attempts<5
      RETURNING hash`,email,purpose,Date.now());
    if(!row||row.hash!==hash)throw new HttpError(400,'Invalid or expired code. Request a new email code if needed.');
    return hash;
  }
  consumeCode(email,purpose,hash){
    const row=this.one('DELETE FROM email_codes WHERE email=? AND purpose=? AND hash=? AND expires>? AND attempts<=5 RETURNING hash',email,purpose,hash,Date.now());
    if(!row)throw new HttpError(400,'Invalid or expired code. Request a new email code if needed.');
  }
  async signup(request){
    await this.throttle(request,'signup',60,60000);
    const input=await body(request);
    if(!emailValid(input.email)||!passwordValid(input.password)||typeof input.name!=='string'||!input.name.trim()||input.name.trim().length>40) invalid('Use a valid email, 8–128 character password and name of 1–40 characters');
    if(locallyAbusive(input.name))invalid('Please choose a respectful display name');
    const email=input.email.trim().toLowerCase();
    if(email===this.env.ADMIN_EMAIL?.toLowerCase()||this.one('SELECT id FROM users WHERE email=?',email))throw new HttpError(409,'Email already registered');
    const verification=input.code===undefined?null:await this.checkedCode(email,'signup',input.code);
    const user={id:crypto.randomUUID(),email,name:input.name.trim(),role:'fan',email_verified:verification?1:0};
    const password=await hashPassword(input.password);
    try{this.ctx.storage.transactionSync(()=>{
      if(verification)this.consumeCode(email,'signup',verification);
      this.sql.exec('INSERT INTO users(id,email,name,password,role,email_verified) VALUES(?,?,?,?,?,?)',user.id,email,user.name,password,user.role,user.email_verified);
    });}
    catch(err){if(this.one('SELECT id FROM users WHERE email=?',email))throw new HttpError(409,'Email already registered');throw err;}
    return this.issue(user,201);
  }
  async resetPassword(request){
    await this.throttle(request,'password-reset',20,600000);
    const input=await body(request);
    if(!emailValid(input.email)||!passwordValid(input.password))invalid('Use a valid email and an 8–128 character password');
    const email=input.email.trim().toLowerCase();
    if(email===this.env.ADMIN_EMAIL?.toLowerCase())throw new HttpError(400,'Invalid or expired code');
    const verification=await this.checkedCode(email,'reset',input.code);
    const password=await hashPassword(input.password);
    this.ctx.storage.transactionSync(()=>{
      this.consumeCode(email,'reset',verification);
      const user=this.one("UPDATE users SET password=?,email_verified=1 WHERE email=? AND role='fan' RETURNING id",password,email);
      if(!user)throw new HttpError(400,'Invalid or expired code');
      this.sql.exec('DELETE FROM sessions WHERE user_id=?',user.id);
    });
    return json({status:'ok'});
  }
  async login(request){
    await this.throttle(request,'login',80,60000);
    const input=await body(request);
    if(!emailValid(input.email)||!passwordValid(input.password))invalid('Valid email and password required');
    const email=input.email.trim().toLowerCase();
    await this.throttle(request,'login-email',8,60000,email);
    let user=this.one('SELECT * FROM users WHERE email=?',email);
    // Administrator is provisioned only from secret configuration, never from signup input.
    if(email===this.env.ADMIN_EMAIL?.toLowerCase()&&typeof this.env.ADMIN_PASSWORD==='string'&&this.env.ADMIN_PASSWORD.length>=12){
      if(!(await verifyPassword(input.password,await hashPassword(this.env.ADMIN_PASSWORD))))throw new HttpError(401,'Invalid email or password');
      if(!user){
        const id=crypto.randomUUID(),password=await hashPassword(this.env.ADMIN_PASSWORD);
        this.sql.exec("INSERT OR IGNORE INTO users(id,email,name,password,role) VALUES(?,?,?,?, 'admin')",id,email,'Match administrator',password);
        user=this.one('SELECT * FROM users WHERE email=?',email);
      }
      if(user.role!=='admin')throw new HttpError(403,'Admin email is already assigned');
      return this.issue(user);
    }
    // Always perform a password derivation for missing users to reduce timing differences.
    const valid=await verifyPassword(input.password,user?.password||('00000000000000000000000000000000:'+ '0'.repeat(64)));
    if(!user||user.role!=='fan'||!valid)throw new HttpError(401,'Invalid email or password');
    return this.issue(user,200,user.password);
  }
  async predict(request){
    const user=await this.currentUser(request),input=await body(request);
    if(!BUCKETS.includes(input.bucket)||![1,2].includes(input.innings)||!Number.isInteger(input.over)||input.over<1||input.over>MAX_OVERS)invalid('innings (1 or 2), over (1–5) and bucket (0-5, 6-10, 11+) are required');
    const target=this.current().predictionTarget;
    const cycle=input.cycle??target.cycle;
    if(!Number.isInteger(cycle)||cycle<1)invalid('cycle must be a positive integer');
    if(cycle!==target.cycle||input.innings!==target.innings||input.over!==target.over)throw new HttpError(409,'That over is locked or is not the next prediction window');
    const values=[cycle,input.innings,input.over,user.id];
    if(this.one('SELECT user_id FROM predictions WHERE cycle=? AND innings=? AND over_no=? AND user_id=?',...values))throw new HttpError(409,'One prediction per fan per over');
    this.ctx.storage.transactionSync(()=>{
      this.sql.exec('INSERT INTO predictions(cycle,innings,over_no,user_id,bucket) VALUES(?,?,?,?,?)',...values,input.bucket);
      this.sql.exec('INSERT INTO rankings(user_id,predictions) VALUES(?,1) ON CONFLICT(user_id) DO UPDATE SET predictions=predictions+1',user.id);
    });
    this.broadcast({type:'leaderboard',leaderboard:this.leaderboard()});
    return json({prediction:{cycle,innings:input.innings,over:input.over,bucket:input.bucket,status:'pending'}},201);
  }
  chatHistory(){
    return this.rows('SELECT id,user_id AS userId,name,text,created_at AS createdAt FROM chat ORDER BY id DESC LIMIT 60').reverse()
      .map(message=>({...message,demo:isDemoFan(message.userId)}));
  }
  async postChat(request){
    const user=await this.currentUser(request),input=await body(request);
    if(typeof input.text!=='string'||!input.text.trim()||input.text.trim().length>300)invalid('Enter a message of 1–300 characters');
    const text=input.text.trim();
    const count=()=>this.one('SELECT COUNT(*) AS n FROM chat WHERE user_id=? AND created_at>?',user.id,Date.now()-10000).n;
    if(count()>=5)throw new HttpError(429,'Slow down. Five messages per ten seconds.');
    const moderation=await this.ai.moderate(text);
    if(!moderation.allowed)throw new HttpError(422,'Message blocked by moderation. Keep the chat respectful.');
    if(count()>=5)throw new HttpError(429,'Slow down. Five messages per ten seconds.');
    const createdAt=Date.now();
    const row=this.one('INSERT INTO chat(user_id,name,text,created_at) VALUES(?,?,?,?) RETURNING id',user.id,user.name,text,createdAt);
    const message={id:row.id,userId:user.id,name:user.name,text,createdAt};
    this.broadcast({type:'chat',message});
    return json({message,moderation:moderation.source},201);
  }
  async ask(request){
    await this.throttle(request,'ask',30,60000);
    const input=await body(request);
    if(typeof input.question!=='string'||!input.question.trim()||input.question.length>400)invalid('Enter a question of 1–400 characters');
    const match=this.current();
    const available=facts(match,this.last,this.leaderboard());
    const answer=await this.ai.answer(input.question.trim(),available);
    return json({...answer,seq:match.lastSeq});
  }
  async simulate(request){
    const user=await this.currentUser(request);
    if(user.role!=='admin')throw new HttpError(403,'Admin role required');
    const input=request.body?await body(request):{};
    if(input.outcome!==undefined&&!Object.hasOwn(OUTCOMES,input.outcome))invalid('Unknown delivery outcome');
    if(Date.now()-this.lastManual<1000)throw new HttpError(429,'Wait a second between manual deliveries');
    this.lastManual=Date.now();
    return json({ball:this.advance(input.outcome)});
  }
  async adminStatus(request){
    const user=await this.currentUser(request);
    if(user.role!=='admin')throw new HttpError(403,'Admin role required');
    const fans=this.one("SELECT COUNT(*) AS total,COALESCE(SUM(email_verified),0) AS verified FROM users WHERE role='fan'");
    const usage=this.ctx.storage.kv.get('ai-budget')||{};
    const day=new Date().toISOString().slice(0,10);
    return json({
      connectedClients:this.ctx.getWebSockets().length,
      registeredFans:fans.total,
      verifiedFans:fans.verified,
      lastSeq:this.state.seq,
      ballIntervalMs:this.interval,
      aiCallsToday:usage.day===day?usage.count:0,
      aiDailyLimit:Math.max(0,Math.min(500,Number(this.env.AI_DAILY_LIMIT)||120)),
    });
  }
  async fetch(request){
    const url=new URL(request.url),path=url.pathname,method=request.method;
    try{
      if(method==='OPTIONS')return new Response(null,{status:204,headers:API_HEADERS});
      if(path==='/ws')return this.websocket(request,url);
      if(method==='GET'&&path==='/api/push/key')return json({publicKey:this.vapid?.publicKey??null});
      if(method==='POST'&&path==='/api/push/subscribe')return await this.managePush(request,true);
      if(method==='POST'&&path==='/api/push/unsubscribe')return await this.managePush(request,false);
      if(method==='GET'&&path==='/api/matches')return json({matches:[this.current()]});
      if(method==='GET'&&path==='/api/matches/demo/results')return json({matches:this.rows('SELECT result FROM match_results ORDER BY cycle DESC LIMIT 15').map(row=>JSON.parse(row.result))});
      if(method==='POST'&&path==='/api/auth/signup')return await this.signup(request);
      if(method==='POST'&&path==='/api/auth/login')return await this.login(request);
      if(method==='POST'&&path==='/api/auth/otp/request')return await this.requestCode(request);
      if(method==='POST'&&path==='/api/auth/reset')return await this.resetPassword(request);
      if(method==='GET'&&path==='/api/auth/me')return json({user:publicUser(await this.currentUser(request))});
      if(method==='GET'&&path==='/api/admin/status')return await this.adminStatus(request);
      if(method==='POST'&&path==='/api/auth/logout'){
        await this.currentUser(request);
        const token=request.headers.get('Authorization').slice(7);
        this.sql.exec('DELETE FROM sessions WHERE hash=?',await digest(token));
        return json({ok:true});
      }
      const route=/^\/api\/matches\/demo(?:\/(balls|scorecard|predictions|leaderboard|chat|ask|simulate))?$/.exec(path);
      if(route){
        const key=route[1];
        if(method==='GET'&&(!key||key==='scorecard'))return json({match:this.current()});
        if(method==='GET'&&key==='balls')return this.balls(url);
        if(method==='GET'&&key==='leaderboard')return json({leaderboard:this.leaderboard()});
        if(method==='GET'&&key==='chat')return json({messages:this.chatHistory()});
        if(method==='GET'&&key==='predictions'){
          const user=await this.currentUser(request);
          return json({predictions:this.rows('SELECT cycle,innings,over_no AS over,bucket,points,status FROM predictions WHERE user_id=? ORDER BY cycle DESC,innings DESC,over_no DESC LIMIT 50',user.id)});
        }
        if(method==='POST'&&key==='predictions')return await this.predict(request);
        if(method==='POST'&&key==='chat')return await this.postChat(request);
        if(method==='POST'&&key==='ask')return await this.ask(request);
        if(method==='POST'&&key==='simulate')return await this.simulate(request);
      }
      return fail(404,'Endpoint or match not found');
    }catch(error){
      if(error instanceof HttpError)return fail(error.status,error.message);
      console.error('Match request failed',method,path,error instanceof Error?error.name:'unknown');
      return fail(500,'Something went wrong. Try again.');
    }
  }
}
