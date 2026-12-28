#!/usr/bin/env node
// Rehearses step C of the playlist route's move to the member's token (docs/setlists.md,
// "Follow-ups of Dec 28, 2026"): the Worker's tests must hold whichever way the one switch
// line, PLAYLIST_TOKEN in worker/worker.js, is set. Otherwise the deploy stops at its tests.
//
//     cd worker && npm ci && cd ..
//     node scripts/check_step_c.mjs
//
// It copies worker/ to a temporary folder, turns the switch in the copy and runs the tests
// there twice: with the line alone changed, when only the test that pins the shipped value
// may fail, and with that test changed too, when all must pass. It changes nothing here
// and sends nothing.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const WORKER = path.join(ROOT, 'worker');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'step-c-'));
const copy = path.join(dir, 'worker');
let failures = 0;
const check = (ok, what) => { if (!ok) failures++; console.log((ok ? '  ok    ' : '  FAIL  ') + what); };

function turn(file) {
  const at = path.join(copy, file);
  const s = fs.readFileSync(at, 'utf8');
  const other = { optional: 'required', required: 'optional' };
  let from = '';
  const out = s.replace(/const PLAYLIST_TOKEN = '(optional|required)';/, (m, v) => { from = v; return m.replace(v, other[v]); });
  if (!from) throw new Error('no switch line in ' + file);
  fs.writeFileSync(at, out);
  return from + ' to ' + other[from];
}

function tests() {
  const files = fs.readdirSync(path.join(copy, 'test')).filter((f) => f.endsWith('.test.js')).map((f) => 'test/' + f);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], { cwd: copy, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  const count = (word) => Number((r.stdout.match(new RegExp('^# ' + word + ' (\\d+)', 'm')) || [])[1] || 0);
  return { pass: count('pass'), fail: count('fail'), failed: [...r.stdout.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => m[1]), status: r.status };
}

try {
  fs.cpSync(WORKER, copy, { recursive: true, filter: (from) => path.basename(from) !== 'node_modules' });
  fs.symlinkSync(path.join(WORKER, 'node_modules'), path.join(copy, 'node_modules'));
  // Some tests read these two beside worker/.
  for (const name of ['player.js', 'scripts']) fs.symlinkSync(path.join(ROOT, name), path.join(dir, name));
  console.log('The switch in the copy: ' + turn('worker.js'));
  const one = tests();
  check(one.fail === 1 && /^the switch ships as/.test(one.failed[0] || ''), 'with the line alone changed, only the test that pins it fails: ' + one.pass + ' pass, ' + one.fail + ' fail' + one.failed.map((f) => '\n          ' + f).join(''));
  turn('test/playlist.test.js');
  const both = tests();
  check(both.status === 0 && both.fail === 0 && both.pass > 0, 'with that test changed too, all pass: ' + both.pass + ' pass, ' + both.fail + ' fail' + both.failed.map((f) => '\n          ' + f).join(''));
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? '\n' + failures + ' check(s) failed.' : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
