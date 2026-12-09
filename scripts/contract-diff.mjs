// npm run contract-diff [-- <base>]: the contract diff of sdk-parity spec §5 (memory
// sdk-release-before-publish). Builds test/contract/harness.ts twice, once against the base
// release's src (git ref, default master: 7.1.2) and once against this tree's, runs every Blue-mode
// fixture through each with draws off, and compares what an app gets: every listener call, the
// requests, the send's body and getTranscript()'s entries. With draws off they must be identical,
// but for the one intended addition (spec §3.2): onStep's second argument, { stage }, when the step
// sends one. Also checks that the base's own .callbacks.json files are unchanged here, since they
// are 7.1.2's expectations. Exit 1 on any other difference.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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

/** onStep's calls with their second argument taken off: the intended addition. */
function withoutStages(runs) {
  return runs.map((r) => ({ ...r, calls: r.calls.map((c) => (c.listener === 'onStep' ? { ...c, args: c.args.slice(0, 1) } : c)) }));
}

let failed = false;
try {
  // The base's expectations are untouched here.
  const baseFiles = run('git', ['ls-tree', '--name-only', base, 'test/fixtures/blue-mode/'])
    .split('\n')
    .filter((f) => f.endsWith('.callbacks.json'));
  const changed = baseFiles.filter((f) => spawnSync('git', ['diff', '--quiet', base, '--', f], { cwd: root }).status !== 0);
  console.log(`${baseFiles.length} callbacks files of ${base}: ${changed.length ? `CHANGED ${changed.join(', ')}` : 'unchanged'}`);
  if (changed.length) failed = true;

  const old = build('base', (dir) => {
    const archive = join(work, 'base.tar');
    run('git', ['archive', '-o', archive, base, 'src']);
    run('tar', ['-xf', archive, '-C', dir]);
  });
  const now = build('head', (dir) => cpSync(join(root, 'src'), join(dir, 'src'), { recursive: true }));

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
