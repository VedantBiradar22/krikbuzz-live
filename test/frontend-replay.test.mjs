import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../frontend/app.js", import.meta.url), "utf8");

function fixture() {
  const elements = new Map(), frames = new Map(), writes = [];
  const counts = { render: 0, commentary: 0, pulse: 0 };
  const meta = {};
  let nextFrame = 1, motionReduced = false, socket;
  const document = {
    title: "", documentElement: { dataset: {} }, querySelector: () => meta,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, {
        dataset: {}, textContent: "",
        classList: {
          toggle() {}, remove() {},
          add(name) { if (name === "score-updated") counts.pulse++; }
        },
        setAttribute(key, value) { this[key] = value; },
        addEventListener() {}
      });
      return elements.get(id);
    }
  };
  class WebSocketMock {
    static OPEN = 1;
    constructor(url) { this.url = url; this.readyState = 0; this.events = {}; socket = this; }
    addEventListener(name, listener) { this.events[name] = listener; }
    emit(name, payload) { this.events[name]?.(payload); }
    close() { this.readyState = 3; this.emit("close"); }
  }
  const context = vm.createContext({
    document, URL, WebSocket: WebSocketMock, location: { href: "https://demo.test/" },
    navigator: { onLine: true },
    window: { matchMedia: () => ({ get matches() { return motionReduced; } }) },
    sessionStorage: { getItem: () => null },
    localStorage: { getItem: () => null, setItem: (key, value) => writes.push([key, JSON.parse(value)]) },
    requestAnimationFrame(callback) { const id = nextFrame++; frames.set(id, callback); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout: () => 1, clearTimeout() {}, counts
  });
  const evaluate = code => vm.runInContext(code, context);

  // Run the real streaming, state and theme code. Stub DOM-heavy panel rendering
  // and community requests; scheduling, sequence, title and persistence remain real.
  const end = source.indexOf("function getPredictionKey(");
  assert.ok(end > 0, "Frontend streaming section boundary changed");
  evaluate(source.slice(0, end));
  evaluate(`
    renderMatch = () => { counts.render++; refreshTabTitle(); };
    renderAdminStatus = () => {};
    renderCommentary = () => { counts.commentary++; };
    renderMatchStatus = () => {};
    function renderPrediction() {}
    function refreshCommunity() {}
    function refreshPredictions() {}
    function renderMatchList() {}
  `);
  function connect(returning = true) {
    evaluate(`state.match = {battingTeam:"IND",runs:20,wickets:1,overs:"2.3",lastSeq:100};
      state.lastSeq=100;state.hasConnected=${returning};connect();`);
    socket.readyState = WebSocketMock.OPEN;
    socket.emit("open");
  }
  function send(seq, runs, wicket = false) {
    socket.emit("message", { data: JSON.stringify({
      type: "ball", seq, runs, wicket,
      scoreboard: { battingTeam:"IND", runs:seq-79, wickets:wicket?2:1, overs:"3.1", lastSeq:seq }
    }) });
  }
  return {
    document, elements, frames, writes, counts, evaluate, connect, send,
    ready: () => socket.emit("message", { data: '{"type":"ready"}' }),
    flush: () => { for (const callback of [...frames.values()]) callback(); },
    close: () => socket.close(), socketState: () => socket.readyState,
    socketUrl: () => socket.url.href, reduceMotion: value => { motionReduced = value; }
  };
}

test("ordered replay batches rendering and cache writes, reports missed deliveries, and persists on disconnect", () => {
  const f = fixture();
  f.connect();
  assert.match(f.socketUrl(), /since=100/);
  f.send(101, 1); f.send(102, 4); f.send(103, 0, true);
  assert.equal(f.evaluate("state.lastSeq"), 103);
  assert.equal(f.evaluate("state.match.lastSeq"), 103);
  assert.equal(f.counts.render, 0);
  assert.equal(f.writes.length, 0);
  assert.equal(f.frames.size, 1);
  f.flush();
  assert.equal(f.counts.render, 1);
  assert.equal(f.counts.commentary, 1);
  assert.equal(f.writes.at(-1)[1].lastSeq, 103);

  f.send(104, 2); f.send(105, 6);
  f.send(104, 99); // Duplicate cannot alter score or replay totals.
  f.ready();
  assert.equal(f.counts.render, 2);
  assert.equal(f.writes.length, 2);
  assert.equal(f.frames.size, 0);
  assert.equal(f.writes.at(-1)[1].lastSeq, 105);
  assert.equal(f.elements.get("connection-text").textContent, "Caught up · 5 missed balls");
  assert.equal(f.elements.get("connection-detail").textContent, "13 runs · 1 wicket");
  assert.match(f.document.title, /IND 26\/1 \(3.1 ov\).*LIVE/);
  assert.equal(f.counts.pulse, 0);

  f.send(106, 0); f.flush();
  assert.equal(f.counts.pulse, 1);
  f.reduceMotion(true);
  f.send(107, 2); f.flush();
  assert.equal(f.counts.pulse, 1);
  f.send(108, 1); f.close();
  assert.equal(f.writes.at(-1)[1].lastSeq, 108);
  assert.equal(f.writes.length, 5);
  assert.equal(f.evaluate("state.lastSeq"), 108);
  assert.match(f.document.title, /OFFLINE/);
});

