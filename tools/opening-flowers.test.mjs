import { test } from 'node:test';
import assert from 'node:assert/strict';
import C from '../twmj-core.js';
import AI from '../twmj-ai.js';
import T from '../mahjong-tiles.js';

const seatFlowers = [[136,140],[137,141],[138,143],[139,142]];
test('flower identities stay fixed while seat numbers, glyphs and codes agree', () => {
  for (const [w, pair] of seatFlowers.entries()) {
    const types = pair.map(uid=>T.tileType(uid));
    assert.deepEqual(T.flowerTypesForWind(w),types);
    assert.equal(types.map(t=>T.tileLabel(t)).join(''),['春梅','夏蘭','秋菊','冬竹'][w]);
    for (const [group, t] of types.entries()) {
      const code = (group ? 'F' : 'S') + (w+1);
      assert.equal(T.rankOfType(t),w+1);
      assert.equal(T.tileCode(t),code);
      assert.equal(T.parseTileCode(code),t);
      const svg = T.renderTileSvg(pair[group]);
      assert.ok(svg.includes('>'+code+'</text>'));
      assert.ok(svg.includes('>'+(w+1)+'</text>'));
    }
  }
});

const rules = { basePts: 200, taiPts: 30 };
const deck = Array.from({length: 144}, (_, i) => i);

// Place flower UIDs after the cut. Four tiles at a time, starting with seat zero.
function hand(placements, kong = false) {
  const wall = deck.slice();
  const put = (k, uid) => {
    const j = wall.indexOf(uid);
    [wall[k], wall[j]] = [wall[j], wall[k]];
  };
  if (kong) for (let i = 0; i < 4; ++i) put(i, i);
  placements.forEach((k, i) => put(k, 136 + i));
  // Five pips open at the dealer and skip ten tiles.
  return C.createNewHand({wall: wall.slice(-10).concat(wall.slice(0, -10)),
    dice: [1,2,2], rules, dealerSeat: 0, streak: 3, seed: 1});
}

function check(st, seat, payer, expected) {
  assert.equal(st.phase, 'ended');
  assert.equal(st.turnPhase, 'ended');
  const r = st.result;
  const key = payer == null ? 'eightFlowers' : 'sevenFlowers';
  assert.equal(r.discarderSeat, payer);
  assert.equal(r.type, payer == null ? 'zimo' : 'ron');
  assert.equal(r.nextDealerSeat, seat === 0 ? 0 : 1);
  assert.equal(r.nextStreak, seat === 0 ? 4 : 0);
  assert.deepEqual(r.deltas, expected);
  assert.deepEqual(st.scores, expected);
  assert.equal(r.winners[0].seat, seat);
  assert.equal(r.winners[0].tai, 8);
  assert.deepEqual(r.winners[0].items, [{key,tai:8}]);
  assert.equal(st.log.at(-1).flowerWin, key);
  assert.deepEqual(C.importRecordText(C.exportRecordText(st)).result, r);
  const uids = st.wall.slice(st.wallStart,st.wallEnd);
  for (const pl of st.players) uids.push(...pl.hand, ...pl.flowers,
    ...pl.melds.flatMap(m => m.uids), ...pl.discards.filter(d => !d.claimed).map(d => d.uid));
  assert.deepEqual(uids.sort((a,b)=>a-b), deck);
}

function draw(st) {
  C.applyDiscard(st, 0, st.players[0].hand[0]);
  for (const s of Object.keys(st.pendingClaims)) {
    if (st.turnPhase === 'claim') C.submitClaimDeclaration(st, Number(s), {type:'pass'});
  }
}

