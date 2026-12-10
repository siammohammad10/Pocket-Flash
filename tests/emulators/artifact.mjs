// Turns the build server's JSON (from `node server.js --build <board>`) into the file it carries.
// Usage: node artifact.mjs out-file < result.json
import { readFileSync, writeFileSync } from 'node:fs';
const result = JSON.parse(readFileSync(0, 'utf8'));
if (!result.ok) {
  console.error(result.error, result.log || '');
  process.exit(1);
}
writeFileSync(process.argv[2], Buffer.from(result.artifact, 'base64'));
console.log(`${process.argv[2]}: ${result.filename}`);
