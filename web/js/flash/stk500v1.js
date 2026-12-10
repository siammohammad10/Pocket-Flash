// Flashing Arduino Uno and Nano boards through their bootloader (Optiboot or the older ATmegaBOOT).
// They speak STK500 version 1, the same protocol avrdude uses with "-c arduino".

import { sleep, hexBytes, TimeoutError } from '../bytes.js';

export const STK = {
  OK: 0x10,
  INSYNC: 0x14,
  CRC_EOP: 0x20,
  GET_SYNC: 0x30,
  ENTER_PROGMODE: 0x50,
  LEAVE_PROGMODE: 0x51,
  LOAD_ADDRESS: 0x55,
  PROG_PAGE: 0x64,
  READ_PAGE: 0x74,
  READ_SIGN: 0x75,
};

const FLASH = 0x46; // 'F': page commands act on flash, not EEPROM

export class FlashError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FlashError';
  }
}

/**
 * Resets the board into its bootloader by toggling DTR and RTS, like avrdude does.
 * On Arduino boards DTR reaches the reset pin through a capacitor, so the edge resets the chip.
 */
export async function resetIntoBootloader(conn) {
  await conn.setSignals({ dtr: false, rts: false });
  await sleep(250);
  await conn.setSignals({ dtr: true, rts: true });
  await sleep(50);
  conn.queue.clear();
}

async function command(conn, bytes, replyLength = 0, timeoutMs = 1000) {
  await conn.write(Uint8Array.from(bytes));
  const insync = await conn.queue.read(1, timeoutMs);
  if (insync[0] !== STK.INSYNC) {
    throw new FlashError(`Expected INSYNC (0x14) from the bootloader, got ${hexBytes(insync)}`);
  }
  const reply = replyLength ? await conn.queue.read(replyLength, timeoutMs) : new Uint8Array(0);
  const ok = await conn.queue.read(1, timeoutMs);
  if (ok[0] !== STK.OK) throw new FlashError(`Expected OK (0x10) from the bootloader, got ${hexBytes(ok)}`);
  return reply;
}

/** Sends GET_SYNC until the bootloader answers. The bootloader only listens for about a second after reset. */
export async function sync(conn, attempts = 10) {
  for (let i = 0; i < attempts; i++) {
    conn.queue.clear();
    try {
      await command(conn, [STK.GET_SYNC, STK.CRC_EOP], 0, 200);
      // Syncs sent while the bootloader was still starting wait in the serial buffer, and it answers
      // them all at once. Let those answers arrive, throw them away, and check it's in step, as avrdude does.
      await sleep(100);
      conn.queue.clear();
      await command(conn, [STK.GET_SYNC, STK.CRC_EOP], 0, 500);
      return;
    } catch (e) {
      if (!(e instanceof TimeoutError) && !(e instanceof FlashError)) throw e;
    }
  }
  throw new FlashError(
    "The board's bootloader didn't answer. Check the board type (old Nanos need \"Nano (old bootloader)\"), " +
      'and try pressing the reset button right after you press Flash.',
  );
}

/**
 * Writes `image` (bytes starting at flash address 0) and reads it back to check it.
 * `board` gives pageSize (bytes), maxSize and the expected signature.
 */
export async function flashStk500v1(conn, image, board, { onProgress = () => {}, log = () => {}, verify = true } = {}) {
  if (image.length > board.maxSize) {
    throw new FlashError(`The program is ${image.length} bytes, but the ${board.name} only has room for ${board.maxSize}.`);
  }

  log('Resetting the board into its bootloader');
  await resetIntoBootloader(conn);
  await sync(conn);
  log('Bootloader answered');

  const signature = await command(conn, [STK.READ_SIGN, STK.CRC_EOP], 3);
  log(`Chip signature ${hexBytes(signature)}`);
  if (board.signature && board.signature.some((b, i) => b !== signature[i])) {
    throw new FlashError(
      `This chip's signature is ${hexBytes(signature)}, but the ${board.name} should be ${hexBytes(board.signature)}. ` +
        'Pick the right board and try again.',
    );
  }

  await command(conn, [STK.ENTER_PROGMODE, STK.CRC_EOP]);

  const pageSize = board.pageSize;
  const pages = Math.ceil(image.length / pageSize);
  const total = verify ? pages * 2 : pages;
  let done = 0;

  const pageAt = p => {
    const page = new Uint8Array(pageSize).fill(0xff);
    page.set(image.subarray(p * pageSize, (p + 1) * pageSize));
    return page;
  };
  const loadAddress = async byteAddress => {
    const word = byteAddress >> 1; // AVR flash is addressed in 16-bit words
    await command(conn, [STK.LOAD_ADDRESS, word & 0xff, (word >> 8) & 0xff, STK.CRC_EOP]);
  };

  log(`Writing ${image.length} bytes (${pages} pages of ${pageSize})`);
  for (let p = 0; p < pages; p++) {
    await loadAddress(p * pageSize);
    await command(conn, [STK.PROG_PAGE, pageSize >> 8, pageSize & 0xff, FLASH, ...pageAt(p), STK.CRC_EOP], 0, 2000);
    onProgress(++done / total, 'Writing');
  }

  if (verify) {
    log('Reading it back to check');
    for (let p = 0; p < pages; p++) {
      await loadAddress(p * pageSize);
      const read = await command(conn, [STK.READ_PAGE, pageSize >> 8, pageSize & 0xff, FLASH, STK.CRC_EOP], pageSize);
      const expected = pageAt(p);
      for (let i = 0; i < pageSize; i++) {
        if (read[i] !== expected[i]) {
          throw new FlashError(
            `Check failed at address 0x${(p * pageSize + i).toString(16)}: wrote ${hexBytes([expected[i]])}, read ${hexBytes([read[i]])}`,
          );
        }
      }
      onProgress(++done / total, 'Checking');
    }
  }

  await command(conn, [STK.LEAVE_PROGMODE, STK.CRC_EOP]);
  log('Done. The board is running your program.');
}
