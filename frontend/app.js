"use strict";

const $ = id => document.getElementById(id);
const BASE = "/api/matches/demo";
const CACHE_KEY = "krikbuzz-score-v1";
const SESSION_KEY = "krikbuzz-session-v1";
const state = {
  match: null, balls: new Map(), lastSeq: 0, chat: new Map(),
  leaderboard: [], summaries: new Map(), filter: "all",
  socket: null, retry: null, matchRetry: null, attempt: 0, loading: false,
  account: readStored(sessionStorage, SESSION_KEY), authMode: "login",
  predictionKey: "", predictions: new Set(), submittingPrediction: false,
  connection: "connecting", frame: null, pendingPulse: false, hasConnected: false, replayStats: null, catchup: null, catchupTimer: null, asking: false, matchFilter: "live", view: "live", predictionHistory: [], otp: null, otpBusy: false, authBusy: false
};

function readStored(storage, key) {
  try { return JSON.parse(storage.getItem(key)); } catch { return null; }
}
function writeStored(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(value)); } catch { /* Storage is optional. */ }
}
function setTheme(mode) {
  document.documentElement.dataset.theme = mode;
  const dark = mode === "dark";
  $("theme-button").setAttribute("aria-pressed",String(dark));
  $("theme-button").title = dark ? "Switch to light mode" : "Switch to dark mode";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#101D18" : "#0B5D3B";
}
const storedTheme = readStored(localStorage,"krikbuzz-theme-v1");
setTheme(storedTheme === "dark" ? "dark" : "light");
$("theme-button").addEventListener("click",() => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(next);
  writeStored(localStorage,"krikbuzz-theme-v1",next);
});
function el(tag, className = "", content = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== "") node.textContent = String(content);
  return node;
}
function feedback(id, message, error = false) {
  const node = $(id);
  node.textContent = message;
  node.classList.toggle("error", error);
}
async function request(path, options = {}) {
  const headers = { Accept: "application/json" };
  if (options.body) headers["Content-Type"] = "application/json";
  if (options.auth && state.account?.token) headers.Authorization = "Bearer " + state.account.token;
  const response = await fetch(path, {
    method: options.method || "GET", headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: "no-store"
  });
  let data;
  try { data = await response.json(); } catch { throw new Error("The server returned an invalid response."); }
  if (!response.ok) {
    const detail = typeof data.error === "string" ? data.error : data.error?.message || data.message;
    const error = new Error(detail || "Request failed. Please try again.");
    error.status = response.status;
    throw error;
  }
  return data;
}
function readableError(error) {
  return error instanceof TypeError ? "Connection unavailable. Please try again." : error.message;
}
function teamName(team) {
  if (!team) return "—";
  if (typeof team === "object") return team.name || team.short || "—";
  const known = [state.match?.teamA, state.match?.teamB].find(item => item?.short === team || item?.name === team);
  return known?.name || team;
}
function countryFlag(team) {
  const name = teamName(team).toLowerCase();
  if (name === "india" || name === "ind") return "/flag-india.png";
  if (name === "australia" || name === "aus") return "/flag-australia.png";
  return "";
}
function updateFlag(node, team) {
  const source = countryFlag(team);
  node.hidden = !source;
  if (source && node.getAttribute("src") !== source) node.src = source;
}
function teamIdentity(team) {
  const label = el("span", "team-identity");
  const source = countryFlag(team);
  if (source) {
    const flag = el("img","team-flag");
    flag.src = source;
    flag.alt = "";
    flag.width = 43;
    flag.height = 27;
    label.append(flag);
  }
  label.append(el("span","",teamName(team)));
  return label;
}
function scoreValue(value) {
  return value === null || value === undefined ? "—" : String(value);
}
function rate(value) {
  return value == null || !Number.isFinite(Number(value)) ? "—" : Number(value).toFixed(2);
}
function oversValue(match) {
  const balls = Number(match?.legalBalls);
  return match?.overs ?? (Number.isInteger(balls) ? Math.floor(balls / 6) + "." + balls % 6 : "—");
}
function refreshTabTitle() {
  const match = state.match;
  const label = state.connection === "live" ? "LIVE" : state.connection === "offline" ? "OFFLINE" : state.connection === "error" ? "UNAVAILABLE" : "SYNCING";
  document.title = match ? match.battingTeam + " " + match.runs + "/" + match.wickets + " (" + oversValue(match) + " ov) · " + label + " | Krikbuzz Live" : label + " | Krikbuzz Live";
}
function updateConnectionDetail() {
  const stats = state.catchup;
  if (state.connection === "live" && stats) {
    $("connection-detail").textContent = stats.runs + " runs · " + stats.wickets + (stats.wickets === 1 ? " wicket" : " wickets");
  } else {
    $("connection-detail").textContent = state.match ? (state.connection === "live" ? "Updated at " : "Saved at ") + oversValue(state.match) + " ov" : "Waiting for match data";
  }
}
function displayConnection(kind, label) {
  state.connection = kind;
  if (kind !== "live") {
    state.catchup = null;
    clearTimeout(state.catchupTimer);
  }
  $("connection").dataset.state = kind;
  $("connection-text").textContent = label;
  $("commentary-state").textContent = kind === "live" ? "Real-time" : kind === "offline" ? "Cached" : "Connecting";
  $("brand-status").textContent = kind === "live" ? "LIVE" : kind === "offline" ? "OFFLINE" : "SYNCING";
  $("brand-status").classList.toggle("inactive", kind !== "live");
  updateConnectionDetail();
  refreshTabTitle();
  $("commentary-status").classList.toggle("disconnected", kind !== "live");
  renderMatchStatus();
  if (state.view === "matches" && state.matchFilter === "live") renderMatchList();
}
function markOffline() {
  displayConnection("offline", state.match ? "Offline · cached score" : "Offline · retrying");
  if (!state.match) $("match-context").textContent = "Match unavailable. Retrying connection…";
  renderPrediction();
}
function applyMatch(match, deferred = false) {
  if (!match || !Number.isFinite(Number(match.lastSeq))) return;
  if (state.match && Number(match.lastSeq) < Number(state.match.lastSeq)) return;
  state.match = match;
  if (match.inningsSummary) storeSummary(match.inningsSummary);
  if (!deferred) {
    renderMatch();
    renderAdminStatus();
  }
}
function renderMatchStatus() {
  const match = state.match;
  const isLive = match?.status === "live" && !match.result && state.connection === "live";
  let label = "CONNECTING";
  if (state.connection === "offline") label = "OFFLINE";
  else if (isLive) label = "MATCH LIVE";
  else if (match?.result) label = "MATCH COMPLETE";
  $("match-status").classList.toggle("inactive", !isLive);
  $("match-status").lastChild.textContent = " " + label;
}
function renderMatch() {
  const match = state.match;
  if (!match) return;
  const batting = teamName(match.battingTeam);
  renderMatchStatus();
  $("match-title").textContent = teamName(match.teamA) + " v " + teamName(match.teamB);
  $("match-meta").textContent = (match.format || "CRICKET") + " · DEMO";
  $("innings").textContent = match.inningsEnded ? "INNINGS COMPLETE" : "BATTING · " + (match.innings === 1 ? "1ST" : "2ND") + " INN";
  $("opponent-team").textContent = teamName(match.bowlingTeam);
  updateFlag($("opponent-flag"),match.bowlingTeam);
  $("opponent-score").textContent = match.firstInnings ? match.firstInnings.runs + "/" + match.firstInnings.wickets + " (" + match.firstInnings.overs + " ov)" : "Yet to bat";
  $("scorecard-innings").textContent = batting + " innings";
  $("batting-team").textContent = batting;
  updateFlag($("batting-flag"),match.battingTeam);
  $("score-number").replaceChildren(document.createTextNode(scoreValue(match.runs)), el("span", "", "/" + scoreValue(match.wickets)));
  $("overs").textContent = "(" + oversValue(match) + " ov)";
  $("run-rate").textContent = rate(match.runRate);
  const remaining = Math.max(0, (match.maxOvers || 5) * 6 - Number(match.legalBalls || 0));
  $("required-rate").textContent = match.target && remaining && !match.inningsEnded ? rate(Math.max(0, match.target - match.runs) * 6 / remaining) : "—";
  $("required-rate").dataset.required = String(!!match.target && !match.inningsEnded);
  $("extras-total").textContent = scoreValue(match.extras);
  $("ask-context").textContent = "Up to " + oversValue(match) + " ov";
  updateConnectionDetail();
  refreshTabTitle();
  let context = batting + " batting";
  if (match.inningsEnded && !match.result) context = batting + " innings complete";
  if (match.result) context = typeof match.result === "string" ? match.result : match.result.message || match.result.winner || "Match complete";
  else if (!match.inningsEnded && Number(match.target) > 0) {
    const needed = Math.max(0, Number(match.target) - Number(match.runs));
    context = batting + " need " + needed + " runs from " + Math.max(0, (match.maxOvers || 5) * 6 - Number(match.legalBalls || 0)) + " balls";
  } else if (!match.inningsEnded && match.bowler) context = (typeof match.bowler === "string" ? match.bowler : match.bowler.name) + " bowling";
  $("match-context").textContent = context;
  $("score-announcement").textContent = batting + " " + match.runs + " for " + match.wickets + ", " + oversValue(match) + " overs";
  const rows = (Array.isArray(match.batters) ? match.batters : []).map(batter => {
    const row = el("tr"), name = el("td", "", batter.name || "—");
    if (batter.out) name.append(el("small", "batter-state", "Out"));
    else if (batter.striker) name.append(el("small", "batter-state", "On strike"));
    row.append(name);
    [batter.runs, batter.balls, batter.fours, batter.sixes, batter.balls ? rate(batter.runs / batter.balls * 100) : "—"].forEach(value => row.append(el("td", "", scoreValue(value))));
    return row;
  });
  if (!rows.length) {
    const row = el("tr"); const cell = el("td", "", "Waiting for batting data…"); cell.colSpan = 6; row.append(cell); rows.push(row);
  }
  $("batters").replaceChildren(...rows);
  const bowlerName = typeof match.bowler === "string" ? match.bowler : match.bowler?.name;
  $("bowler").textContent = "Bowler · " + (bowlerName || "—");
  const activeBatters = (match.batters || []).filter(batter => !batter.out).map(batter => {
    const row = el("div", "compact-row");
    row.append(el("span", "", batter.name + (batter.striker ? "*" : "")), el("strong", "", batter.runs + " (" + batter.balls + ") · " + (batter.balls ? rate(batter.runs / batter.balls * 100) : "—")));
    return row;
  });
  $("compact-batters").replaceChildren(...activeBatters);
  $("compact-bowler").replaceChildren(el("span", "", "BOWLER"), el("strong", "", bowlerName || "—"));
  if (state.view === "matches" && state.matchFilter === "live") renderMatchList();
  $("first-innings").hidden = !match.firstInnings;
  if (match.firstInnings) {
    const first = match.firstInnings;
    $("first-innings").textContent = "First innings · " + teamName(first.team) + " " + first.runs + "/" + first.wickets + " (" + first.overs + " overs)";
  }
  renderSummary();
  renderPrediction();
  renderRecent();
}
function getBallLabel(ball) {
  if (ball.wicket) return "W";
  if (ball.extra && ball.extra !== "none") return ((ball.extra === "wide" || ball.extra === "wd") ? "Wd" : (ball.extra === "no-ball" || ball.extra === "noball" || ball.extra === "nb") ? "Nb" : String(ball.extra).slice(0, 2)) + (ball.runs > 1 ? ball.runs : "");
  return ball.runs === 0 ? "•" : String(ball.runs);
}
function ballType(ball) {
  if (ball.wicket) return "wicket";
  if (ball.batterRuns === 4 || ball.batterRuns === 6) return "boundary";
  if (ball.extra && ball.extra !== "none") return "extra";
  if (!ball.runs) return "dot";
  return "";
}
function ballDescription(ball) {
  if (ball.wicket) return "Wicket";
  if (ball.extra && ball.extra !== "none") return String(ball.extra) + ", " + ball.runs + " run" + (ball.runs === 1 ? "" : "s");
  if (!ball.runs) return "Dot ball";
  return ball.runs + " run" + (ball.runs === 1 ? "" : "s");
}
function chip(ball) {
  const marker = el("span", "ball-chip " + ballType(ball), getBallLabel(ball));
  marker.setAttribute("aria-label", ballDescription(ball));
  marker.title = ballDescription(ball);
  return marker;
}
function sortedBalls() {
  return [...state.balls.values()].sort((a, b) => Number(b.seq) - Number(a.seq));
}
function rememberBall(ball) {
  if (!ball || !Number.isFinite(Number(ball.seq))) return;
  const seq = Number(ball.seq);
  state.balls.set(seq, ball);
  state.lastSeq = Math.max(state.lastSeq, seq);
  if (ball.scoreboard && (!state.match || Number(ball.scoreboard.lastSeq) > Number(state.match.lastSeq))) applyMatch(ball.scoreboard, true);
  while (state.balls.size > 90) state.balls.delete(Math.min(...state.balls.keys()));
}
function renderRecent() {
  const match = state.match;
  if (!match) return;
  const recent = sortedBalls().filter(ball => ball.cycle === match.cycle && ball.innings === match.innings);
  const current = match.currentOver || Math.floor(match.legalBalls / 6) + 1;
  const currentBalls = recent.filter(ball => ball.over === current).reverse();
  const lastBalls = recent.filter(ball => ball.over === current - 1).reverse();
  $("over-title").textContent = "Over " + current;
  $("over-runs").textContent = currentBalls.reduce((total, ball) => total + ball.runs, 0) + " runs so far";
  const placeholders = Array.from({length:Math.max(0, 6 - currentBalls.filter(ball => ball.legal).length)}, () => el("span", "ball-chip placeholder", "–"));
  $("over-balls").replaceChildren(...currentBalls.map(chip), ...placeholders);
  $("last-over-label").textContent = current > 1 ? "Last over (" + (current - 1) + ")" : "Last over";
  $("last-over-balls").replaceChildren(...(lastBalls.length ? lastBalls.map(chip) : [el("span", "muted", "—")]));
  const groups = new Map();
  recent.forEach(ball => { if (!groups.has(ball.over)) groups.set(ball.over, []); groups.get(ball.over).push(ball); });
  const rows = [...groups.entries()].map(([over, balls]) => {
    const row = el("div", "over-row"), chips = el("div", "over-balls");
    row.append(el("strong", "", "Over " + over + " · " + balls.reduce((sum, ball) => sum + ball.runs, 0) + " runs"));
    chips.append(...balls.reverse().map(chip));
    row.append(chips);
    return row;
  });
  $("overs-list").replaceChildren(...(rows.length ? rows : [el("p", "empty", "Waiting for deliveries…")]));
  renderAdminEvents();
}
function renderCommentary() {
  const all = sortedBalls();
  const filtered = state.filter === "highlights" ? all.filter(ball => ball.wicket || ball.batterRuns === 4 || ball.batterRuns === 6) : all;
  $("feed-count").textContent = filtered.length ? filtered.length + " recent" : "";
  const items = filtered.slice(0, 40).map(ball => {
    const article = el("article", "delivery");
    const marker = el("div", "delivery-marker");
    marker.append(el("time", "", String(ball.over - 1) + "." + String(ball.ball)), chip(ball));
    const content = el("div");
    const title = ball.wicket ? "Wicket" : ball.batterRuns === 6 ? "Six" : ball.batterRuns === 4 ? "Four" : ballDescription(ball);
    content.append(el("h3", "", title), el("p", "", ball.commentary || [ball.bowler, ball.batter].filter(Boolean).join(" to ")));
    if (ball === filtered[0] && ball.commentarySource === "gemini") content.append(el("small", "delivery-source", "AI-assisted commentary"));
    article.append(marker, content);
    return article;
  });
  if (!items.length) items.push(el("p", "empty", state.filter === "highlights" ? "No wickets or boundaries in recent deliveries." : "Waiting for the first delivery…"));
  $("commentary-list").replaceChildren(...items);
}
function storeSummary(summary) {
  if (summary && Array.isArray(summary.highlights)) {
    state.summaries.set(summary.cycle + ":" + summary.innings, summary);
    while (state.summaries.size > 6) state.summaries.delete(state.summaries.keys().next().value);
  }
}
function renderSummary() {
  const summaries = [...state.summaries.values()].filter(summary => state.match?.cycle === summary.cycle);
  const summary = summaries.at(-1);
  $("highlights").hidden = !summary?.highlights?.length;
  $("open-summary").hidden = !summary?.highlights?.length;
  if (!summary) return;
  $("summary-list").replaceChildren(...summary.highlights.map(item => el("li", "", item)));
  $("summary-dialog-list").replaceChildren(...summary.highlights.map(item => el("li","",item)));
  $("summary-innings-label").textContent = (summary.innings === 1 ? "1ST" : "2ND") + " INNINGS SUMMARY";
  const match = state.match;
  const final = summary.innings === 1 && match.firstInnings ? match.firstInnings : summary.innings === match.innings && match.inningsEnded ? {team:match.battingTeam,runs:match.runs,wickets:match.wickets,overs:match.overs,topBatter:(match.batters || []).reduce((best,batter) => !best || batter.runs > best.runs ? batter : best,null)} : null;
  $("summary-title").textContent = final ? teamName(final.team) : "Innings summary";
  $("summary-score").textContent = final ? final.runs + "/" + final.wickets + " (" + final.overs + " ov)" : "Final innings";
  $("summary-subtitle").textContent = final?.topBatter ? "Top batter · " + final.topBatter.name + " " + final.topBatter.runs + " (" + final.topBatter.balls + ")" : "";
  $("summary-source").textContent = summary.source ? "Source · " + summary.source : "";
}
$("open-summary").addEventListener("click",() => $("summary-dialog").showModal());
$("close-summary").addEventListener("click",() => $("summary-dialog").close());
$("summary-live").addEventListener("click",() => { $("summary-dialog").close(); goToView("live"); });
function persistScore() {
  if (state.match) writeStored(localStorage, CACHE_KEY, { match: state.match, balls: sortedBalls().slice(0, 40), lastSeq: state.lastSeq, summaries: [...state.summaries.values()] });
}
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
$("score-number").addEventListener("animationend",() => $("score-number").classList.remove("score-updated"));
function renderScoreFrame() {
  renderMatch();
  renderAdminStatus();
  renderCommentary();
  persistScore();
  if (state.pendingPulse) {
    state.pendingPulse = false;
    if (!reducedMotion.matches) $("score-number").classList.add("score-updated");
  }
}
function flushScoreFrame() {
  if (state.frame === null) return;
  cancelAnimationFrame(state.frame);
  state.frame = null;
  renderScoreFrame();
}
function scheduleScoreFrame() {
  if (state.frame === null) state.frame = requestAnimationFrame(flushScoreFrame);
}
function finishReplay() {
  state.hasConnected = true;
  state.catchup = state.replayStats?.balls ? state.replayStats : null;
  state.replayStats = null;
  if (state.catchup) {
    const count = state.catchup.balls;
    displayConnection("live", "Caught up · " + count + " missed " + (count === 1 ? "ball" : "balls"));
    clearTimeout(state.catchupTimer);
    state.catchupTimer = setTimeout(() => {
      state.catchup = null;
      if (state.connection === "live") displayConnection("live", "Live connection");
    }, 9000);
  } else displayConnection("live", "Live connection");
  flushScoreFrame();
}
function socketUrl() {
  const url = new URL("/ws", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("matchId", "demo");
  url.searchParams.set("since", String(state.lastSeq));
  return url;
}
function queueRetry() {
  if (state.retry) return;
  state.retry = setTimeout(() => {
    state.retry = null;
    if (navigator.onLine) connect();
    else queueRetry();
  }, Math.min(15000, 1200 * 2 ** Math.min(4, state.attempt++)));
}
function connect() {
  if (!navigator.onLine) { markOffline(); queueRetry(); return; }
  if (state.socket && state.socket.readyState <= WebSocket.OPEN) return;
  if (state.hasConnected && !state.replayStats) state.replayStats = {balls:0,runs:0,wickets:0};
  displayConnection("connecting", state.match ? "Reconnecting…" : "Connecting…");
  const socket = new WebSocket(socketUrl());
  state.socket = socket;
  socket.addEventListener("open", () => {
    if (state.socket !== socket) return;
    state.attempt = 0;
    displayConnection("connecting", "Catching up…");
  });
  socket.addEventListener("message", event => {
    if (state.socket !== socket) return;
    try {
      const message = JSON.parse(event.data);
      if (message.type === "ball") {
        if (Number(message.seq) <= state.lastSeq) return;
        if (Number(message.seq) !== state.lastSeq + 1) { socket.close(1000,"Replay required"); return; }
        rememberBall(message);
        if (state.connection === "live") state.pendingPulse = true;
        if (state.replayStats) {
          state.replayStats.balls++;
          state.replayStats.runs += Number(message.runs) || 0;
          if (message.wicket) state.replayStats.wickets++;
        }
        scheduleScoreFrame();
      } else if (message.type === "ready") {
        finishReplay();
        renderPrediction();
        refreshCommunity();
        refreshPredictions();
      } else if (message.type === "chat" && message.message) {
        addChat(message.message); renderChat();
      } else if (message.type === "leaderboard") {
        state.leaderboard = message.leaderboard || []; renderLeaderboard(); refreshPredictions();
      } else if (message.type === "summary") {
        storeSummary(message.summary); scheduleScoreFrame();
      }
    } catch { /* Ignore malformed messages; retry after disconnect. */ }
  });
  socket.addEventListener("close", () => {
    if (state.socket !== socket) return;
    state.socket = null;
    flushScoreFrame();
    markOffline();
    queueRetry();
  });
  socket.addEventListener("error", () => {
    if (state.socket !== socket) return;
    socket.close();
  });
}
async function loadMatch() {
  if (state.loading) return;
  state.loading = true;
  try {
    const data = await request("/api/matches");
    const match = data.matches?.find(item => item.id === "demo") || data.matches?.[0];
    if (!match) throw new Error("No match is available yet.");
    // Restore correctly when a demo server starts a new sequence after a restart.
    if (state.match && Number(match.lastSeq) < Number(state.match.lastSeq)) {
      state.match = null; state.balls.clear(); state.lastSeq = 0; state.summaries.clear(); state.hasConnected = false; state.replayStats = null;
    }
    const resuming = !!state.match && state.lastSeq > 0;
    applyMatch(match);
    if (!resuming) {
      // A first-time visitor sees recent balls; a returning fan's exact cursor
      // is preserved so the WebSocket can stream every missed delivery.
      const historySince = Math.max(0, Number(match.lastSeq) - 40);
      state.lastSeq = historySince;
      const history = await request(BASE + "/balls?since=" + historySince);
      (history.balls || []).sort((a, b) => a.seq - b.seq).forEach(ball => {
        if (Number(ball.seq) === state.lastSeq + 1) rememberBall(ball);
      });
    }
    storeSummary(match.inningsSummary);
    renderScoreFrame();
    clearTimeout(state.matchRetry);
    state.matchRetry = null;
    connect();
  } catch {
    markOffline();
    if (navigator.onLine && !state.match) displayConnection("error", "Server unavailable · retrying");
    if (state.match) {
      connect();
      if (navigator.onLine && !state.matchRetry) state.matchRetry = setTimeout(() => {
        state.matchRetry = null;
        loadMatch();
      }, 3000);
    }
    else {
      clearTimeout(state.retry);
      state.retry = setTimeout(() => { state.retry = null; loadMatch(); }, 3000);
    }
  } finally { state.loading = false; }
}
function getPredictionKey(target) {
  return target ? [target.cycle, target.innings, target.over].join(":") : "";
}
function renderPrediction() {
  const target = state.match?.predictionTarget;
  const key = getPredictionKey(target);
  if (key !== state.predictionKey) {
    state.predictionKey = key;
    $("prediction-form").reset();
    feedback("prediction-feedback", "");
  }
  const active = state.match?.status === "live" && !!target && state.connection === "live";
  const already = state.predictions.has(key);
  $("prediction-target").textContent = target ? "Innings " + target.innings + " · Over " + target.over : "No open prediction";
  $("prediction-question").textContent = target ? "Runs in over " + target.over + "?" : "How many runs will be scored?";
  if (already) {
    const previous = state.predictionHistory.find(item => getPredictionKey(item) === key);
    const radio = Array.from($("prediction-options").querySelectorAll("input")).find(input => input.value === previous?.bucket);
    if (radio) radio.checked = true;
  }
  let windowText = "Closed";
  if (active) {
    const ballsLeft = target.innings === state.match.innings
      ? Math.max(0, (target.over - 1) * 6 - Number(state.match.legalBalls || 0))
      : 0;
    windowText = already ? "Locked in" : ballsLeft > 0 ? "Closes in " + ballsLeft + " ball" + (ballsLeft === 1 ? "" : "s") : "Open";
  } else if (target && state.connection !== "live") windowText = "Reconnecting";
  $("prediction-window").textContent = windowText;
  $("prediction-options").disabled = !active || already || state.submittingPrediction;
  $("prediction-submit").disabled = !active || already || state.submittingPrediction;
  $("prediction-submit").textContent = already ? "Prediction locked ✓" : !state.account ? "Sign in to predict" : "Lock prediction →";
}
function initials(name) {
  return String(name || "?").trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join("") || "?";
}
function renderLeaderboard() {
  const rows = state.leaderboard.map((item, index) => {
    const own = item.userId === state.account?.user?.id;
    const row = el("div", "rank-row" + (own ? " own" : ""));
    const name = el("div", "rank-name", item.name || "Fan");
    if (own) name.append(el("small", "", "YOU"));
    const rank = el("span", "rank-num", index + 1);
    rank.setAttribute("aria-label", "Rank " + (index + 1));
    row.append(rank, name, el("span", "rank-picks", item.predictions || 0), el("span", "rank-points", item.points || 0));
    return row;
  });
  if (!rows.length) rows.push(el("p", "empty", "No points yet. Predict the next over."));
  $("leaderboard-list").replaceChildren(...rows);
}
function renderPredictionHistory() {
  const rows = state.predictionHistory.map(item => {
    const row = el("div", "history-row"), detail = el("div");
    detail.append(el("strong", "", "Over " + item.over + " · Picked " + item.bucket), el("p", "", "Innings " + item.innings + " · Match " + item.cycle));
    const badge = item.status === "settled" ? el("span", "tag " + (item.points === 10 ? "positive" : item.points === 3 ? "near" : ""), (item.points > 0 ? "+" : "") + item.points + " pts") : el("span", "tag", item.status === "cancelled" ? "Cancelled" : "Waiting");
    row.append(detail,badge);
    return row;
  });
  const total = state.leaderboard.find(item => item.userId === state.account?.user?.id)?.points ?? state.predictionHistory.reduce((sum,item) => sum + Number(item.points || 0),0);
  $("my-points").textContent = state.account ? total + " pts" : "— pts";
  $("prediction-history-list").replaceChildren(...(rows.length ? rows : [el("p","empty",state.account ? "No predictions yet." : "Log in to view your predictions.")]));
}
function addChat(message) {
  if (!message?.id) return;
  state.chat.set(message.id, message);
  if (state.chat.size > 100) state.chat.delete(state.chat.keys().next().value);
}
function renderChat() {
  const list = $("chat-list");
  const follow = list.scrollHeight - list.scrollTop - list.clientHeight < 70;
  const rows = [...state.chat.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).map(message => {
    const own = message.userId === state.account?.user?.id;
    const row = el("article", "chat-message" + (own ? " own" : "") + (message.demo ? " demo" : ""));
    const content = el("div"), heading = el("h3", "", own ? "You" : message.name || "Fan");
    if (message.demo) heading.append(el("span", "demo-fan-label", "Demo fan"));
    const date = new Date(message.createdAt);
    if (Number.isFinite(date.valueOf())) {
      const time = el("time", "", date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
      time.dateTime = date.toISOString(); heading.append(time);
    }
    content.append(heading, el("p", "", message.text));
    row.append(content);
    return row;
  });
  if (!rows.length) rows.push(el("p", "empty", "No messages yet."));
  list.replaceChildren(...rows);
  if (follow) list.scrollTop = list.scrollHeight;
}
async function refreshCommunity() {
  const results = await Promise.allSettled([request(BASE + "/leaderboard"), request(BASE + "/chat")]);
  if (results[0].status === "fulfilled") {
    state.leaderboard = results[0].value.leaderboard || []; renderLeaderboard();
  } else if (!state.leaderboard.length) $("leaderboard-list").replaceChildren(el("p", "empty", "Rankings temporarily unavailable."));
  if (results[1].status === "fulfilled") {
    (results[1].value.messages || []).forEach(addChat); renderChat();
  } else if (!state.chat.size) $("chat-list").replaceChildren(el("p", "empty", "Chat unavailable. Reconnecting…"));
}
async function refreshPredictions() {
  if (!state.account) return;
  const token = state.account.token;
  try {
    const data = await request(BASE + "/predictions", {auth:true});
    if (state.account?.token !== token) return;
    state.predictionHistory = data.predictions || [];
    state.predictions = new Set(state.predictionHistory.map(getPredictionKey));
    renderPrediction();
    renderPredictionHistory();
  } catch (error) {
    if (error.status === 401 && state.account?.token === token) logout(false);
  }
}
function renderAccount() {
  renderWicketAlerts();
  $("admin-button").hidden = state.account?.user?.role !== "admin";
  $("admin-access-notice").hidden = location.hash !== "#admin" || !state.account || state.account.user?.role === "admin";
  if ($("admin-button").hidden && $("admin-dialog").open) $("admin-dialog").close();
  $("account-button").textContent = state.account ? "Log out" : "Log in";
  renderLeaderboard();
  renderChat();
  renderPredictionHistory();
  $("chat-input").required = !!state.account;
  $("prediction-options").querySelector("input").required = !!state.account;
  $("chat-input").placeholder = state.account ? "Join the conversation…" : "Sign in to chat…";
  $("chat-form").querySelector('button[type="submit"]').textContent = state.account ? "Send" : "Sign in";
  renderPrediction();
}
function resetOtp() {
  state.otp = null;
  $("auth-code").value = "";
  $("send-code").textContent = "Send code";
  $("send-code").disabled = state.otpBusy;
  feedback("otp-feedback","Request a six-digit email code. It expires in 10 minutes.");
}
function setAuthMode(mode) {
  state.authMode = mode;
  const signup = mode === "signup", reset = mode === "reset", verify = signup || reset;
  $("auth-title").textContent = signup ? "Create your account" : reset ? "Reset your password" : "Log in to your account";
  $("auth-intro").textContent = signup ? "Track live cricket and save your predictions." : reset ? "Verify your email to choose a new password." : "Join live predictions, fan chat and match Q&A.";
  $("auth-submit").textContent = signup ? "Create account" : reset ? "Reset password" : "Log in";
  $("name-field").hidden = !signup;
  $("auth-name").required = signup;
  $("otp-field").hidden = !verify;
  $("auth-code").required = verify;
  $("forgot-password").hidden = verify;
  $("password-label").textContent = reset ? "New password" : "Password";
  $("auth-password").autocomplete = verify ? "new-password" : "current-password";
  $("auth-password").minLength = verify ? 8 : 0;
  $("auth-password").value = "";
  $("auth-password").type = "password";
  $("toggle-password").textContent = "Show";
  $("toggle-password").setAttribute("aria-pressed","false");
  $("toggle-password").setAttribute("aria-label","Show password");
  $("auth-switch-label").textContent = signup ? "Already a fan?" : reset ? "Remember your password?" : "New to Krikbuzz?";
  $("auth-switch").textContent = mode === "login" ? "Sign up" : "Log in";
  resetOtp();
  feedback("auth-feedback", "");
}
function openAuth() {
  if ($("auth-dialog").open) return;
  setAuthMode("login");
  $("auth-dialog").showModal();
}
function otpKey() {
  return state.authMode + ":" + $("auth-email").value.trim().toLowerCase();
}
function updateOtp() {
  if (!state.otp || state.otp.key !== otpKey()) return;
  const remaining = Math.max(0, state.otp.expiresAt - Date.now());
  const resend = Math.max(0, Math.ceil((state.otp.resendAt - Date.now()) / 1000));
  $("send-code").disabled = resend > 0 || state.otpBusy || state.authBusy;
  $("send-code").textContent = resend > 0 ? "Resend in " + resend + "s" : "Resend code";
  if (!remaining && !state.otp.expired) {
    state.otp.expired = true;
    feedback("otp-feedback","The email code has expired. Request a new code.",true);
  }
}
function setAuthBusy(value) {
  state.authBusy = value;
  $("auth-submit").disabled = value || state.otpBusy;
  $("close-dialog").disabled = value || state.otpBusy;
  $("auth-switch").disabled = value || state.otpBusy;
  $("forgot-password").disabled = value || state.otpBusy;
  $("send-code").disabled = value || state.otpBusy;
  if (!value) updateOtp();
}
function logout(revoke = true) {
  if (revoke && state.account) request("/api/auth/logout", {method:"POST",auth:true}).catch(()=>{});
  state.account = null;
  state.predictions.clear();
  state.predictionHistory = [];
  feedback("prediction-feedback", "");
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* Optional storage. */ }
  renderAccount();
}
function handleAuthFailure(error, feedbackId) {
  if (error.status === 401) {
    logout();
    feedback(feedbackId, "Session expired. Please sign in again.", true);
    openAuth();
  } else feedback(feedbackId, readableError(error), true);
}
$("account-button").addEventListener("click", () => state.account ? logout() : openAuth());
function renderAdminEvents() {
  const rows = sortedBalls().slice(0,10).map(ball => {
    const row = el("div","admin-event");
    row.append(el("strong","", "#" + ball.seq),chip(ball),el("span","",String(ball.over-1) + "." + ball.ball + " · " + (ball.commentary || ballDescription(ball))));
    return row;
  });
  $("admin-events").replaceChildren(...(rows.length ? rows : [el("p","empty","No recent deliveries.")]));
}
function renderAdminStatus() {
  const match = state.match;
  $("admin-score").textContent = match ? `${match.battingTeam} ${match.runs}/${match.wickets} · ${match.overs} overs` : "Awaiting score";
  $("admin-sequence").textContent = match ? `Match demo · Cycle ${match.cycle} · Innings ${match.innings} · Seq ${match.lastSeq}` : "";
}
async function refreshAdminHealth() {
  const button = $("admin-health-refresh");
  if (button.disabled || state.account?.user?.role !== "admin") return;
  const token = state.account.token;
  button.disabled = true;
  feedback("admin-health-feedback","Loading service health…");
  try {
    const status = await request("/api/admin/status",{auth:true});
    if (state.account?.token !== token || !$("admin-dialog").open) return;
    $("admin-clients").textContent = scoreValue(status.connectedClients);
    $("admin-registered").textContent = scoreValue(status.registeredFans);
    $("admin-verified").textContent = scoreValue(status.verifiedFans);
    $("admin-health-seq").textContent = scoreValue(status.lastSeq);
    $("admin-interval").textContent = status.ballIntervalMs == null ? "—" : (Number(status.ballIntervalMs) / 1000) + "s";
    $("admin-ai").textContent = scoreValue(status.aiCallsToday) + " / " + scoreValue(status.aiDailyLimit);
    feedback("admin-health-feedback","Updated just now");
  } catch(error) {
    if (state.account?.token === token && $("admin-dialog").open) feedback("admin-health-feedback",readableError(error),true);
  } finally {
    button.disabled = false;
  }
}
$("admin-health-refresh").addEventListener("click",refreshAdminHealth);
async function openAdminConsole() {
  try {
    const token = state.account?.token;
    const data = await request("/api/auth/me", {auth:true});
    if (state.account?.token !== token || data.user?.role !== "admin") return;
    renderAdminStatus();
    renderAdminEvents();
    feedback("admin-feedback", "");
    if (!$("admin-dialog").open) $("admin-dialog").showModal();
    refreshAdminHealth();
  } catch (error) { handleAuthFailure(error, "auth-feedback"); }
}
$("admin-button").addEventListener("click", () => {
  if (location.hash === "#admin") openAdminConsole();
  else location.hash = "admin";
});
$("admin-close").addEventListener("click", () => $("admin-dialog").close());
$("admin-form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = $("admin-submit");
  button.disabled = true;
  feedback("admin-feedback", "Adding delivery…");
  try {
    const outcome = $("admin-outcome").value;
    const {ball} = await request(BASE + "/simulate", {method:"POST", auth:true, body:outcome ? {outcome} : {}});
    if (ball?.scoreboard) applyMatch(ball.scoreboard);
    feedback("admin-feedback", `Delivery #${ball.seq} recorded: ${ballDescription(ball)}.`);
  } catch (error) { handleAuthFailure(error, "admin-feedback"); }
  finally { button.disabled = false; }
});
$("close-dialog").addEventListener("click", () => {
  if (!state.authBusy && !state.otpBusy) $("auth-dialog").close();
});
$("auth-dialog").addEventListener("cancel", event => {
  if (state.authBusy || state.otpBusy) event.preventDefault();
});
$("auth-dialog").addEventListener("close", () => {
  $("auth-form").reset();
  resetOtp();
});
$("auth-switch").addEventListener("click", () => setAuthMode(state.authMode === "login" ? "signup" : "login"));
$("forgot-password").addEventListener("click", () => setAuthMode("reset"));
$("toggle-password").addEventListener("click", () => {
  const visible = $("auth-password").type === "text";
  $("auth-password").type = visible ? "password" : "text";
  $("toggle-password").textContent = visible ? "Show" : "Hide";
  $("toggle-password").setAttribute("aria-pressed", String(!visible));
  $("toggle-password").setAttribute("aria-label", visible ? "Show password" : "Hide password");
});
$("auth-email").addEventListener("input", () => {
  if (state.otp && state.otp.key !== otpKey()) resetOtp();
});
$("send-code").addEventListener("click", async () => {
  const email = $("auth-email");
  if (!email.reportValidity() || state.otpBusy || state.authMode === "login") return;
  const key = otpKey(), purpose = state.authMode;
  state.otpBusy = true;
  setAuthBusy(false);
  $("send-code").disabled = true;
  feedback("otp-feedback", "Requesting email code…");
  try {
    await request("/api/auth/otp/request", {method:"POST", body:{email:email.value.trim(),purpose}});
    if (!$("auth-dialog").open || otpKey() !== key) return;
    state.otp = {key, expiresAt: Date.now() + 600000, resendAt: Date.now() + 60000, expired:false};
    $("auth-code").value = "";
    feedback("otp-feedback","If this address is eligible, an email has been sent. Check your inbox and spam folder. Code expires at " + new Date(state.otp.expiresAt).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"}) + ".");
    $("auth-code").focus();
  } catch (error) {
    if ($("auth-dialog").open && otpKey() === key) feedback("otp-feedback",error.status === 503 ? "Email delivery is temporarily unavailable. Try again later." : readableError(error),true);
  } finally {
    state.otpBusy = false;
    setAuthBusy(false);
  }
});
setInterval(updateOtp,1000);
$("auth-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (state.authBusy || state.otpBusy) return;
  const mode = state.authMode;
  if (mode !== "login" && (!state.otp || state.otp.key !== otpKey() || state.otp.expiresAt <= Date.now())) {
    feedback("auth-feedback","Request a new email code before submitting.",true);
    return;
  }
  setAuthBusy(true);
  feedback("auth-feedback", mode === "signup" ? "Creating account…" : mode === "reset" ? "Resetting password…" : "Logging in…");
  const body = { email: $("auth-email").value.trim(), password: $("auth-password").value };
  if (mode === "signup") body.name = $("auth-name").value.trim();
  if (mode !== "login") body.code = $("auth-code").value;
  try {
    const data = await request("/api/auth/" + mode, { method:"POST", body });
    if (mode === "reset") {
      setAuthMode("login");
      feedback("auth-feedback", "Password reset. Log in with your new password.");
      $("auth-password").focus();
    } else {
      state.account = data;
      writeStored(sessionStorage, SESSION_KEY, state.account);
      renderAccount();
      refreshPredictions();
      $("auth-dialog").close();
      if (location.hash === "#admin" && data.user?.role === "admin") openAdminConsole();
    }
  } catch (error) {
    feedback("auth-feedback",readableError(error),true);
  } finally { setAuthBusy(false); }
});
$("prediction-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!state.account) { openAuth(); return; }
  const target = state.match?.predictionTarget;
  const key = getPredictionKey(target);
  const bucket = new FormData(event.currentTarget).get("bucket");
  if (!target || !bucket || state.predictions.has(key)) return;
  state.submittingPrediction = true;
  renderPrediction();
  feedback("prediction-feedback", "Locking your prediction…");
  try {
    await request(BASE + "/predictions", { method: "POST", auth: true, body: { ...target, bucket } });
    state.predictions.add(key);
    refreshPredictions();
    if (state.predictionKey === key) feedback("prediction-feedback", "Submitted " + bucket + " runs. Waiting for the over to complete.");
    refreshCommunity();
  } catch (error) {
    handleAuthFailure(error, "prediction-feedback");
  } finally { state.submittingPrediction = false; renderPrediction(); }
});
$("chat-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!state.account) { openAuth(); return; }
  const input = $("chat-input"), button = event.currentTarget.querySelector('button[type="submit"]');
  const text = input.value.trim();
  if (!text) return;
  button.disabled = true;
  feedback("chat-feedback", "");
  try {
    const data = await request(BASE + "/chat", { method: "POST", auth: true, body: { text } });
    if (data.message && typeof data.message === "object") addChat(data.message);
    renderChat();
    input.value = "";
    input.focus();
  } catch (error) { handleAuthFailure(error, "chat-feedback"); }
  finally { button.disabled = false; }
});
function closeEmojiPicker() {
  $("emoji-picker").hidden = true;
  $("emoji-toggle").setAttribute("aria-expanded", "false");
}
$("emoji-toggle").addEventListener("click", () => {
  const picker = $("emoji-picker");
  picker.hidden = !picker.hidden;
  $("emoji-toggle").setAttribute("aria-expanded", String(!picker.hidden));
});
$("emoji-picker").addEventListener("click", event => {
  const button = event.target.closest("button[data-emoji]");
  if (!button) return;
  const input = $("chat-input"), emoji = button.dataset.emoji;
  const start = input.selectionStart ?? input.value.length, end = input.selectionEnd ?? start;
  if (input.value.length - (end - start) + emoji.length > input.maxLength) return;
  input.setRangeText(emoji, start, end, "end");
  input.focus();
  closeEmojiPicker();
});
$("emoji-picker").addEventListener("keydown", event => {
  if (event.key === "Escape") { closeEmojiPicker(); $("emoji-toggle").focus(); }
});
function promptAsk(question) {
  if (!question.trim() || state.asking) return;
  $("question").value = question;
  $("ask-form").requestSubmit();
}
document.querySelectorAll("[data-question]").forEach(button => button.addEventListener("click", () => promptAsk(button.dataset.question)));
$("ask-form").addEventListener("submit", async event => {
  event.preventDefault();
  const input = $("question"), question = input.value.trim();
  if (!question || state.asking) return;
  state.asking = true;
  $("ask-submit").disabled = true;
  const history = $("ask-history");
  const answer = $("ask-answer");
  if (history.dataset.hasAsked) {
    const prior = el("div","ask-answer");
    prior.append(...[...answer.childNodes].map(node => node.cloneNode(true)));
    answer.before(prior);
  }
  const userQuestion = el("p","ask-question",question);
  answer.before(userQuestion);
  answer.replaceChildren(el("p", "", "Checking match data…"));
  history.dataset.hasAsked = "true";
  while (history.children.length > 9) history.firstElementChild.remove();
  history.scrollTop = history.scrollHeight;
  try {
    const data = await request(BASE + "/ask", { method: "POST", body: { question } });
    $("ask-answer").replaceChildren(el("p", "", data.answer || "No answer available."), el("small", "", data.source === "gemini" ? "AI-assisted · match data" : "Match data"));
    input.value = "";
    history.scrollTop = history.scrollHeight;
  } catch (error) { $("ask-answer").replaceChildren(el("p", "", readableError(error))); }
  finally { state.asking = false; $("ask-submit").disabled = false; }
});
document.querySelectorAll("[data-filter]").forEach(button => button.addEventListener("click", () => {
  state.filter = button.dataset.filter;
  document.querySelectorAll("[data-filter]").forEach(item => {
    const active = item === button;
    item.classList.toggle("active", active);
    item.setAttribute("aria-pressed", String(active));
  });
  renderCommentary();
}));
let recentMatches;
let resultsRequest;
let resultsFailed = false;

