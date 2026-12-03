// The boards PocketFlash knows how to build for and flash.
// `examples` picks the starter programs (it defaults to `language`); `monitorBaud` is the Monitor tab's starting baud rate.

export const BOARDS = [
  {
    id: 'uno',
    name: 'Arduino Uno',
    family: 'avr',
    method: 'stk500v1',
    language: 'arduino',
    fqbn: 'arduino:avr:uno',
    baud: 115200,
    monitorBaud: 9600,
    pageSize: 128,
    maxSize: 32256, // 32 KB minus the 512-byte Optiboot bootloader
    signature: [0x1e, 0x95, 0x0f], // ATmega328P
    fileTypes: ['.hex'],
    connect: 'Plug the Uno in with its USB cable.',
  },
  {
    id: 'nano',
    name: 'Arduino Nano',
    family: 'avr',
    method: 'stk500v1',
    language: 'arduino',
    fqbn: 'arduino:avr:nano:cpu=atmega328',
    baud: 115200,
    monitorBaud: 9600,
    pageSize: 128,
    maxSize: 30720,
    signature: [0x1e, 0x95, 0x0f],
    fileTypes: ['.hex'],
    connect: 'Plug the Nano in. Most clones use a CH340 USB chip, which PocketFlash supports.',
  },
  {
    id: 'nano-old',
    name: 'Arduino Nano (old bootloader)',
    family: 'avr',
    method: 'stk500v1',
    language: 'arduino',
    fqbn: 'arduino:avr:nano:cpu=atmega328old',
    baud: 57600,
    monitorBaud: 9600,
    pageSize: 128,
    maxSize: 30720, // the old bootloader takes 2 KB
    signature: [0x1e, 0x95, 0x0f],
    fileTypes: ['.hex'],
    connect: "Use this if flashing as a normal Nano fails. Many clones still ship the old bootloader.",
  },
  {
    id: 'mega',
    name: 'Arduino Mega 2560',
    family: 'avr',
    method: 'stk500v2',
    language: 'arduino',
    fqbn: 'arduino:avr:mega:cpu=atmega2560',
    baud: 115200,
    monitorBaud: 9600,
    pageSize: 256,
    maxSize: 253952, // 256 KB minus the 8 KB bootloader
    signature: [0x1e, 0x98, 0x01], // ATmega2560
    fileTypes: ['.hex'],
    connect: 'Plug the Mega in with its USB cable.',
  },
  {
    id: 'esp32',
    name: 'ESP32 Dev Module',
    family: 'esp32',
    method: 'esp32',
    language: 'arduino',
    fqbn: 'esp32:esp32:esp32',
    examples: 'esp32',
    chip: 'ESP32',
    baud: 115200,
    monitorBaud: 115200,
    flashSize: 4 * 1024 * 1024,
    fileTypes: ['.bin'],
    connect: 'Plug the ESP32 in. If flashing doesn\'t start, hold the BOOT button until it does.',
  },
  {
    id: 'pico',
    name: 'Raspberry Pi Pico',
    family: 'rp2040',
    method: 'picoboot',
    language: 'c',
    sdkBoard: 'pico',
    baud: 115200,
    monitorBaud: 115200,
    fileTypes: ['.uf2'],
    connect: 'Hold the BOOTSEL button while you plug the Pico in, then let go.',
  },
  {
    id: 'pico2',
    name: 'Raspberry Pi Pico 2',
    family: 'rp2350',
    method: 'picoboot',
    language: 'c',
    sdkBoard: 'pico2',
    baud: 115200,
    monitorBaud: 115200,
    fileTypes: ['.uf2'],
    connect: 'Hold the BOOTSEL button while you plug the Pico 2 in, then let go.',
  },
];

export const examplesFor = board => board.examples || board.language;

export const boardById = id => BOARDS.find(b => b.id === id) || BOARDS[0];
