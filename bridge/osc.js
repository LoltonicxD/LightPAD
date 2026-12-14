// Minimal OSC 1.0 encoder/decoder (UDP packets), no dependencies.
// Supported argument types: i (int32), f (float32), s (string), T, F.

function pad4(n) {
  return (4 - (n % 4)) % 4;
}

function encodeString(str) {
  const raw = Buffer.from(str, 'utf8');
  // At least one null terminator, then pad to a multiple of 4.
  const len = raw.length + 1;
  const buf = Buffer.alloc(len + pad4(len));
  raw.copy(buf);
  return buf;
}

/**
 * Encode an OSC message.
 * @param {string} address e.g. "/Page1/Fader201"
 * @param {Array<{type: 'i'|'f'|'s'|'T'|'F', value?: any}>} args
 * @returns {Buffer}
 */
export function encodeMessage(address, args = []) {
  if (typeof address !== 'string' || !address.startsWith('/')) {
    throw new Error(`Invalid OSC address: ${address}`);
  }
  const parts = [encodeString(address)];
  let tags = ',';
  const data = [];
  for (const arg of args) {
    switch (arg.type) {
      case 'i': {
        const b = Buffer.alloc(4);
        b.writeInt32BE(Math.trunc(Number(arg.value)) | 0);
        data.push(b);
        break;
      }
      case 'f': {
        const b = Buffer.alloc(4);
        b.writeFloatBE(Number(arg.value));
        data.push(b);
        break;
      }
      case 's':
        data.push(encodeString(String(arg.value)));
        break;
      case 'T':
      case 'F':
        break;
      default:
        throw new Error(`Unsupported OSC type: ${arg.type}`);
    }
    tags += arg.type;
  }
  parts.push(encodeString(tags), ...data);
  return Buffer.concat(parts);
}

function readString(buf, offset) {
  let end = offset;
  while (end < buf.length && buf[end] !== 0) end++;
  if (end >= buf.length) throw new Error('Unterminated OSC string');
  const value = buf.toString('utf8', offset, end);
  const next = end + 1;
  return { value, offset: next + pad4(next) };
}

function decodeMessage(buf) {
  let { value: address, offset } = readString(buf, 0);
  const args = [];
  if (offset >= buf.length) return { address, args };
  const tagRes = readString(buf, offset);
  offset = tagRes.offset;
  const tags = tagRes.value;
  if (!tags.startsWith(',')) return { address, args };
  for (const t of tags.slice(1)) {
    switch (t) {
      case 'i':
        args.push({ type: 'i', value: buf.readInt32BE(offset) });
        offset += 4;
        break;
      case 'f':
        args.push({ type: 'f', value: buf.readFloatBE(offset) });
        offset += 4;
        break;
      case 's': {
        const s = readString(buf, offset);
        args.push({ type: 's', value: s.value });
        offset = s.offset;
        break;
      }
      case 'T':
        args.push({ type: 'T', value: true });
        break;
      case 'F':
        args.push({ type: 'F', value: false });
        break;
      default:
        // Unknown type: stop parsing rather than misread the rest.
        return { address, args };
    }
  }
  return { address, args };
}

/**
 * Decode an OSC packet (message or bundle) into a flat list of messages.
 * @param {Buffer} buf
 * @returns {Array<{address: string, args: Array<{type: string, value: any}>}>}
 */
export function decodePacket(buf) {
  if (buf.length >= 8 && buf.toString('ascii', 0, 7) === '#bundle') {
    const out = [];
    let offset = 16; // "#bundle\0" + 8-byte timetag
    while (offset + 4 <= buf.length) {
      const size = buf.readInt32BE(offset);
      offset += 4;
      out.push(...decodePacket(buf.subarray(offset, offset + size)));
      offset += size;
    }
    return out;
  }
  return [decodeMessage(buf)];
}