test("a returning fan refreshes a cached score after a transient match request failure", async () => {
  const start = source.indexOf("async function loadMatch() {");
  const end = source.indexOf("function getPredictionKey(", start);
  assert.ok(start > 0 && end > start, "Match loading section boundary changed");
  const timers = [], calls = { requests: 0, connections: 0, renders: 0 };
  const state = { match: {id: "demo", lastSeq: 10}, lastSeq: 10, loading: false, retry: null, matchRetry: null };
  const context = vm.createContext({
    state, navigator: {onLine: true},
    async request() {
      calls.requests++;
      if (calls.requests === 1) throw new Error("Temporary network failure");
      return {matches: [{id: "demo", lastSeq: 12}]};
    },
    markOffline() {}, displayConnection() {},
    applyMatch(match) { state.match = match; },
    connect() { calls.connections++; },
    storeSummary() {}, renderScoreFrame() { calls.renders++; },
    setTimeout(callback, delay) { timers.push({callback, delay}); return timers.length; },
    clearTimeout() {}
  });
  vm.runInContext(source.slice(start, end), context);
  await vm.runInContext("loadMatch()", context);
  assert.equal(calls.connections, 1, "The saved cursor can reconnect while HTTP recovers");
  assert.equal(timers[0].delay, 3000);
  assert.equal(state.matchRetry, 1);

  timers[0].callback();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.requests, 2);
  assert.equal(state.match.lastSeq, 12, "The current score replaces the cached snapshot");
  assert.equal(calls.renders, 1);
  assert.equal(state.matchRetry, null);
});

test("first connection avoids false catch-up, rejects a sequence gap, and updates theme UI", () => {
  const f = fixture();
  f.connect(false); f.send(101, 1); f.ready();
  assert.equal(f.elements.get("connection-text").textContent, "Live connection");
  assert.equal(f.counts.pulse, 0);
  f.send(103, 4);
  assert.equal(f.socketState(), 3);
  assert.equal(f.evaluate("state.lastSeq"), 101);

  assert.equal(f.document.documentElement.dataset.theme, "light");
  f.evaluate('setTheme("dark")');
  assert.equal(f.document.documentElement.dataset.theme, "dark");
  assert.equal(f.elements.get("theme-button")["aria-pressed"], "true");
  f.evaluate('setTheme("light")');
  assert.equal(f.elements.get("theme-button")["aria-pressed"], "false");
});

test("direct section links keep desktop navigation and mobile panels in sync", () => {
  const start = source.indexOf("function setView(view) {");
  const end = source.indexOf("function goToView(view) {", start);
  assert.ok(start > 0 && end > start, "Navigation section boundary changed");
  const nodes = new Map();
  const nav = ["matches", "live", "predictions", "chat", "ask"].map(view => ({
    dataset: { view }, current: false,
    setAttribute(name, value) { if (name === "aria-current") this.current = value === "page"; },
    removeAttribute(name) { if (name === "aria-current") this.current = false; }
  }));
  let predictions = 0, chatScrolled = 0, authOpened = 0, adminOpened = 0;
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {
      hidden: false, scrollHeight: 100, scrollTop: 0,
      scrollIntoView() { this.scrolled = true; }
    });
    return nodes.get(id);
  };
  const state = { view: "matches" };
  const window = { innerWidth: 1200 };
  const document = { body: { dataset: {} }, querySelectorAll: () => nav };
  const location = {hash: "#live"};
  const context = vm.createContext({ state, window, document, location, $: node,
    openAuth() { authOpened++; }, openAdminConsole() { adminOpened++; },
    refreshPredictions() { predictions++; },
    renderMatchList() {}, loadRecentMatches() {},
    requestAnimationFrame(callback) { chatScrolled++; callback(); }
  });
  vm.runInContext(source.slice(start, end), context);
  for (const view of ["predictions", "chat", "ask"]) {
    vm.runInContext(`setView(${JSON.stringify(view)})`, context);
    assert.equal(state.view, view);
    assert.equal(document.body.dataset.view, "live");
    assert.equal(node("matches-view").hidden, true);
    assert.equal(nav.find(item => item.dataset.view === "live").current, true);
    assert.equal(node(view).scrolled, true);
  }
  assert.equal(predictions, 1);
  assert.equal(chatScrolled, 1);
  window.innerWidth = 390;
  vm.runInContext('setView("chat")', context);
  assert.equal(document.body.dataset.view, "chat");
  assert.equal(nav.find(item => item.dataset.view === "chat").current, true);
  vm.runInContext('setView("matches")', context);
  assert.equal(node("matches-view").hidden, false);
  assert.equal(nav.find(item => item.dataset.view === "matches").current, true);
  location.hash = "#admin";
  vm.runInContext('setView("admin")', context);
  assert.equal(authOpened, 1);
  assert.equal(adminOpened, 0);
  state.account = {user: {role: "fan"}};
  vm.runInContext('setView("admin")', context);
  assert.equal(node("admin-access-notice").hidden, false);
  assert.equal(adminOpened, 0);
  state.account = {user: {role: "admin"}};
  vm.runInContext('setView("admin")', context);
  assert.equal(node("admin-access-notice").hidden, true);
  assert.equal(adminOpened, 1);
});
