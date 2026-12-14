// LightPAD tablet UI. Talks to the PC bridge over a WebSocket.

const $ = (id) => document.getElementById(id);

const state = {
  ws: null,
  connected: false,
  ui: null,
  page: 1,
  faders: new Map(), // "page.exec" -> 0..100
  faderEls: new Map(), // exec -> { setValue }
  tokens: [],
};

// ---------------------------------------------------------------- connection

function wsUrl() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const pin = new URLSearchParams(location.search).get('pin');
  return `${proto}://${location.host}/ws${pin ? `?pin=${encodeURIComponent(pin)}` : ''}`;
}

let retry = 0;
function connect() {
  const ws = new WebSocket(wsUrl());
  state.ws = ws;
  ws.onopen = () => {
    retry = 0;
    setConnected(true);
  };
  ws.onclose = () => {
    setConnected(false);
    const delay = Math.min(5000, 500 * 2 ** retry++);
    setTimeout(connect, delay);
  };
  ws.onerror = () => ws.close();
  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    handleMessage(msg);
  };
}

function send(obj) {
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(obj));
    return true;
  }
  return false;
}

function setConnected(ok) {
  state.connected = ok;
  $('status').classList.toggle('ok', ok);
  $('status').title = ok ? 'Connecté au PC' : 'Déconnecté';
  $('overlay').classList.toggle('hidden', ok);
  $('overlayText').textContent = ok ? '' : 'Connexion au PC…';
}

function handleMessage(msg) {
  switch (msg.t) {
    case 'hello': {
      const first = !state.ui;
      state.ui = msg.ui;
      for (const [k, v] of Object.entries(msg.faders || {})) state.faders.set(k, v);
      if (first) state.page = msg.ui.page || 1;
      build();
      break;
    }
    case 'fader':
      state.faders.set(`${msg.page}.${msg.exec}`, msg.value);
      if (Number(msg.page) === state.page) state.faderEls.get(Number(msg.exec))?.setValue(msg.value, false);
      break;
    case 'osc':
      logLine(`${msg.address} ${msg.args.join(' ')}`);
      break;
  }
}

// ---------------------------------------------------------------- building UI

function build() {
  $('pageNum').textContent = state.page;
  buildButtonRows();
  buildFaders();
}

function columns(n) {
  return `repeat(${n}, minmax(0, 1fr))`;
}

function bindPress(el, onDown, onUp) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    el.classList.add('down');
    onDown?.();
  });
  const release = () => {
    if (!el.classList.contains('down')) return;
    el.classList.remove('down');
    onUp?.();
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('lostpointercapture', release);
}

function buildButtonRows() {
  const root = $('buttonRows');
  root.replaceChildren();
  for (const row of state.ui.buttonRows || []) {
    const div = document.createElement('div');
    div.className = 'btn-row';
    div.style.gridTemplateColumns = columns(row.count);
    for (let i = 0; i < row.count; i++) {
      const exec = row.first + i;
      const b = document.createElement('button');
      b.className = 'btn exec-btn';
      b.innerHTML = `<span class="num">${exec}</span>`;
      bindPress(
        b,
        () => send({ t: 'key', page: state.page, exec, down: true }),
        () => send({ t: 'key', page: state.page, exec, down: false }),
      );
      div.appendChild(b);
    }
    root.appendChild(div);
  }
}

function fillCmd(template, exec) {
  return template.replaceAll('{page}', state.page).replaceAll('{exec}', exec);
}

function buildFaders() {
  const root = $('faders');
  root.replaceChildren();
  state.faderEls.clear();
  const { first, count } = state.ui.faders;
  root.style.gridTemplateColumns = columns(count);
  for (let i = 0; i < count; i++) {
    const exec = first + i;
    const strip = document.createElement('div');
    strip.className = 'strip';

    const num = document.createElement('div');
    num.className = 'num';
    num.textContent = exec;
    strip.appendChild(num);

    for (const def of state.ui.faderButtons || []) {
      const b = document.createElement('button');
      const kind = def.key ? 'key' : /pause/i.test(def.label) ? 'pause' : 'go';
      b.className = `btn fbtn ${kind}`;
      b.textContent = def.label;
      if (def.key) {
        bindPress(
          b,
          () => send({ t: 'key', page: state.page, exec, down: true }),
          () => send({ t: 'key', page: state.page, exec, down: false }),
        );
      } else {
        bindPress(b, () => sendCmd(fillCmd(def.cmd, exec), false));
      }
      strip.appendChild(b);
    }

    const track = document.createElement('div');
    track.className = 'track';
    track.innerHTML = '<div class="fill"></div><div class="thumb"></div>';
    strip.appendChild(track);

    const val = document.createElement('div');
    val.className = 'val';
    strip.appendChild(val);

    root.appendChild(strip);
    state.faderEls.set(exec, makeFader(track, val, exec));
  }
}

