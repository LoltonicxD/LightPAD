import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeMessage, decodePacket } from '../bridge/osc.js';

test('encodes a fader message byte for byte', () => {
  const buf = encodeMessage('/Page1/Fader201', [{ type: 'f', value: 50 }]);
  // "/Page1/Fader201" is 15 chars -> 16 bytes with the null; ",f" -> 4 bytes; float -> 4 bytes
  assert.equal(buf.length, 24);
  assert.equal(buf.toString('ascii', 0, 15), '/Page1/Fader201');
  assert.equal(buf[15], 0);
  assert.equal(buf.toString('ascii', 16, 18), ',f');
  assert.equal(buf.readFloatBE(20), 50);
});

test('round-trips strings, ints, floats and booleans', () => {
  const args = [
    { type: 's', value: 'Go+ Page 1.201' },
    { type: 'i', value: -42 },
    { type: 'f', value: 63.5 },
    { type: 'T', value: true },
    { type: 'F', value: false },
  ];
  const [msg] = decodePacket(encodeMessage('/cmd', args));
  assert.equal(msg.address, '/cmd');
  assert.deepEqual(msg.args, args);
});

test('pads strings whose length is a multiple of 4', () => {
  const buf = encodeMessage('/abc', []); // 4 chars needs a full extra null word
  assert.equal(buf.length, 8 + 4);
  assert.deepEqual(decodePacket(buf), [{ address: '/abc', args: [] }]);
});

test('decodes bundles into flat messages', () => {
  const a = encodeMessage('/a', [{ type: 'i', value: 1 }]);
  const b = encodeMessage('/b', [{ type: 's', value: 'x' }]);
  const head = Buffer.alloc(16);
  head.write('#bundle');
  const size = (n) => { const s = Buffer.alloc(4); s.writeInt32BE(n); return s; };
  const bundle = Buffer.concat([head, size(a.length), a, size(b.length), b]);
  const msgs = decodePacket(bundle);
  assert.deepEqual(msgs.map((m) => m.address), ['/a', '/b']);
  assert.equal(msgs[1].args[0].value, 'x');
});

test('rejects invalid addresses', () => {
  assert.throws(() => encodeMessage('Page1', []));
});