function fixtureScore(team, innings) {
  const row = el("div", "fixture-score");
  const score = el("span", "fixture-score-figures");
  if (innings) {
    score.append(el("strong", "", innings.runs + "/" + innings.wickets), el("span", "muted", "(" + innings.overs + " ov)"));
  } else score.append(el("span", "muted", "Yet to bat"));
  row.append(teamIdentity(team), score);
  return row;
}
function fixtureAction(label, action) {
  const button = el("button", "fixture-action", label);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}
function openMatchDetails(view) {
  goToView("live");
  document.querySelector('[data-feed-view="' + view + '"]').click();
}
function renderFixture(match, recent, existing) {
  const meta = el("div", "fixture-meta");
  const status = recent || match.result ? "Final" : state.connection === "offline" ? "Saved score" : state.connection === "live" ? "Live" : "Connecting";
  meta.append(el("h4", "", "Match " + match.cycle + " · 5 overs"), el("span", status === "Live" ? "tag fixture-live" : "tag", status));
  const activeInnings = {...match, overs:oversValue(match)};
  const home = recent ? match.firstInnings : match.innings === 1 ? activeInnings : match.firstInnings;
  const away = recent ? match.secondInnings : match.innings === 2 ? activeInnings : null;
  const remaining = (match.maxOvers || 5) * 6 - match.legalBalls;
  const chase = match.innings === 2 && match.target && remaining > 0
    ? teamName(match.teamB) + " need " + (match.target - match.runs) + " off " + remaining + " balls"
    : recent ? "" : match.inningsEnded ? "Innings break" : teamName(match.battingTeam) + " batting";
  const result = el("p", "fixture-result", match.result || chase);
  result.hidden = !(match.result || chase);
  const details = [meta, fixtureScore(match.teamA, home), fixtureScore(match.teamB, away), result];
  if (existing) {
    details.forEach((detail, index) => existing.children[index].replaceWith(detail));
    return existing;
  }
  const card = el("article", "match-list-card");
  card.append(...details);
  const actions = el("div", "fixture-actions");
  if (recent) {
    actions.append(fixtureAction("Final score", () => {
      $("result-title").textContent = teamName(match.teamA) + " v " + teamName(match.teamB);
      $("result-score").replaceChildren(fixtureScore(match.teamA, home), fixtureScore(match.teamB, away), el("p", "fixture-result", match.result));
      $("result-dialog").showModal();
    }));
  } else {
    actions.append(fixtureAction("Live score", () => goToView("live")),
      fixtureAction("Scorecard", () => openMatchDetails("scorecard")),
      fixtureAction("Commentary", () => openMatchDetails("commentary")));
  }
  card.append(actions);
  return card;
}
function renderMatchList() {
  const list = $("match-list");
  const filter = state.matchFilter;
  const matches = filter === "recent" ? recentMatches : filter === "live" && state.match ? [state.match] : [];
  if (!matches?.length) {
    const text = filter === "recent" ? resultsFailed ? "Couldn’t load recent results." : recentMatches ? "No completed matches yet." : "Loading recent results…"
      : filter === "upcoming" ? "No fixtures scheduled. The next demo starts when the live match ends."
      : state.connection === "connecting" ? "Loading the live match…" : "The live score is unavailable.";
    const empty = el("div", "empty", text);
    if (filter === "recent" && resultsFailed) empty.append(fixtureAction("Try again", loadRecentMatches));
    list.replaceChildren(empty);
    return;
  }
  const liveCard = filter === "live" && list.dataset.filter === "live"
    ? list.querySelector(".match-list-card") : null;
  if (liveCard) {
    renderFixture(matches[0], false, liveCard);
    return;
  }
  const series = el("section", "match-series");
  series.append(el("h3", "match-series-title", "India v Australia · 5-over exhibition"), ...matches.map(match => renderFixture(match, filter === "recent")));
  list.replaceChildren(series);
  list.dataset.filter = filter;
}
function loadRecentMatches() {
  if (state.matchFilter !== "recent" || resultsRequest) return;
  resultsFailed = false;
  renderMatchList();
  resultsRequest = request(BASE + "/results").then(data => { recentMatches = data.matches || []; })
    .catch(() => { resultsFailed = true; })
    .finally(() => {
      resultsRequest = null;
      if (state.view === "matches" && state.matchFilter === "recent") renderMatchList();
    });
}
function setView(view) {
  const accepted = ["live","predictions","chat","ask","matches"];
  state.view = accepted.includes(view) ? view : "live";
  const adminLink = view === "admin";
  $("admin-access-notice").hidden = !adminLink || !state.account || state.account.user?.role === "admin";
  if (adminLink) {
    if (!state.account) openAuth();
    else if (state.account.user?.role === "admin") openAdminConsole();
  }
  const desktopSection = window.innerWidth >= 960 && !["matches","live"].includes(state.view);
  document.body.dataset.view = desktopSection ? "live" : state.view;
  $("matches-view").hidden = state.view !== "matches";
  document.querySelectorAll("[data-view]").forEach(button => {
    if (button.dataset.view === (desktopSection ? "live" : state.view)) button.setAttribute("aria-current","page");
    else button.removeAttribute("aria-current");
  });
  if (state.view === "matches") { renderMatchList(); loadRecentMatches(); }
  if (state.view === "predictions") refreshPredictions();
  if (state.view === "chat") requestAnimationFrame(() => {
    const list = $("chat-list");
    list.scrollTop = list.scrollHeight;
  });
  if (desktopSection) $(state.view)?.scrollIntoView({block:"start"});
}
function goToView(view) {
  if (location.hash !== "#" + view) location.hash = view;
  else setView(view);
  window.scrollTo(0,0);
}
document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click",event => {
  event.preventDefault();
  goToView(button.dataset.view);
}));
window.addEventListener("hashchange", () => setView(location.hash.slice(1)));
window.matchMedia("(min-width:960px)").addEventListener("change", () => setView(state.view));
document.querySelectorAll("[data-match-filter]").forEach(button => button.addEventListener("click",() => {
  state.matchFilter = button.dataset.matchFilter;
  document.querySelectorAll("[data-match-filter]").forEach(item => item.setAttribute("aria-pressed",String(item === button)));
  renderMatchList();
  loadRecentMatches();
}));
document.querySelectorAll("[data-feed-view]").forEach(button => button.addEventListener("click",() => {
  const view = button.dataset.feedView;
  $("commentary").hidden = view !== "commentary";
  $("scorecard").hidden = view !== "scorecard";
  $("overs-panel").hidden = view !== "overs";
  document.querySelectorAll("[data-feed-view]").forEach(item => item.setAttribute("aria-pressed",String(item === button)));
}));
$("refresh-button").addEventListener("click",async () => {
  if (state.loading) return;
  $("refresh-button").disabled = true;
  clearTimeout(state.retry);
  state.retry = null;
  if (state.socket && state.socket.readyState <= WebSocket.OPEN) {
    state.socket.close(1000,"Manual refresh");
  }
  try { await loadMatch(); } finally { $("refresh-button").disabled = false; }
});
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
  $("voice-button").hidden = false;
  $("voice-button").addEventListener("click", () => {
    const recognition = new SpeechRecognition();
    let heardSpeech = false;
    let failed = false;
    let timeout;
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.onstart = () => {
      $("voice-button").disabled = true;
      feedback("voice-feedback", "Listening…");
      timeout = setTimeout(() => recognition.stop(), 15000);
    };
    recognition.onresult = event => {
      heardSpeech = true;
      $("question").value = event.results[0][0].transcript;
      $("question").focus();
      feedback("voice-feedback", "Check your question, then send it.");
    };
    recognition.onerror = () => {
      failed = true;
      feedback("voice-feedback", "Voice input is unavailable. Type your question instead.", true);
    };
    recognition.onend = () => {
      clearTimeout(timeout);
      $("voice-button").disabled = false;
      if (!heardSpeech && !failed) feedback("voice-feedback", "No speech heard. Try again or type your question.");
    };
    try { recognition.start(); } catch { feedback("voice-feedback", "Voice input could not start.", true); }
  });
}
const pushSupported = window.isSecureContext && "serviceWorker" in navigator &&
  "PushManager" in window && "Notification" in window;
