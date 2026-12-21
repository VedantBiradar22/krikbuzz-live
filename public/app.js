"use strict";

const $ = id => document.getElementById(id);
const BASE = "/api/matches/demo";
const CACHE_KEY = "krikbuzz-score-v1";
const SESSION_KEY = "krikbuzz-session-v1";
const state = {
  match: null, balls: new Map(), lastSeq: 0, chat: new Map(),
  leaderboard: [], summaries: new Map(), filter: "all",
  socket: null, retry: null, attempt: 0, loading: false,
  account: readStored(sessionStorage, SESSION_KEY), authMode: "login",
  predictionKey: "", predictions: new Set(), submittingPrediction: false,
  connection: "connecting", asking: false
};

function readStored(storage, key) {
  try { return JSON.parse(storage.getItem(key)); } catch { return null; }
}
function writeStored(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(value)); } catch { /* Storage is optional. */ }
}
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
function displayConnection(kind, label) {
  state.connection = kind;
  $("connection").dataset.state = kind;
  $("connection-text").textContent = label;
  $("commentary-state").textContent = kind === "live" ? "Real-time" : kind === "offline" ? "Cached" : "Connecting";
  $("commentary-status").classList.toggle("disconnected", kind !== "live");
  renderMatchStatus();
}
function markOffline() {
  displayConnection("offline", state.match ? "Offline · cached score" : "Offline · retrying");
  if (!state.match) $("match-context").textContent = "Match unavailable. Retrying connection…";
  renderPrediction();
}
function applyMatch(match) {
  if (!match || !Number.isFinite(Number(match.lastSeq))) return;
  if (state.match && Number(match.lastSeq) < Number(state.match.lastSeq)) return;
  state.match = match;
  renderMatch();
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
  $("team-a").textContent = teamName(match.teamA);
  $("team-b").textContent = teamName(match.teamB);
  $("innings").textContent = "Innings " + scoreValue(match.innings) + " · " + (match.maxOvers || 5) + " overs";
  $("scorecard-innings").textContent = batting + " innings";
  $("batting-team").textContent = batting + " batting";
  $("score-number").replaceChildren(document.createTextNode(scoreValue(match.runs)), el("span", "", "/" + scoreValue(match.wickets)));
  $("overs").textContent = oversValue(match) + " overs";
  $("run-rate").textContent = "RR " + rate(match.runRate);
  for (const [team, id] of [[match.teamA, "team-a-status"], [match.teamB, "team-b-status"]]) {
    const active = teamName(team) === batting;
    const previous = match.firstInnings && teamName(match.firstInnings.team) === teamName(team);
    $(id).textContent = active ? scoreValue(match.runs) + "/" + scoreValue(match.wickets) + " · batting"
      : previous ? scoreValue(match.firstInnings.runs) + "/" + scoreValue(match.firstInnings.wickets)
      : "Bowling";
    $(id).classList.toggle("active", active);
  }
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
  $("first-innings").hidden = !match.firstInnings;
  if (match.firstInnings) {
    const first = match.firstInnings;
    $("first-innings").textContent = "First innings · " + teamName(first.team) + " " + first.runs + "/" + first.wickets + " (" + first.overs + " overs)";
  }
  if (match.inningsSummary) storeSummary(match.inningsSummary);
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
  if (ball.scoreboard && (!state.match || Number(ball.scoreboard.lastSeq) > Number(state.match.lastSeq))) applyMatch(ball.scoreboard);
  while (state.balls.size > 90) state.balls.delete(Math.min(...state.balls.keys()));
}
function renderRecent() {
  const match = state.match;
  const balls = sortedBalls().filter(ball => ball.cycle === match?.cycle && ball.innings === match?.innings).slice(0, 8).reverse();
  $("over-balls").replaceChildren(...balls.map(chip));
}
function renderCommentary() {
  const all = sortedBalls();
  const filtered = state.filter === "highlights" ? all.filter(ball => ballType(ball)) : all;
  $("feed-count").textContent = filtered.length ? filtered.length + " recent" : "";
  const items = filtered.slice(0, 40).map(ball => {
    const article = el("article", "delivery");
    const marker = el("div", "delivery-marker");
    marker.append(el("time", "", String(ball.over - 1) + "." + String(ball.ball)), chip(ball));
    const content = el("div");
    const title = ball.wicket ? "WICKET" : ball.batterRuns === 6 ? "SIX!" : ball.batterRuns === 4 ? "FOUR!" : ballDescription(ball);
    content.append(el("h3", "", title), el("p", "", ball.commentary || [ball.bowler, ball.batter].filter(Boolean).join(" to ")));
    if (ball.commentarySource) content.append(el("small", "delivery-source", "Commentary · " + ball.commentarySource));
    article.append(marker, content);
    return article;
  });
  if (!items.length) items.push(el("p", "empty", state.filter === "highlights" ? "No wickets or boundaries in recent deliveries." : "Waiting for the first delivery…"));
  $("commentary-list").replaceChildren(...items);
  renderRecent();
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
  if (summary) $("summary-list").replaceChildren(...summary.highlights.map(item => el("li", "", item)));
}
function persistScore() {
  if (state.match) writeStored(localStorage, CACHE_KEY, { match: state.match, balls: sortedBalls().slice(0, 40), lastSeq: state.lastSeq, summaries: [...state.summaries.values()] });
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
        renderCommentary();
        persistScore();
      } else if (message.type === "ready") {
        displayConnection("live", "Live connection");
        renderPrediction();
        refreshCommunity();
        refreshPredictions();
      } else if (message.type === "chat" && message.message) {
        addChat(message.message); renderChat();
      } else if (message.type === "leaderboard") {
        state.leaderboard = message.leaderboard || []; renderLeaderboard();
      } else if (message.type === "summary") {
        storeSummary(message.summary); renderSummary(); persistScore();
      }
    } catch { /* Ignore malformed messages; retry after disconnect. */ }
  });
  socket.addEventListener("close", () => {
    if (state.socket !== socket) return;
    state.socket = null;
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
      state.match = null; state.balls.clear(); state.lastSeq = 0; state.summaries.clear();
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
    renderCommentary();
    persistScore();
    connect();
  } catch {
    markOffline();
    if (state.match) connect();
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
    const row = el("div", "rank-row");
    const name = el("div", "rank-name", item.name || "Fan");
    name.append(el("small", "", (item.correct || 0) + "/" + (item.predictions || 0) + " correct"));
    row.append(el("span", "rank-num", String(index + 1)), el("span", "rank-avatar", initials(item.name)), name, el("span", "rank-points", (item.points || 0) + " pts"));
    return row;
  });
  if (!rows.length) rows.push(el("p", "empty", "No scores yet. Make a prediction to compete."));
  $("leaderboard-list").replaceChildren(...rows);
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
    const row = el("article", "chat-message"), avatar = el("span", "chat-avatar", initials(message.name));
    avatar.setAttribute("aria-hidden", "true");
    const content = el("div"), heading = el("h3", "", message.name || "Fan");
    const date = new Date(message.createdAt);
    if (Number.isFinite(date.valueOf())) {
      const time = el("time", "", date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
      time.dateTime = date.toISOString(); heading.append(time);
    }
    content.append(heading, el("p", "", message.text));
    row.append(avatar, content);
    return row;
  });
  if (!rows.length) rows.push(el("p", "empty", "The match room is quiet. Start the conversation."));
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
    state.predictions = new Set((data.predictions || []).map(getPredictionKey));
    renderPrediction();
  } catch (error) {
    if (error.status === 401 && state.account?.token === token) logout(false);
  }
}
function renderAccount() {
  $("account-button").textContent = state.account ? "Sign out · " + (state.account.user?.name || "Fan") : "Sign in";
  $("chat-input").required = !!state.account;
  $("prediction-options").querySelector("input").required = !!state.account;
  $("chat-input").placeholder = state.account ? "Join the conversation…" : "Sign in to chat…";
  $("chat-form").querySelector("button").textContent = state.account ? "Send" : "Sign in";
  renderPrediction();
}
function setAuthMode(mode) {
  state.authMode = mode;
  const signup = mode === "signup";
  $("auth-title").textContent = signup ? "Create your account" : "Welcome back";
  $("auth-intro").textContent = signup ? "Join the fan challenge and match room." : "Sign in to predict and join the live chat.";
  $("auth-submit").textContent = signup ? "Create account" : "Sign in";
  $("name-field").hidden = !signup;
  $("auth-name").required = signup;
  $("auth-password").autocomplete = signup ? "new-password" : "current-password";
  $("auth-password").minLength = signup ? 8 : 0;
  $("auth-switch-label").textContent = signup ? "Already a fan?" : "New here?";
  $("auth-switch").textContent = signup ? "Sign in" : "Create an account";
  feedback("auth-feedback", "");
}
function openAuth() {
  setAuthMode("login");
  $("auth-dialog").showModal();
}
function logout(revoke = true) {
  if (revoke && state.account) request("/api/auth/logout", {method:"POST",auth:true}).catch(()=>{});
  state.account = null;
  state.predictions.clear();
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
$("close-dialog").addEventListener("click", () => $("auth-dialog").close());
$("auth-dialog").addEventListener("close", () => {
  $("auth-password").value = "";
  $("auth-form").reset();
});
$("auth-switch").addEventListener("click", () => setAuthMode(state.authMode === "login" ? "signup" : "login"));
$("auth-form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = $("auth-submit");
  button.disabled = true;
  feedback("auth-feedback", "Submitting…");
  const body = { email: $("auth-email").value.trim(), password: $("auth-password").value };
  if (state.authMode === "signup") body.name = $("auth-name").value.trim();
  try {
    state.account = await request("/api/auth/" + state.authMode, { method: "POST", body });
    writeStored(sessionStorage, SESSION_KEY, state.account);
    renderAccount();
    refreshPredictions();
    $("auth-dialog").close();
  } catch (error) { feedback("auth-feedback", readableError(error), true); }
  finally { button.disabled = false; }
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
    if (state.predictionKey === key) feedback("prediction-feedback", "Prediction locked. Good luck!");
    refreshCommunity();
  } catch (error) {
    handleAuthFailure(error, "prediction-feedback");
  } finally { state.submittingPrediction = false; renderPrediction(); }
});
$("chat-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!state.account) { openAuth(); return; }
  const input = $("chat-input"), button = event.currentTarget.querySelector("button");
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
  $("ask-answer").replaceChildren(el("p", "", "Analysing the match…"));
  try {
    const data = await request(BASE + "/ask", { method: "POST", body: { question } });
    $("ask-answer").replaceChildren(el("p", "", data.answer || "No answer available."), el("small", "", data.source ? "Source · " + data.source : ""));
    input.value = "";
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
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
  $("voice-button").hidden = false;
  $("voice-button").addEventListener("click", () => {
    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.onstart = () => { $("voice-button").disabled = true; feedback("voice-feedback", "Listening…"); };
    recognition.onresult = event => { $("question").value = event.results[0][0].transcript; $("question").focus(); feedback("voice-feedback", "Voice text ready to submit."); };
    recognition.onerror = () => feedback("voice-feedback", "Voice input is unavailable. Type your question instead.", true);
    recognition.onend = () => { $("voice-button").disabled = false; };
    try { recognition.start(); } catch { feedback("voice-feedback", "Voice input could not start.", true); }
  });
}
window.addEventListener("online", () => {
  clearTimeout(state.retry);
  state.retry = null;
  if (state.match) connect();
  else loadMatch();
});
window.addEventListener("offline", () => { markOffline(); state.socket?.close(); });
const cached = readStored(localStorage, CACHE_KEY);
if (cached?.match) {
  state.match = cached.match;
  state.lastSeq = Number(cached.lastSeq) || 0;
  (cached.balls || []).forEach(ball => state.balls.set(Number(ball.seq), ball));
  (cached.summaries || []).forEach(storeSummary);
  renderMatch();
  renderCommentary();
}
renderAccount();
loadMatch();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/service-worker.js").catch(() => {});



