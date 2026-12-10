// Connects to QEMU's serial port, prints what the board says for a while, sends "hello esp32", prints more.
import net from 'node:net';
const [port, ms = '5000'] = process.argv.slice(2);
const sock = net.connect(Number(port), '127.0.0.1');
let out = '';
sock.on('data', b => (out += b.toString('latin1')));
sock.on('error', e => console.log('socket error', e.message));
await new Promise(r => setTimeout(r, Number(ms)));
sock.write('hello esp32\n');
await new Promise(r => setTimeout(r, 1500));
console.log(out.split('\n').filter(l => !/^\s*$/.test(l)).slice(-30).join('\n'));
process.exit(0);