function makeFader(track, valEl, exec) {
  const fill = track.querySelector('.fill');
  const thumb = track.querySelector('.thumb');
  let value = state.faders.get(`${state.page}.${exec}`) ?? 0;
  let pending = null;
  let timer = null;

  const render = () => {
    const pct = `${value}%`;
    fill.style.height = pct;
    thumb.style.bottom = `calc(${value / 100} * (100% - 28px) + 14px)`;
    valEl.textContent = `${Math.round(value)}%`;
  };

  const flush = () => {
    timer = null;
    if (pending === null) return;
    send({ t: 'fader', page: state.page, exec, value: pending });
    pending = null;
  };

  const setValue = (v, emit = true) => {
    value = Math.max(0, Math.min(100, Math.round(v * 10) / 10));
    state.faders.set(`${state.page}.${exec}`, value);
    render();
    if (emit) {
      pending = value;
      if (!timer) timer = setTimeout(flush, 30); // ~33 messages/s per fader max
    }
  };

  const fromPointer = (e) => {
    const r = track.getBoundingClientRect();
    const usable = r.height - 28;
    const y = r.bottom - e.clientY - 14;
    setValue((y / usable) * 100);
  };

  let activeId = null;
  track.addEventListener('pointerdown', (e) => {
    if (activeId !== null) return;
    e.preventDefault();
    activeId = e.pointerId;
    track.setPointerCapture(e.pointerId);
    track.classList.add('active');
    fromPointer(e);
  });
  track.addEventListener('pointermove', (e) => {
    if (e.pointerId === activeId) fromPointer(e);
  });
  const end = (e) => {
    if (e.pointerId !== activeId) return;
    activeId = null;
    track.classList.remove('active');
    clearTimeout(timer);
    flush();
  };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);

  render();
  return { setValue };
}

// ---------------------------------------------------------------- command line

const KEYS = [
  ['Store'], ['Update'], ['Delete'], ['Copy'], ['Move'],
  ['Edit'], ['Assign'], ['Label'], ['Goto'], ['Off'],
  ['Fixture'], ['Group'], ['Preset'], ['Sequence'], ['Cue'],
  ['Exec'], ['Page'], ['At'], ['Thru'], ['Full'],
  ['7', 'num'], ['8', 'num'], ['9', 'num'], ['+'], ['⌫', 'back', 'danger'],
  ['4', 'num'], ['5', 'num'], ['6', 'num'], ['-'], ['Esc', 'esc', 'danger'],
  ['1', 'num'], ['2', 'num'], ['3', 'num'], ['.', 'num'], ['Oops', 'imm'],
  ['0', 'num', 'wide'], ['Please', 'please', 'wide please'], ['ClearAll', 'imm'],
  ['Go-', 'imm'], ['Pause', 'imm'], ['Go+', 'imm'], ['Highlight', 'imm'], ['Blind', 'imm'],
];

function buildKeys() {
  const root = $('keys');
  root.style.gridTemplateColumns = columns(5);
  for (const [label, kind = 'word', cls = ''] of KEYS) {
    const b = document.createElement('button');
    b.className = `btn ${kind === 'num' ? 'num' : ''} ${kind === 'imm' ? 'immediate' : ''} ${cls}`;
    b.textContent = label;
    bindPress(b, () => pressKey(label, kind));
    root.appendChild(b);
  }
}

function pressKey(label, kind) {
  const t = state.tokens;
  switch (kind) {
    case 'num':
      if (t.length && /^[\d.]+$/.test(t[t.length - 1])) t[t.length - 1] += label;
      else t.push(label);
      break;
    case 'word':
      t.push(label);
      break;
    case 'back': {
      const last = t.pop();
      if (last && /^[\d.]+$/.test(last) && last.length > 1) t.push(last.slice(0, -1));
      break;
    }
    case 'esc':
      t.length = 0;
      break;
    case 'please':
      if (t.length) sendCmd(t.join(' '));
      t.length = 0;
      break;
    case 'imm':
      sendCmd(label);
      break;
  }
  renderCmdline();
}

function renderCmdline() {
  const el = $('cmdline');
  if (state.tokens.length) el.textContent = state.tokens.join(' ');
  else el.innerHTML = '<span class="placeholder">Ligne de commande</span>';
}

function sendCmd(text, log = true) {
  const ok = send({ t: 'cmd', text });
  if (log) logLine(`${ok ? '>' : '✗'} ${text}`, 'sent');
}

function logLine(text, cls = '') {
  const log = $('log');
  const div = document.createElement('div');
  div.textContent = text;
  if (cls) div.className = cls;
  log.prepend(div);
  while (log.childElementCount > 60) log.lastElementChild.remove();
}

// ---------------------------------------------------------------- top bar

function changePage(delta) {
  state.page = Math.max(1, state.page + delta);
  $('pageNum').textContent = state.page;
  for (const [exec, f] of state.faderEls) f.setValue(state.faders.get(`${state.page}.${exec}`) ?? 0, false);
}

function init() {
  buildKeys();
  renderCmdline();
  $('pageDown').addEventListener('click', () => changePage(-1));
  $('pageUp').addEventListener('click', () => changePage(1));
  $('toggleKeys').addEventListener('click', (e) => {
    const hidden = $('keypad').classList.toggle('hidden');
    e.currentTarget.setAttribute('aria-pressed', String(!hidden));
  });
  $('fullscreen').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
  $('typedForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('typed');
    if (input.value.trim()) sendCmd(input.value.trim());
    input.value = '';
  });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  // Keep the tablet screen awake where the browser allows it.
  const wake = () => navigator.wakeLock?.request('screen').catch(() => {});
  wake();
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && wake());
  connect();
}

init();