test('7+1 and 1+7 on the opening deal', () => {
  check(hand([0,1,2,3,16,17,18,4]), 0, 1, [440,-440,0,0]);
  check(hand([0,4,5,6,7,20,21,22]), 1, 0, [-440,440,0,0]);
});
test('eight flowers on the opening deal, with a non-dealer or dealer winner', () => {
  check(hand([4,5,6,7,20,21,22,23]), 1, null, [-440,1320,-440,-440]);
  check(hand([0,1,2,3,16,17,18,19]), 0, null, [1320,-440,-440,-440]);
});
test('7 alone and 6+2 do not end play', () => {
  for (const last of [67,5]) assert.equal(hand([0,1,2,3,16,17,4,last]).phase, 'playing');
  assert.equal(hand([0,1,2,3,16,17,18,67]).phase,'playing');
});
test('live draw ends immediately in either order and preserves undo', () => {
  const st = hand([0,1,2,3,16,17,18,65]);
  draw(st);
  check(st,0,1,[440,-440,0,0]);
  assert.equal(C.undoState(st).phase, 'playing');
  const last = hand([0,4,5,6,7,20,21,65]);
  draw(last);
  check(last,1,0,[-440,440,0,0]);
});
test('replacement chain can finish a hand before another tile is drawn', () => {
  const st = hand([4,5,6,7,20,21,65,137]);
  draw(st);
  check(st,1,null,[-440,1320,-440,-440]);
  assert.equal(st.wallEnd,137);
  check(hand([0,1,2,3,16,17,4,143]),0,1,[440,-440,0,0]);
});
test('concealed kong replacement gives the other player seven steal one', () => {
  const st = hand([4,5,6,7,20,21,22,136],true);
  C.applySelfAction(st,0,{type:'ankan',tileType:0});
  check(st,1,0,[-440,440,0,0]);
});
test('dice, not the dealer, set wind, flowers and AI seat values for every seat', () => {
  for (let dealerSeat = 0; dealerSeat < 4; dealerSeat++) {
    const st = C.createNewHand({dealerSeat, dice:[1,2,4],seed:4});
    const east = (dealerSeat+2)%4;
    assert.equal(st.opening.side,east);
    for (let w = 0; w < 4; w++) {
      const seat = (east+w)%4;
      assert.equal(AI.makePublicView(st,seat).seatWind,w);
      const ctx = {seat,dealerSeat,opening:st.opening,roundWind:w,winTileType:22,
        handTypes:[0,1,2,3,4,5,9,10,11,18,19,20,22,22,27+w,27+w,27+w],
        flowers:seatFlowers[w]};
      const keys = C.scoreHand(ctx).items.map(i=>i.key);
      assert.ok(keys.includes('seatWind') && keys.includes('roundWind'));
      assert.equal(keys.filter(k=>k==='seatFlower').length,2);
      for (let uid = 136; uid <= 143; uid++) {
        const flowers = C.scoreHand({...ctx,flowers:[uid]}).items.filter(i=>i.key==='seatFlower');
        assert.deepEqual(flowers.map(i=>i.tai),seatFlowers[w].includes(uid) ? [1] : []);
      }
      const old = C.scoreHand({...ctx,opening:null}).items;
      assert.ok(!old.some(i=>['seatWind','seatFlower'].includes(i.key)));
    }
  }
});
test('18 pips: East remains at the break even if the first stack crosses walls', () => {
  const st = C.createNewHand({dealerSeat:2,dice:[6,6,6],seed:10});
  assert.equal(st.opening.side,3);
  assert.equal(st.opening.firstSeat,2);
  assert.equal(C.seatWindOf(C.importRecordText(C.exportRecordText(st)),3),0);
});

test('live dealer wins with west triplet and matching flowers after rolling seven', () => {
  const st = C.createNewHand({dealerSeat:0, dice:[2,2,3], roundWind:0, seed:2});
  st.players[0].hand = [0,4,8,12,16,20,36,40,44,72,76,80,88,89,116,117,118];
  st.players[0].flowers = [138,143];
  st.lastDrawnUid = 89;
  st.turnCount = 4;
  C.applySelfAction(st,0,{type:'zimo'});
  const items = st.result.winners[0].items;
  assert.equal(items.find(i=>i.key==='seatWind')?.wind,2);
  assert.equal(items.filter(i=>i.key==='seatFlower').length,2);
  assert.ok(items.some(i=>i.key==='zhuang'));
  assert.ok(!items.some(i=>i.key==='roundWind'));
});
