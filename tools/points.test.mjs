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

// Total 6 selects South. Count clockwise from the right, then take two stacks.
const dice = [1,2,3];
const size = 144;
const opening = C.wallOpening(dice, size, 2);
assert.equal(opening.side, 3);
assert.equal(opening.offset, 120);
assert.throws(() => C.wallOpening([0, 7], size, 0), RangeError);
const wall = Array.from({ length: size }, (_, i) => i);
const table = C.createNewHand({ wall, dice, seed: 456, dealerSeat: 2, initialDealerSeat: 2 });
assert.deepEqual(table.opening, opening);
assert.equal(table.wall.length, 144);
assert.equal(table.wall[0], wall[opening.offset]);
assert.equal(table.players[2].hand.length, 16 + 1);
assert.equal(table.players[3].hand.length, 16);
const savedTable = C.importRecordText(C.exportRecordText(table));
assert.deepEqual((savedTable.state ?? savedTable).opening, opening);
assert.deepEqual((savedTable.state ?? savedTable).wall, table.wall);
