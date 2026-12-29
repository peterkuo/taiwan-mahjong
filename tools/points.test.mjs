// Virtual point settings must survive sharing, starting a hand and importing a record.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const C = createRequire(import.meta.url)('../twmj-core.js');

function roundTrip(input) {
  const rules = C.normalizeRules(input);
  for (const [key, value] of Object.entries(input)) assert.equal(rules[key], value);
  assert.deepEqual(C.decodeRules(C.encodeRules(rules)), rules);
  const hand = C.createNewHand({ rules, seed: 123 });
  const replay = C.importRecordText(C.exportRecordText(hand));
  assert.deepEqual(replay.rules, rules);
  return replay.rules;
}

function reject(key, values) {
  for (const value of values) {
    assert.equal(C.validTablePoint(key, value), false);
    assert.equal(C.normalizeRules({ [key]: value })[key], C.DEFAULT_RULES[key]);
  }
}

for (const [basePts, taiPts] of [[100, 20], [300, 100], [50, 10], [500, 200], [200, 20], [100, 30], [0, 7], [99999, 99999]]) {
  roundTrip({ basePts, taiPts });
}
reject('basePts', [-1, 1.5, 100000, NaN, Infinity, '', null]);
reject('taiPts', [0, -1, 1.5, 100000, NaN, Infinity, '', null]);
const rules = roundTrip({ basePts: 200, taiPts: 30 });
const settle = (tai, isZimo, streak = 0) =>
  C.computePointDeltas([{ seat: 1, tai, isZimo }], 2, 0, streak, rules);
assert.deepEqual(settle(3, false), [0, 290, -290, 0]);
assert.deepEqual(settle(3, true), [-320, 900, -290, -290]);
assert.deepEqual(settle(3, true, 1), [-380, 960, -290, -290]);
