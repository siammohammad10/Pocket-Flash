import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ch34x, Ftdi, Cp210x, CdcAcm, driverFor } from '../web/js/usb/drivers.js';

// Known register values, as captured from the Linux drivers talking to real chips.
test('CH340 baud registers', () => {
  assert.deepEqual(Ch34x.baudRegisters(115200), { reg1312: 0xcc83, reg0f2c: 0x08 });
  assert.deepEqual(Ch34x.baudRegisters(9600), { reg1312: 0xb282, reg0f2c: 0x0c });
  assert.deepEqual(Ch34x.baudRegisters(921600), { reg1312: 0xf387, reg0f2c: 0x00 });
});

test('FTDI FT232R baud divisors', () => {
  assert.deepEqual(Ftdi.baudDivisor(115200, 'FT232R'), { value: 0x001a, index: 0 });
  assert.deepEqual(Ftdi.baudDivisor(9600, 'FT232R'), { value: 0x4138, index: 0 });
  assert.deepEqual(Ftdi.baudDivisor(57600, 'FT232R'), { value: 0xc034, index: 0 }); // 52 + 1/8
  assert.deepEqual(Ftdi.baudDivisor(3000000, 'FT232R'), { value: 0, index: 0 });
});

test('FTDI high-speed chips use the 12 MHz clock and put the port in the index', () => {
  const { value, index } = Ftdi.baudDivisor(115200, 'FT2232H', 1);
  // 12 MHz / 115200 = 104.17, so a divisor of 104 plus 1/8
  assert.equal(value, 104 | (3 << 14));
  assert.equal(index, (0x2 << 8) | 1);
});

test('FTDI status bytes are removed from every packet', () => {
  const packet = (a, b) => [0x31, 0x60, ...new Array(62).fill(a)].slice(0, 64).map((x, i) => (i >= 2 && i < 4 ? b : x));
  const raw = Uint8Array.from([...packet(7, 1), 0x31, 0x60, 9, 9]);
  const clean = Ftdi.stripStatus(raw, 64);
  assert.equal(clean.length, 62 + 2);
  assert.equal(clean[0], 1);
  assert.deepEqual([...clean.slice(-2)], [9, 9]);
});

// A recording stand-in for a WebUSB device.
function fakeDevice({ vendorId, productId, interfaces, versionMajor = 6 }) {
  const calls = [];
  return {
    calls,
    vendorId,
    productId,
    deviceVersionMajor: versionMajor,
    opened: false,
    configuration: null,
    async open() {
      this.opened = true;
    },
    async selectConfiguration() {
      this.configuration = { interfaces };
    },
    async claimInterface(n) {
      calls.push(['claim', n]);
    },
    async controlTransferOut(setup, data) {
      calls.push(['control', setup.requestType, setup.recipient, setup.request, setup.value, setup.index, data ? [...data] : null]);
      return { status: 'ok' };
    },
    transferIn: () => new Promise(() => {}), // nothing arrives
    async transferOut() {
      return { status: 'ok' };
    },
    async close() {},
  };
}
const bulk = n => [
  { endpointNumber: n, direction: 'in', type: 'bulk', packetSize: 64 },
  { endpointNumber: n, direction: 'out', type: 'bulk', packetSize: 64 },
];

test('picks the CH340 driver and sends its setup sequence', async () => {
  const device = fakeDevice({ vendorId: 0x1a86, productId: 0x7523, interfaces: [{ interfaceNumber: 0, alternates: [{ interfaceClass: 0xff, endpoints: bulk(2) }] }] });
  const port = await driverFor(device);
  assert.ok(port instanceof Ch34x);
  await port.open(115200);
  const requests = device.calls.filter(c => c[0] === 'control').map(c => [c[3], c[4], c[5]]);
  assert.deepEqual(requests[0], [0xa1, 0, 0]);
  assert.deepEqual(requests[1], [0x9a, 0x1312, 0xcc83]);
  assert.deepEqual(requests.at(-1), [0xa4, ~0x60 & 0xffff, 0]); // DTR and RTS on
});

