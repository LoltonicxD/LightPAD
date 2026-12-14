import { test } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { startBridge, translate, mergeConfig } from '../bridge/server.js';
import { decodePacket, encodeMessage } from '../bridge/osc.js';

const baseCfg = {
  httpPort: 0,
  pin: '',
  ma: { host: '127.0.0.1', port: 0, prefix: '', faderRange: 100 },
  feedback: { enabled: true, port: 0 },
  ui: { page: 1, faders: { first: 201, count: 2 }, faderButtons: [], buttonRows: [] },
};

test('translate builds grandMA3 OSC addresses', () => {
  assert.deepEqual(translate({ t: 'fader', page: 1, exec: 201, value: 75.5 }, baseCfg), [
    { address: '/Page1/Fader201', args: [{ type: 'f', value: 75.5 }] },
  ]);
  assert.deepEqual(translate({ t: 'key', page: 2, exec: 301, down: true }, baseCfg)[0], {
    address: '/Page2/Key301', args: [{ type: 'i', value: 1 }],
  });
  const withPrefix = mergeConfig(baseCfg, { ma: { prefix: 'gma3', faderRange: 255 } });
  assert.deepEqual(translate({ t: 'fader', page: 1, exec: 201, value: 100 }, withPrefix)[0], {
    address: '/gma3/Page1/Fader201', args: [{ type: 'f', value: 255 }],
  });
  assert.deepEqual(translate({ t: 'cmd', text: ' Go+ Page 1.201\n' }, withPrefix)[0], {
    address: '/gma3/cmd', args: [{ type: 's', value: 'Go+ Page 1.201' }],
  });
});

test('translate clamps and ignores bad input', () => {
  assert.equal(translate({ t: 'fader', page: 1, exec: 201, value: 140 }, baseCfg)[0].args[0].value, 100);
  assert.deepEqual(translate({ t: 'fader', page: 'x', exec: 201, value: 1 }, baseCfg), []);
  assert.deepEqual(translate({ t: 'cmd', text: '' }, baseCfg), []);
  assert.deepEqual(translate({ t: 'nope' }, baseCfg), []);
});

function nextPacket(sock) {
  return new Promise((resolve) => sock.once('message', (buf) => resolve(decodePacket(buf)[0])));
}

function nextJson(ws, type) {
  return new Promise((resolve) => {
    const h = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.t === type) { ws.removeEventListener('message', h); resolve(m); }
    };
    ws.addEventListener('message', h);
  });
}

test('end to end: tablet WebSocket -> OSC UDP, and OSC feedback -> tablets', async () => {
  const ma = dgram.createSocket('udp4');
  await new Promise((r) => ma.bind(0, '127.0.0.1', r));
  const cfg = mergeConfig(baseCfg, { ma: { port: ma.address().port } });
  const bridge = await startBridge(cfg, { log: () => {} });
  try {
    const page = await fetch(`http://127.0.0.1:${bridge.port}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /LightPAD/);
    assert.equal((await fetch(`http://127.0.0.1:${bridge.port}/..%2fpackage.json`)).status, 403);

    const a = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`);
    const helloA = nextJson(a, 'hello');
    await new Promise((r) => a.addEventListener('open', r));
    assert.equal((await helloA).ui.faders.first, 201);
    const b = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`);
    const helloB = nextJson(b, 'hello');
    await new Promise((r) => b.addEventListener('open', r));
    await helloB;

    let pkt = nextPacket(ma);
    const echoed = nextJson(b, 'fader');
    a.send(JSON.stringify({ t: 'fader', page: 1, exec: 202, value: 42 }));
    assert.deepEqual(await pkt, { address: '/Page1/Fader202', args: [{ type: 'f', value: 42 }] });
    assert.equal((await echoed).value, 42, 'other tablets see the fader move');

    pkt = nextPacket(ma);
    a.send(JSON.stringify({ t: 'cmd', text: 'Fixture 1 At Full' }));
    assert.deepEqual(await pkt, { address: '/cmd', args: [{ type: 's', value: 'Fixture 1 At Full' }] });

    const fb = nextJson(a, 'osc');
    ma.send(encodeMessage('/13.13.1.6.1', [{ type: 's', value: 'FaderMaster' }, { type: 'i', value: 3 }, { type: 'f', value: 63.5 }]),
      bridge.feedbackPort, '127.0.0.1');
    assert.deepEqual(await fb, { t: 'osc', address: '/13.13.1.6.1', args: ['FaderMaster', 3, 63.5] });

    a.close();
    b.close();
  } finally {
    await bridge.close();
    ma.close();
  }
});

test('PIN protects the WebSocket', async () => {
  const cfg = mergeConfig(baseCfg, { pin: '1234', feedback: { enabled: false } });
  const bridge = await startBridge(cfg, { log: () => {} });
  try {
    const bad = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws`);
    await new Promise((r) => bad.addEventListener('error', r));
    const good = new WebSocket(`ws://127.0.0.1:${bridge.port}/ws?pin=1234`);
    await new Promise((r) => good.addEventListener('open', r));
    good.close();
  } finally {
    await bridge.close();
  }
});
