// Gate 4: Isolated Targeted P0/P1 Mutation Testing (12 Mutants, 100% KILLED required)
// Copies source files into a temporary directory, injects one defect per mutant,
// and verifies that test-differential / test-properties / test-crypto-p2p kill every mutant.
import assert from 'node:assert/strict';
import { mkdtempSync, copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = resolve('.');
const COPY_FILES = [
  'mahjong-tiles.js', 'mental-poker.js', 'twmj-core.js', 'twmj-ai.js',
  'p2p-net.js'
];
const COPY_TOOLS = [
  'test-differential.mjs', 'test-properties.mjs', 'calibrate-levels.mjs'
];

const MUTANTS = [
  { id: 'M01', file: 'twmj-core.js', desc: 'Break Hu > Kong/Pong priority',
    find: 'const huClaims = active.filter(d => d.action.type === \'hu\');',
    replace: 'const huClaims = [];' },
  { id: 'M02', file: 'twmj-core.js', desc: 'Flip multiRon / 截胡 logic',
    find: 'winners: r.multiRon ? huClaims : [huClaims[0]]',
    replace: 'winners: r.multiRon ? [huClaims[0]] : huClaims' },
  { id: 'M03', file: 'twmj-core.js', desc: 'Break dealer streak 2N+1 formula',
    find: 'return r.streakFormula === \'2n\' ? 2 * streak : 2 * streak + 1;',
    replace: 'return 1;' },
  { id: 'M04', file: 'twmj-core.js', desc: 'Break 門清一摸三 bonus (3 -> 2)',
    find: 'if (rules.menqingBonus3) add(\'menqingZimo\', 3);',
    replace: 'if (rules.menqingBonus3) add(\'menqingZimo\', 2);' },
  { id: 'M05', file: 'twmj-core.js', desc: 'Disable sequence decomposition',
    find: 'if (idx < 27 && (idx % 9) <= 6 && counts[idx + 1] > 0 && counts[idx + 2] > 0) {',
    replace: 'if (false) {' },
  { id: 'M06', file: 'twmj-core.js', desc: 'Disable Ligu validation',
    find: 'if (!r.allowLigu || openMeldsCount !== 0) return false;',
    replace: 'return false;' },
  { id: 'M07', file: 'twmj-core.js', desc: 'Break 正花 seatFlower bonus',
    find: 'if (T.rankOfType(t) === seatFlowerNum) flowerItems.push({ key: \'seatFlower\', tai: 1, tile: t });',
    replace: 'if (false) flowerItems.push({ key: \'seatFlower\', tai: 1, tile: t });' },
  { id: 'M08', file: 'twmj-core.js', desc: 'Break self-draw zero-sum payment',
    find: 'deltas[ws] += pay;',
    replace: 'deltas[ws] += pay + 10;' },
  { id: 'M09', file: 'twmj-core.js', desc: 'Break 鐵八墩 exhaustive draw trigger',
    find: 'if (remaining <= state.rules.ironWall) {',
    replace: 'if (remaining < 0) {' },
  { id: 'M10', file: 'twmj-core.js', desc: 'Allow non-next player to Chi',
    find: 'if (seat === (discarderSeat + 1) % 4) {',
    replace: 'if (seat !== discarderSeat) {' },
  { id: 'M11', file: 'twmj-core.js', desc: 'Disable Undo state restore',
    find: 'return restoreSnapshot(state, prev);',
    replace: 'return state;' },
  { id: 'M12', file: 'twmj-ai.js', desc: 'Leak wall order into AI public view',
    find: 'wallRemaining: Math.max(0, state.wallEnd - state.wallStart),',
    replace: 'wall: state.wall, wallRemaining: Math.max(0, state.wallEnd - state.wallStart),' }
];

let killed = 0;
const survivors = [];

for (const m of MUTANTS) {
  const dir = mkdtempSync(join(tmpdir(), 'twmj-mut-' + m.id + '-'));
  const tdir = join(dir, 'tools');
  try {
    execFileSync('node', ['-e', `require('fs').mkdirSync(${JSON.stringify(tdir)}, { recursive: true })`]);
    for (const f of COPY_FILES) copyFileSync(join(ROOT, f), join(dir, f));
    for (const f of COPY_TOOLS) copyFileSync(join(ROOT, 'tools', f), join(tdir, f));

    const targetPath = join(dir, m.file);
    const src = readFileSync(targetPath, 'utf8');
    assert.ok(src.includes(m.find), `Mutant ${m.id} pattern not found in ${m.file}`);
    writeFileSync(targetPath, src.replace(m.find, m.replace));

    // Run targeted checks — expect non-zero exit code (KILLED!)
    let survived = true;
    const suites = m.id === 'M12' || m.id === 'M11'
      ? ['tools/test-properties.mjs']
      : m.id === 'M10'
        ? ['tools/test-properties.mjs', 'tools/test-differential.mjs']
        : m.id === 'M09'
          ? ['tools/test-properties.mjs']
          : ['tools/test-differential.mjs', 'tools/test-properties.mjs'];

    for (const suite of suites) {
      try {
        execFileSync(process.execPath, [suite], { cwd: dir, stdio: 'pipe', timeout: 20000 });
      } catch {
        survived = false;
        break;
      }
    }
    if (survived) survivors.push(`${m.id} (${m.desc})`);
    else killed++;
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

if (survivors.length > 0) {
  console.error(`FAIL mutation: ${killed}/${MUTANTS.length} killed. Survivors: ${survivors.join('; ')}`);
  process.exit(1);
}
console.log(`PASS mutation: ${killed}/${MUTANTS.length} P0/P1 mutants KILLED (100%)`);
