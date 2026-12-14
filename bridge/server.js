// LightPAD bridge: serves the tablet UI and translates its WebSocket messages
// into OSC messages for grandMA3 (onPC or console), over UDP.

import http from 'node:http';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { encodeMessage, decodePacket } from './osc.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_DIR = path.join(ROOT, 'web');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function isObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

export function mergeConfig(base, override) {
  const out = { ...base };
  for (const [k, v] of Object.entries(override || {})) {
    out[k] = isObject(v) && isObject(base[k]) ? mergeConfig(base[k], v) : v;
  }
  return out;
}

export function loadConfig(argv = process.argv.slice(2)) {
  const defaults = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.default.json'), 'utf8'));
  let file = path.join(ROOT, 'config.json');
  const overrides = {};
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split('=');
    const val = () => (inline !== undefined ? inline : argv[++i]);
    switch (flag) {
      case '--config': file = path.resolve(val()); break;
      case '--ma-host': (overrides.ma ??= {}).host = val(); break;
      case '--ma-port': (overrides.ma ??= {}).port = Number(val()); break;
      case '--prefix': (overrides.ma ??= {}).prefix = val(); break;
      case '--http-port': overrides.httpPort = Number(val()); break;
      case '--feedback-port': (overrides.feedback ??= {}).port = Number(val()); break;
      case '--pin': overrides.pin = val(); break;
      default:
        console.warn(`Option inconnue ignorée : ${argv[i]}`);
    }
  }
  let cfg = defaults;
  if (fs.existsSync(file)) {
    cfg = mergeConfig(cfg, JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  return mergeConfig(cfg, overrides);
}

function clampInt(v, min, max) {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

/**
 * Turn one message from the tablet into OSC messages for grandMA3.
 * Returns an array of { address, args }.
 */
export function translate(msg, cfg) {
  const prefix = cfg.ma.prefix ? `/${String(cfg.ma.prefix).replace(/\//g, '')}` : '';
  const page = clampInt(msg.page, 1, 9999);
  const exec = clampInt(msg.exec, 1, 9999);
  switch (msg.t) {
    case 'fader': {
      if (page === null || exec === null) return [];
      const pct = Math.min(100, Math.max(0, Number(msg.value)));
      if (!Number.isFinite(pct)) return [];
      const range = Number(cfg.ma.faderRange) || 100;
      const value = Math.round((pct / 100) * range * 100) / 100;
      return [{ address: `${prefix}/Page${page}/Fader${exec}`, args: [{ type: 'f', value }] }];
    }
    case 'key': {
      if (page === null || exec === null) return [];
      return [{ address: `${prefix}/Page${page}/Key${exec}`, args: [{ type: 'i', value: msg.down ? 1 : 0 }] }];
    }
    case 'encoder': {
      if (page === null || exec === null) return [];
      const steps = clampInt(msg.steps, -100, 100);
      if (!steps) return [];
      return [{ address: `${prefix}/Page${page}/Encoder${exec}`, args: [{ type: 'i', value: steps }] }];
    }
    case 'cmd': {
      const text = String(msg.text ?? '').replace(/[\r\n]+/g, ' ').trim();
      if (!text || text.length > 1024) return [];
      return [{ address: `${prefix}/cmd`, args: [{ type: 's', value: text }] }];
    }
    default:
      return [];
  }
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
  }
  return out;
}

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(WEB_DIR, rel));
  if (!file.startsWith(WEB_DIR + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

/**
 * Start the bridge. Resolves once HTTP and UDP sockets are listening.
 */
export async function startBridge(cfg, { log = console.log } = {}) {
  const udp = dgram.createSocket('udp4');
  const clients = new Set();
  // Last known fader values, so a tablet that connects late is in sync.
  const faderState = new Map();

  const sendOsc = (messages) => {
    for (const m of messages) {
      const buf = encodeMessage(m.address, m.args);
      udp.send(buf, cfg.ma.port, cfg.ma.host);
    }
  };

  const broadcast = (obj, except) => {
    const data = JSON.stringify(obj);
    for (const ws of clients) {
      if (ws !== except && ws.readyState === ws.OPEN) ws.send(data);
    }
  };

  const server = http.createServer(serveStatic);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ws' || (cfg.pin && url.searchParams.get('pin') !== String(cfg.pin))) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws, req) => {
    clients.add(ws);
    log(`Tablette connectée (${req.socket.remoteAddress}), ${clients.size} au total`);
    ws.send(JSON.stringify({
      t: 'hello',
      ui: cfg.ui,
      ma: { host: cfg.ma.host, port: cfg.ma.port },
      faders: Object.fromEntries(faderState),
    }));
    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.t === 'ping') {
        ws.send(JSON.stringify({ t: 'pong', id: msg.id }));
        return;
      }
      const out = translate(msg, cfg);
      if (!out.length) return;
      sendOsc(out);
      if (msg.t === 'fader') {
        faderState.set(`${msg.page}.${msg.exec}`, Number(msg.value));
        broadcast({ t: 'fader', page: msg.page, exec: msg.exec, value: Number(msg.value) }, ws);
      } else if (msg.t === 'cmd') {
        log(`CMD > ${out[0].args[0].value}`);
      }
    });
    ws.on('close', () => {
      clients.delete(ws);
      log(`Tablette déconnectée, ${clients.size} restante(s)`);
    });
  });

  let feedback = null;
  if (cfg.feedback?.enabled) {
    feedback = dgram.createSocket('udp4');
    feedback.on('message', (buf) => {
      let msgs;
      try {
        msgs = decodePacket(buf);
      } catch {
        return;
      }
      for (const m of msgs) {
        broadcast({ t: 'osc', address: m.address, args: m.args.map((a) => a.value) });
      }
    });
    feedback.on('error', (err) => log(`Retour OSC désactivé : ${err.message}`));
    await new Promise((resolve) => {
      feedback.once('listening', resolve);
      feedback.once('error', resolve);
      feedback.bind(cfg.feedback.port);
    });
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(cfg.httpPort, resolve);
  });

  const port = server.address().port;
  return {
    port,
    feedbackPort: feedback?.address?.().port,
    close: async () => {
      for (const ws of clients) ws.terminate();
      wss.close();
      udp.close();
      feedback?.close();
      await new Promise((r) => server.close(r));
    },
  };
}

async function main() {
  const cfg = loadConfig();
  const bridge = await startBridge(cfg);
  const ips = lanAddresses();
  console.log('');
  console.log('  LightPAD est prêt.');
  console.log(`  OSC vers grandMA3 : ${cfg.ma.host}:${cfg.ma.port} (UDP)`);
  if (cfg.feedback?.enabled) console.log(`  Retour OSC écouté sur le port ${cfg.feedback.port}`);
  console.log('  Ouvre une de ces adresses sur la tablette (même réseau Wi-Fi) :');
  for (const ip of ips.length ? ips : ['localhost']) {
    console.log(`    http://${ip}:${bridge.port}${cfg.pin ? `/?pin=${cfg.pin}` : ''}`);
  }
  console.log('');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
