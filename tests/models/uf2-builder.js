// Builds UF2 files for the tests, the same way the Pico SDK lays them out.
import { UF2 } from '../../web/js/flash/uf2.js';

export function makeUf2(image, { address = 0x10000000, family = 0xe48bff56, payload = 256, extraBlocks = [] } = {}) {
  const items = [];
  for (let o = 0; o < image.length; o += payload) items.push({ address: address + o, data: image.subarray(o, o + payload), family });
  items.push(...extraBlocks);
  const out = new Uint8Array(items.length * 512);
  const view = new DataView(out.buffer);
  items.forEach((item, i) => {
    const b = i * 512;
    view.setUint32(b, UF2.MAGIC_START0, true);
    view.setUint32(b + 4, UF2.MAGIC_START1, true);
    view.setUint32(b + 8, (item.flags ?? 0) | UF2.FLAG_FAMILY_ID, true);
    view.setUint32(b + 12, item.address, true);
    view.setUint32(b + 16, item.data.length, true);
    view.setUint32(b + 20, i, true);
    view.setUint32(b + 24, items.length, true);
    view.setUint32(b + 28, item.family, true);
    out.set(item.data, b + 32);
    view.setUint32(b + 508, UF2.MAGIC_END, true);
  });
  return out;
}
