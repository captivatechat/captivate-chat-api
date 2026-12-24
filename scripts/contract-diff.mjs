// npm run contract-diff [-- <base>]: the contract diff of sdk-parity spec §5 (memory
// sdk-release-before-publish). Builds test/contract/harness.ts twice, once against the base
// release's src (git ref, default master: 7.1.2) and once against this tree's, runs every Blue-mode
// fixture through each with draws off, and compares what an app gets: every listener call, the
// requests, the send's body and getTranscript()'s entries. With draws off they must be identical,
// but for the one intended addition (spec §3.2): onStep's second argument, { stage }, when the step
// sends one; and the fields 7.3.0 adds to a transcript's entries (ADDED), which 7.2.0 left out. Also
// checks that the base's own .callbacks.json files are unchanged here but for those fields, since
// they are the base's expectations: compared as JSON, everything but the `covers` list the parity
// test reads (spec §6.2), which names wire items and changes no expectation. Exit 1 on any other
// difference.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] ?? 'master';
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const fixtures = join(root, 'test', 'fixtures', 'blue-mode');
const work = mkdtempSync(join(tmpdir(), 'cca-contract-'));

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? '');
    throw new Error(`${command} ${args.join(' ')} failed (${result.status})`);
  }
  return result.stdout;
}

/** A tree of src (the base's or this one's) with this tree's harness, fakes and answers helpers, built. */
function build(name, writeSrc) {
  const dir = join(work, name);
  mkdirSync(join(dir, 'test', 'blue'), { recursive: true });
  writeSrc(dir);
  cpSync(join(root, 'test', 'fakes'), join(dir, 'test', 'fakes'), { recursive: true });
  cpSync(join(root, 'test', 'contract'), join(dir, 'test', 'contract'), { recursive: true });
  for (const file of ['answers.ts', 'helpers.ts']) cpSync(join(root, 'test', 'blue', file), join(dir, 'test', 'blue', file));
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir');
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { target: 'ES6', module: 'commonjs', esModuleInterop: true, strict: true, skipLibCheck: true, resolveJsonModule: true, moduleResolution: 'node', isolatedModules: true, rootDir: '.', outDir: './build' },
      include: ['src/**/*.ts', 'test/contract/*.ts', 'test/blue/*.ts', 'test/fakes/*.ts'],
    })
  );
  run(process.execPath, [tsc, '-p', join(dir, 'tsconfig.json')]);
  const out = run(process.execPath, [join(dir, 'build', 'test', 'contract', 'harness.js'), fixtures]);
  return JSON.parse(out);
}

/** What a transcript's entry gained in 7.3.0, beside a file's `expiresAt`. */
const ADDED = ['offer', 'submission', 'offerResult', 'spoken', 'offline'];

/** A transcript without the fields 7.3.0 added. */
function withoutAdded(transcript) {
  if (!Array.isArray(transcript)) return transcript;
  return transcript.map((entry) => {
    const { files, ...rest } = Object.fromEntries(Object.entries(entry).filter(([name]) => !ADDED.includes(name)));
    return files ? { ...rest, files: files.map(({ expiresAt, ...file }) => file) } : rest;
  });
}

/** A callbacks file without its `covers` list and the added fields: what the check compares. */
function withoutCovers(text) {
  const { covers, ...rest } = JSON.parse(text);
  return 'transcript' in rest ? { ...rest, transcript: withoutAdded(rest.transcript) } : rest;
}

/** onStep's calls with their second argument taken off: the intended addition. */
function withoutStages(runs) {
  return runs.map((r) => ({ ...r, calls: r.calls.map((c) => (c.listener === 'onStep' ? { ...c, args: c.args.slice(0, 1) } : c)) }));
}

let failed = false;
try {
  // The base's expectations are untouched here, but for the `covers` list.
  const baseFiles = run('git', ['ls-tree', '--name-only', base, 'test/fixtures/blue-mode/'])
    .split('\n')
    .filter((f) => f.endsWith('.callbacks.json'));
  const changed = [];
  let withCovers = 0;
  for (const f of baseFiles) {
    let here;
    try {
      here = readFileSync(join(root, f), 'utf8');
    } catch {
      changed.push(`${f} (gone)`);
      continue;
    }
    const then = run('git', ['show', `${base}:${f}`]);
    if (here === then) continue;
    if (isDeepStrictEqual(withoutCovers(then), withoutCovers(here))) withCovers += 1;
    else changed.push(f);
  }
  console.log(
    `${baseFiles.length} callbacks files of ${base}: ${changed.length ? `CHANGED ${changed.join(', ')}` : `unchanged but for covers (${withCovers} gained a covers list)`}`
  );
  if (changed.length) failed = true;

  const old = build('base', (dir) => {
    const archive = join(work, 'base.tar');
    run('git', ['archive', '-o', archive, base, 'src']);
    run('tar', ['-xf', archive, '-C', dir]);
  });
  const now = build('head', (dir) => cpSync(join(root, 'src'), join(dir, 'src'), { recursive: true }));
  for (const runs of [...Object.values(old), ...Object.values(now)]) for (const r of runs) if (r.transcript) r.transcript = withoutAdded(r.transcript);

  let same = 0;
  let stagesOnly = 0;
  for (const name of Object.keys(now).sort()) {
    if (!old[name]) {
      console.log(`  ${name}: not in the base's run`);
      failed = true;
      continue;
    }
    if (isDeepStrictEqual(old[name], now[name])) same += 1;
    else if (isDeepStrictEqual(withoutStages(old[name]), withoutStages(now[name]))) {
      stagesOnly += 1;
      console.log(`  ${name}: onStep's { stage } added (intended, spec §3.2)`);
    } else {
      failed = true;
      console.log(`  ${name}: DIFFERS`);
      old[name].forEach((r, i) => {
        if (!isDeepStrictEqual(r, now[name][i])) console.log(`    ${r.listeners}, ${r.way}:\n      ${base}: ${JSON.stringify(r)}\n      here: ${JSON.stringify(now[name][i])}`);
      });
    }
  }
  console.log(`${Object.keys(now).length} fixtures, draws off, against ${base}: ${same} identical, ${stagesOnly} differing only by onStep's stage, ${Object.keys(now).length - same - stagesOnly} otherwise.`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
if (failed) {
  console.error('The contract diff found a difference: see above.');
  process.exit(1);
}
