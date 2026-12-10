import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Picoboot, flashUf2, chipOf } from '../web/js/flash/picoboot.js';
import { FAMILY } from '../web/js/flash/uf2.js';
import { FakeBootrom } from './models/fake-bootrom.js';
import { makeUf2 } from './models/uf2-builder.js';

const image = Uint8Array.from({ length: 10000 }, (_, i) => (i * 13) & 0xff);

async function connect(device) {
  const pb = new Picoboot(device);
  await pb.open();
  return pb;
}

test('recognises RP2040 and RP2350 boot devices', () => {
  assert.equal(chipOf({ vendorId: 0x2e8a, productId: 0x0003 }), 'RP2040');
  assert.equal(chipOf({ vendorId: 0x2e8a, productId: 0x000f }), 'RP2350');
  assert.equal(chipOf({ vendorId: 0x2e8a, productId: 0x000a }), null); // a running Pico's serial port
});

test('flashes a UF2 to an RP2040, checks it and reboots', async () => {
  const rom = new FakeBootrom();
  const progress = [];
  await flashUf2(await connect(rom), makeUf2(image), { onProgress: p => progress.push(p) });
  assert.deepEqual([...rom.flash.subarray(0, image.length)], [...image]);
  assert.deepEqual(rom.rebooted, { pc: 0, sp: 0, delay: 500 });
  assert.equal(progress.at(-1), 1);
  assert.equal(rom.commands[0], 0x01, 'asks for exclusive access first');
});

test('uses REBOOT2 on an RP2350 and skips the absolute-family block', async () => {
  const rom = new FakeBootrom({ productId: 0x000f });
  const extra = [{ address: 0x10ffff00, data: new Uint8Array(256), family: FAMILY.ABSOLUTE }];
  await flashUf2(await connect(rom), makeUf2(image, { family: FAMILY.RP2350_ARM_S, extraBlocks: extra }));
  assert.deepEqual([...rom.flash.subarray(0, image.length)], [...image]);
  assert.deepEqual(rom.rebooted, { flags: 0, delay: 500 });
});

test('refuses a Pico 2 file on a Pico', async () => {
  const rom = new FakeBootrom();
  await assert.rejects(flashUf2(await connect(rom), makeUf2(image, { family: FAMILY.RP2350_ARM_S })), /not for the RP2040/);
});

test('refuses a Pico file on a Pico 2', async () => {
  const rom = new FakeBootrom({ productId: 0x000f });
  await assert.rejects(flashUf2(await connect(rom), makeUf2(image)), /not for the RP2350/);
});

test('asks a running Pico to restart in BOOTSEL through its reset interface', async () => {
  const { requestBootsel } = await import('../web/js/flash/picoboot.js');
  const sent = [];
  const running = {
    vendorId: 0x2e8a,
    productId: 0x000a,
    opened: false,
    configuration: null,
    async open() {
      this.opened = true;
    },
    async selectConfiguration() {
      this.configuration = {
        interfaces: [
          { interfaceNumber: 0, alternates: [{ interfaceClass: 0x02, interfaceSubclass: 0x02, interfaceProtocol: 0 }] },
          { interfaceNumber: 1, alternates: [{ interfaceClass: 0x0a, interfaceSubclass: 0, interfaceProtocol: 0 }] },
          { interfaceNumber: 2, alternates: [{ interfaceClass: 0xff, interfaceSubclass: 0x00, interfaceProtocol: 0x01 }] },
        ],
      };
    },
    async claimInterface() {},
    async controlTransferOut(setup) {
      sent.push(setup);
      // like the Pico SDK under TinyUSB: vendor requests go to an app-wide callback that stalls this one;
      // class requests reach the reset interface, which reboots before answering
      if (setup.requestType === 'vendor') return { status: 'stall' };
      throw new Error('device disconnected');
    },
    async close() {},
  };
  assert.equal(await requestBootsel(running), true);
  assert.deepEqual(sent, [{ requestType: 'class', recipient: 'interface', request: 0x01, value: 0, index: 2 }]);
  assert.equal(await requestBootsel({ vendorId: 0x2e8a, productId: 0x0003 }), false, 'a board already in BOOTSEL is left alone');
});
