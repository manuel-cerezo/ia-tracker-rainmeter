// Empaqueta la skin como instalador de Rainmeter (.rmskin): un ZIP con
// RMSKIN.ini y Skins/IA-Tracker/..., seguido de una cola de 16 bytes
// (tamano del ZIP en int64 little-endian + "\0RMSKIN\0").
//
//   node tools/build-rmskin.mjs [--out dist/IA-Tracker_0.1.0.rmskin]
//
// Solo entran los ficheros versionados en git: nunca vars.txt, .env ni los
// logos que cada uno anade en su equipo.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { crc32, deflateRawSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKIN = 'IA-Tracker';
// Fecha fija (1 ene 2026) para que dos builds del mismo commit sean identicos.
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
const UTF8_FLAG = 0x0800;

export function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data, { level: 9 });
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBytes, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(UTF8_FLAG, 8);
    central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);

    offset += local.length + nameBytes.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

export function rmskinFooter(zipSize) {
  const footer = Buffer.alloc(16);
  footer.writeBigInt64LE(BigInt(zipSize), 0);
  footer.write('\0RMSKIN\0', 8, 'latin1');
  return footer;
}

function rmskinIni({ version, author }) {
  return [
    '[rmskin]',
    `Name=${SKIN}`,
    `Author=${author}`,
    `Version=${version}`,
    'MinimumRainmeter=4.5.0.0',
    'MinimumWindows=10.0',
    'LoadType=Skin',
    `Load=${SKIN}\\${SKIN}.ini`,
    ''
  ].join('\r\n');
}

export async function buildRmskin({ root = ROOT, out } = {}) {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const skinIni = await readFile(join(root, SKIN, `${SKIN}.ini`), 'utf8');
  const author = /^Author=(.+)$/m.exec(skinIni)?.[1]?.trim() || 'IA-Tracker';
  const tracked = execFileSync('git', ['ls-files', '-z', '--', SKIN], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .sort();
  if (!tracked.length) throw new Error(`git no lista ningun fichero en ${SKIN}/`);
  const entries = [{ name: 'RMSKIN.ini', data: Buffer.from(rmskinIni({ version: pkg.version, author }), 'utf8') }];
  for (const path of tracked) entries.push({ name: `Skins/${path}`, data: await readFile(join(root, path)) });
  const archive = zip(entries);
  const target = resolve(root, out ?? join('dist', `${SKIN}_${pkg.version}.rmskin`));
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, Buffer.concat([archive, rmskinFooter(archive.length)]));
  return { path: target, files: entries.map((entry) => entry.name) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { out: { type: 'string', short: 'o' } } });
  const { path, files } = await buildRmskin({ out: values.out });
  console.log(`${path}\n${files.map((file) => `  ${file}`).join('\n')}`);
}
