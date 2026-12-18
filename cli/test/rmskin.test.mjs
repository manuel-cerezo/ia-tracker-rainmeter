import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { buildRmskin } from '../../tools/build-rmskin.mjs';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

// Lee el directorio central del ZIP y devuelve { nombre: contenido }.
function unzip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = {};
  for (let index = 0; index < count; index += 1) {
    assert.equal(buffer.readUInt32LE(at), 0x02014b50);
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const body = buffer.subarray(start, start + size);
    files[name] = method === 8 ? inflateRawSync(body) : body;
    at += 46 + nameLength;
  }
  return files;
}

test('el .rmskin lleva solo ficheros versionados y la cola de Rainmeter', async (t) => {
  try {
    execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: ROOT, stdio: 'ignore' });
  } catch {
    t.skip('no es un checkout de git');
    return;
  }
  const dir = await mkdtemp(join(tmpdir(), 'ia-tracker-rmskin-'));
  try {
    const { path } = await buildRmskin({ out: join(dir, 'IA-Tracker.rmskin') });
    const file = await readFile(path);
    const footer = file.subarray(file.length - 16);
    assert.equal(footer.toString('latin1', 8), '\0RMSKIN\0');
    const zipSize = Number(footer.readBigInt64LE(0));
    assert.equal(zipSize, file.length - 16);

    const files = unzip(file.subarray(0, zipSize));
    assert.match(files['RMSKIN.ini'].toString('utf8'), /Load=IA-Tracker\\IA-Tracker\.ini/);
    const ini = await readFile(join(ROOT, 'IA-Tracker', 'IA-Tracker.ini'));
    assert.deepEqual(files['Skins/IA-Tracker/IA-Tracker.ini'], ini);
    for (const name of Object.keys(files)) {
      assert.ok(name === 'RMSKIN.ini' || name.startsWith('Skins/IA-Tracker/'), name);
      assert.ok(!/(?:^|\/)(?:\.env|vars\.txt)$/.test(name), `no debe incluir ${name}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