const serviceWorker = "serviceWorker" in navigator
  ? navigator.serviceWorker.register("/service-worker.js").catch(() => null) : Promise.resolve(null);
const wicketAlertsKey = "krikbuzz-wicket-alerts-v1";
let alertsBusy = false;

function renderWicketAlerts() {
  const button = $("wicket-alerts-button");
  button.disabled = alertsBusy || !pushSupported;
  if (!pushSupported) {
    feedback("wicket-alerts-feedback", "Wicket alerts aren’t available in this browser.");
    return;
  }
  const enabled = state.account && readStored(localStorage, wicketAlertsKey) === state.account.user.id;
  button.textContent = enabled ? "Turn off alerts" : "Turn on alerts";
}
$("wicket-alerts-button").addEventListener("click", async () => {
  if (!pushSupported || alertsBusy) return;
  if (!state.account) { openAuth(); return; }
  const {token, user} = state.account;
  const enabled = readStored(localStorage, wicketAlertsKey) === user.id;
  alertsBusy = true;
  renderWicketAlerts();
  feedback("wicket-alerts-feedback", "");
  try {
    if (!enabled && await Notification.requestPermission() !== "granted") {
      throw new Error("Allow notifications in your browser to get wicket alerts.");
    }
    const registration = await serviceWorker;
    if (!registration) throw new Error("Couldn’t start browser notifications.");
    const active = registration.active ? registration : await navigator.serviceWorker.ready;
    let subscription = await active.pushManager.getSubscription();
    if (state.account?.token !== token) return;
    if (enabled) {
      if (subscription) {
        await request("/api/push/unsubscribe", {method:"POST",auth:true,body:{endpoint:subscription.endpoint}});
        await subscription.unsubscribe();
      }
      writeStored(localStorage, wicketAlertsKey, null);
      feedback("wicket-alerts-feedback", "Wicket alerts are off.");
    } else {
      const {publicKey} = await request("/api/push/key", {auth:true});
      if (!publicKey) throw new Error("Wicket alerts aren’t available right now.");
      const key = Uint8Array.from(atob(publicKey.replace(/-/g,"+").replace(/_/g,"/")), char => char.charCodeAt(0));
      subscription ||= await active.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      if (state.account?.token !== token) return;
      const {endpoint, keys} = subscription.toJSON();
      await request("/api/push/subscribe", {method:"POST",auth:true,body:{endpoint,keys}});
      writeStored(localStorage, wicketAlertsKey, user.id);
      feedback("wicket-alerts-feedback", "Wicket alerts are on for this browser.");
    }
  } catch (error) { handleAuthFailure(error, "wicket-alerts-feedback"); }
  finally { alertsBusy = false; renderWicketAlerts(); }
});
window.addEventListener("online", () => {
  clearTimeout(state.retry);
  state.retry = null;
  clearTimeout(state.matchRetry);
  state.matchRetry = null;
  loadMatch();
});
window.addEventListener("offline", () => {
  clearTimeout(state.matchRetry);
  state.matchRetry = null;
  flushScoreFrame(); markOffline(); state.socket?.close();
});
window.addEventListener("pagehide", flushScoreFrame);
const cached = readStored(localStorage, CACHE_KEY);
if (cached?.match) {
  state.match = cached.match;
  state.lastSeq = Number(cached.lastSeq) || 0;
  state.hasConnected = state.lastSeq > 0;
  (cached.balls || []).forEach(ball => state.balls.set(Number(ball.seq), ball));
  (cached.summaries || []).forEach(storeSummary);
  renderMatch();
  renderCommentary();
}
renderAccount();
setView(location.hash.slice(1));
loadMatch();
