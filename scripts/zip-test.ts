/**
 * Low-memory zip writer/reader test. Run: npx tsx scripts/zip-test.ts
 * Checks that JSZip and the system unzip read our files, and that we read
 * JSZip's (stored and compressed), byte for byte.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { makeZip, openZip } from '../src/zipfile';

const rand = (n: number) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = (i * 7919 + (i >> 5)) & 0xff; return b; };
const files = [
  { name: 'journal.json', data: new Blob([JSON.stringify({ hello: 'wörld ✓' })]) },
  { name: 'media/a.jpg', data: new Blob([rand(10)]) },
  { name: 'media/big.mp4', data: new Blob([rand(9 * 1024 * 1024 + 3)]) },
  { name: 'media/empty.bin', data: new Blob([]) },
];
let last = 0;
const ours = await makeZip(files, (d, t) => { assert.ok(d >= last && d <= t); last = d; });
assert.equal(last, files.reduce((n, f) => n + f.data.size, 0));

// JSZip reads ours (and checks the CRCs).
const jz = await JSZip.loadAsync(await ours.arrayBuffer(), { checkCRC32: true });
for (const f of files) assert.deepEqual(new Uint8Array(await jz.file(f.name)!.async('uint8array')), new Uint8Array(await f.data.arrayBuffer()), f.name);

// The system unzip agrees.
const dir = mkdtempSync(join(tmpdir(), 'zip-'));
writeFileSync(join(dir, 'b.zip'), new Uint8Array(await ours.arrayBuffer()));
const out = execFileSync('unzip', ['-t', join(dir, 'b.zip')]).toString();
assert.match(out, /No errors detected/);

// We read ours, and JSZip's stored and compressed files.
for (const [label, zipBlob] of [
  ['ours', ours],
  ['jszip stored', await (() => { const z = new JSZip(); files.forEach((f) => z.file(f.name, f.data.arrayBuffer())); return z.generateAsync({ type: 'blob' }); })()],
  ['jszip deflate', await (() => { const z = new JSZip(); files.forEach((f) => z.file(f.name, f.data.arrayBuffer())); return z.generateAsync({ type: 'blob', compression: 'DEFLATE' }); })()],
] as const) {
  const r = await openZip(zipBlob as Blob);
  for (const f of files) {
    const b = await r.blob(f.name, 'x/y');
    assert.ok(b, `${label} ${f.name}`);
    assert.equal(b!.type, 'x/y');
    assert.deepEqual(new Uint8Array(await b!.arrayBuffer()), new Uint8Array(await f.data.arrayBuffer()), `${label} ${f.name}`);
  }
  assert.equal(await r.text('journal.json'), JSON.stringify({ hello: 'wörld ✓' }));
  assert.equal(await r.blob('nope'), null);
}
await assert.rejects(openZip(new Blob(['not a zip at all'])));
console.log('zip test passed');
