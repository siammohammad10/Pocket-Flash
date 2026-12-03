// UF2, the file format the Pico SDK produces. A UF2 file is a list of 512-byte blocks,
// each carrying up to 476 bytes of data and the flash address it belongs at.

export const UF2 = {
  MAGIC_START0: 0x0a324655,
  MAGIC_START1: 0x9e5d5157,
  MAGIC_END: 0x0ab16f30,
  FLAG_NOT_MAIN_FLASH: 0x00000001,
  FLAG_FAMILY_ID: 0x00002000,
};

export const FAMILY = {
  RP2040: 0xe48bff56,
  ABSOLUTE: 0xe48bff57,
  DATA: 0xe48bff58,
  RP2350_ARM_S: 0xe48bff59,
  RP2350_RISCV: 0xe48bff5a,
  RP2350_ARM_NS: 0xe48bff5b,
};

export class Uf2Error extends Error {
  constructor(message) {
    super(message);
    this.name = 'Uf2Error';
  }
}

/**
 * Parses a UF2 file. Returns { blocks: [{ address, data, family }], families }.
 * Blocks marked "not main flash" are skipped.
 */
export function parseUf2(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length === 0 || bytes.length % 512 !== 0) {
    throw new Uf2Error(`A UF2 file is made of 512-byte blocks, but this one is ${bytes.length} bytes.`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const blocks = [];
  const families = new Set();

  for (let offset = 0; offset < bytes.length; offset += 512) {
    const u32 = at => view.getUint32(offset + at, true);
    if (u32(0) !== UF2.MAGIC_START0 || u32(4) !== UF2.MAGIC_START1 || u32(508) !== UF2.MAGIC_END) {
      throw new Uf2Error(`Block ${offset / 512} doesn't look like UF2.`);
    }
    const flags = u32(8);
    const address = u32(12);
    const size = u32(16);
    const family = flags & UF2.FLAG_FAMILY_ID ? u32(28) : null;
    if (size > 476) throw new Uf2Error(`Block ${offset / 512} claims ${size} bytes of data; the most is 476.`);
    if (flags & UF2.FLAG_NOT_MAIN_FLASH) continue;
    if (family !== null) families.add(family);
    blocks.push({ address, data: bytes.slice(offset + 32, offset + 32 + size), family });
  }
  return { blocks, families: [...families] };
}

/**
 * Turns UF2 blocks for one chip family into flash pages: a Map from page address to a
 * full page of bytes (unwritten bytes are 0xFF). Pages must be written whole on RP2040 and RP2350.
 */
export function toPages(blocks, { family, pageSize = 256, flashStart = 0x10000000, flashSize = 16 * 1024 * 1024 } = {}) {
  const pages = new Map();
  for (const block of blocks) {
    if (family !== undefined && block.family !== null && block.family !== family) continue;
    for (let i = 0; i < block.data.length; i++) {
      const address = block.address + i;
      if (address < flashStart || address >= flashStart + flashSize) {
        throw new Uf2Error(`Address 0x${address.toString(16)} is outside flash.`);
      }
      const pageAddress = address - ((address - flashStart) % pageSize);
      let page = pages.get(pageAddress);
      if (!page) {
        page = new Uint8Array(pageSize).fill(0xff);
        pages.set(pageAddress, page);
      }
      page[address - pageAddress] = block.data[i];
    }
  }
  return new Map([...pages.entries()].sort((a, b) => a[0] - b[0]));
}

/** The 4 KB sectors that have to be erased before writing these pages, merged into ranges. */
export function sectorRanges(pageAddresses, sectorSize = 4096) {
  const sectors = [...new Set(pageAddresses.map(a => a - (a % sectorSize)))].sort((a, b) => a - b);
  const ranges = [];
  for (const s of sectors) {
    const last = ranges[ranges.length - 1];
    if (last && last.address + last.size === s) last.size += sectorSize;
    else ranges.push({ address: s, size: sectorSize });
  }
  return ranges;
}
