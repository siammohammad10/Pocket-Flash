// Intel HEX, the file format arduino-cli and avr-gcc produce.
// Each line is ":" + byte count + address + record type + data + checksum, all in hex.

export class HexError extends Error {
  constructor(line, message) {
    super(`Line ${line}: ${message}`);
    this.name = 'HexError';
  }
}

/**
 * Parses Intel HEX text into one memory image starting at address 0.
 * Gaps are filled with 0xFF, the value of erased flash.
 * Returns { data, size, segments }: size is the end of the highest byte written, and segments lists the
 * ranges the file fills, for chips whose bootloader writes only what's given (the MSP430).
 */
export function parseIntelHex(text, { maxSize = 16 * 1024 * 1024 } = {}) {
  const writes = [];
  let base = 0;
  let end = 0;
  let sawEnd = false;
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const n = i + 1;
    if (sawEnd) throw new HexError(n, 'data after the end-of-file record');
    if (line[0] !== ':') throw new HexError(n, 'every line must start with ":"');
    if ((line.length - 1) % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(line.slice(1))) {
      throw new HexError(n, 'not valid hexadecimal');
    }
    const bytes = new Uint8Array((line.length - 1) / 2);
    for (let b = 0; b < bytes.length; b++) bytes[b] = parseInt(line.substr(1 + b * 2, 2), 16);
    if (bytes.length < 5) throw new HexError(n, 'record is too short');

    const count = bytes[0];
    if (bytes.length !== count + 5) throw new HexError(n, `says ${count} data bytes but has ${bytes.length - 5}`);
    const sum = bytes.reduce((a, b) => a + b, 0) & 0xff;
    if (sum !== 0) throw new HexError(n, 'checksum does not match');

    const address = (bytes[1] << 8) | bytes[2];
    const type = bytes[3];
    const data = bytes.subarray(4, 4 + count);

    switch (type) {
      case 0x00: {
        const at = base + address;
        if (at + count > maxSize) throw new HexError(n, `address 0x${at.toString(16)} is past the end of flash`);
        writes.push({ at, data });
        end = Math.max(end, at + count);
        break;
      }
      case 0x01:
        sawEnd = true;
        break;
      case 0x02: // extended segment address: base = value * 16
        base = ((data[0] << 8) | data[1]) * 16;
        break;
      case 0x04: // extended linear address: upper 16 bits
        base = ((data[0] << 8) | data[1]) * 0x10000;
        break;
      case 0x03:
      case 0x05:
        break; // start addresses; the bootloader doesn't need them
      default:
        throw new HexError(n, `unknown record type ${type}`);
    }
  }
  if (!sawEnd) throw new HexError(lines.length, 'missing the end-of-file record (:00000001FF)');

  const image = new Uint8Array(end).fill(0xff);
  for (const w of writes) image.set(w.data, w.at);
  return { data: image, size: end, segments: segmentsOf(writes) };
}

/** The address ranges the file actually fills, merged where they touch: [{ at, data }]. */
function segmentsOf(writes) {
  const sorted = [...writes].sort((a, b) => a.at - b.at);
  const ranges = [];
  for (const w of sorted) {
    const last = ranges.at(-1);
    if (last && w.at <= last.end) last.end = Math.max(last.end, w.at + w.data.length);
    else ranges.push({ at: w.at, end: w.at + w.data.length });
  }
  const image = new Map();
  for (const w of writes) w.data.forEach((b, i) => image.set(w.at + i, b));
  return ranges.map(r => ({ at: r.at, data: Uint8Array.from({ length: r.end - r.at }, (_, i) => image.get(r.at + i)) }));
}