test('picks CDC-ACM for an Arduino Uno and sets 115200 8N1', async () => {
  const device = fakeDevice({
    vendorId: 0x2341,
    productId: 0x0043,
    interfaces: [
      { interfaceNumber: 0, alternates: [{ interfaceClass: 0x02, interfaceSubclass: 0x02, endpoints: [] }] },
      { interfaceNumber: 1, alternates: [{ interfaceClass: 0x0a, endpoints: bulk(3) }] },
    ],
  });
  const port = await driverFor(device);
  assert.ok(port instanceof CdcAcm);
  await port.open(115200);
  const lineCoding = device.calls.find(c => c[0] === 'control' && c[3] === 0x20);
  assert.deepEqual(lineCoding[6], [0x00, 0xc2, 0x01, 0x00, 0, 0, 8]);
  assert.equal(lineCoding[5], 0, 'sent to the control interface');
  await port.setSignals({ dtr: false, rts: false });
  assert.deepEqual(device.calls.at(-1).slice(3, 5), [0x22, 0]);
});

test('picks CP210x for a CP2102', async () => {
  const device = fakeDevice({ vendorId: 0x10c4, productId: 0xea60, interfaces: [{ interfaceNumber: 0, alternates: [{ interfaceClass: 0xff, endpoints: bulk(1) }] }] });
  const port = await driverFor(device);
  assert.ok(port instanceof Cp210x);
  await port.open(115200);
  const baud = device.calls.find(c => c[0] === 'control' && c[3] === 0x1e);
  assert.deepEqual(baud[6], [0x00, 0xc2, 0x01, 0x00]);
});

test('reads the FTDI chip type from the device version', () => {
  assert.equal(Ftdi.chipType({ deviceVersionMajor: 6 }), 'FT232R');
  assert.equal(Ftdi.chipType({ deviceVersionMajor: 7 }), 'FT2232H');
  assert.equal(Ftdi.chipType({ deviceVersionMajor: 9 }), 'FT232H');
});

test('sets even parity on every kind of USB-serial chip, for the MSP430 bootloader', async () => {
  const vendor = n => [{ interfaceNumber: 0, alternates: [{ interfaceClass: 0xff, endpoints: bulk(n) }] }];
  const control = (device, request) => device.calls.filter(c => c[0] === 'control' && c[3] === request).at(-1);

  const ch340 = fakeDevice({ vendorId: 0x1a86, productId: 0x7523, interfaces: vendor(2) });
  await (await driverFor(ch340)).open(9600, { parity: 'even' });
  const lcr = ch340.calls.find(c => c[0] === 'control' && c[3] === 0x9a && c[4] === 0x2518);
  assert.equal(lcr[5], 0xdb, 'CH340 line control 0xDB');
  assert.equal(Ch34x.lineControl('none'), 0xc3);

  const cp = fakeDevice({ vendorId: 0x10c4, productId: 0xea60, interfaces: vendor(1) });
  await (await driverFor(cp)).open(9600, { parity: 'even' });
  assert.equal(control(cp, 0x03)[4], 0x0820, 'CP210x SET_LINE_CTL');

  const ftdi = fakeDevice({ vendorId: 0x0403, productId: 0x6001, interfaces: vendor(1) });
  await (await driverFor(ftdi)).open(9600, { parity: 'even' });
  assert.equal(control(ftdi, 0x04)[4], 0x0208, 'FTDI SET_DATA');

  const cdc = fakeDevice({
    vendorId: 0x2341,
    productId: 0x0043,
    interfaces: [
      { interfaceNumber: 0, alternates: [{ interfaceClass: 0x02, interfaceSubclass: 0x02, endpoints: [] }] },
      { interfaceNumber: 1, alternates: [{ interfaceClass: 0x0a, endpoints: bulk(3) }] },
    ],
  });
  const port = await driverFor(cdc);
  await port.open(9600, { parity: 'even' });
  assert.equal(control(cdc, 0x20)[6][5], 2, 'CDC line coding parity byte');
  await port.setBaudRate(115200);
  assert.equal(control(cdc, 0x20)[6][5], 2, 'changing the baud rate keeps the parity');

  await assert.rejects((await driverFor(fakeDevice({ vendorId: 0x10c4, productId: 0xea60, interfaces: vendor(1) }))).open(9600, { parity: 'mark' }), /Unknown parity/);
});
