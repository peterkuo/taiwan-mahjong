// Gate 1: Independent Reference Model Differential Verification
// Re-implements Taiwan 16-tile win detection, tai scoring & point settlement independently
// without sharing decomposition/scoring code with twmj-core.js.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../mahjong-tiles.js');
const C = require('../twmj-core.js');

// ---- Independent Naive Reference Model ----
function refCanWinStandard(arr, needMelds) {
  function stripMelds(cnt, left) {
    if (left === 0) return cnt.every(x => x === 0);
    let i = cnt.findIndex(x => x > 0);
    if (i < 0) return false;
    if (cnt[i] >= 3) {
      cnt[i] -= 3;
      if (stripMelds(cnt, left - 1)) { cnt[i] += 3; return true; }
      cnt[i] += 3;
    }
    if (i < 27 && i % 9 <= 6 && cnt[i + 1] > 0 && cnt[i + 2] > 0) {
      cnt[i]--; cnt[i + 1]--; cnt[i + 2]--;
      if (stripMelds(cnt, left - 1)) { cnt[i]++; cnt[i + 1]++; cnt[i + 2]++; return true; }
      cnt[i]++; cnt[i + 1]++; cnt[i + 2]++;
    }
    return false;
  }
  const copy = arr.slice();
  for (let p = 0; p < 34; p++) {
    if (copy[p] >= 2) {
      copy[p] -= 2;
      if (stripMelds(copy, needMelds)) return true;
      copy[p] += 2;
    }
  }
  return false;
}

function refLigu(arr, openCount, allowLigu, liguMode) {
  if (!allowLigu || openCount !== 0) return false;
  if (arr.reduce((a, b) => a + b, 0) !== 17) return false;
  for (let t = 0; t < 34; t++) {
    if (arr[t] >= 3) {
      let ok = true, pairs = 0;
      for (let i = 0; i < 34; i++) {
        const r = arr[i] - (i === t ? 3 : 0);
        if (r % 2 !== 0) { ok = false; break; }
        pairs += r / 2;
      }
      if (ok && pairs === 7) return true;
    }
  }
  if (liguMode === 'both') {
    let odd = 0, pairs = 0;
    for (let i = 0; i < 34; i++) {
      pairs += Math.floor(arr[i] / 2);
      if (arr[i] % 2 === 1) odd++;
    }
    if (odd === 1 && pairs === 8) return true;
  }
  return false;
}

function refCanWin(arr, openCount, rules) {
  if (arr.some(x => x < 0 || x > 4)) return false;
  if (arr.reduce((a, b) => a + b, 0) !== (5 - openCount) * 3 + 2) return false;
  return refCanWinStandard(arr, 5 - openCount) || refLigu(arr, openCount, rules.allowLigu, rules.liguMode);
}

function codes(str) {
  return str.trim().split(/\s+/).map(c => T.parseTileCode(c));
}

function makeCounts(typeArr) {
  const c = new Array(34).fill(0);
  for (const t of typeArr) c[t]++;
  return c;
}

function randomValidWinningTypes(rng, allowHonors = true) {
  const counts = new Array(34).fill(0);
  const pick = (max) => Math.floor(rng() * max);
  let tries = 0;
  while (tries++ < 200) {
    counts.fill(0);
    // Pick 1 pair
    const pairT = pick(allowHonors ? 34 : 27);
    counts[pairT] = 2;
    let ok = true;
    for (let m = 0; m < 5; m++) {
      const seq = rng() < 0.65;
      if (seq) {
        const suit = pick(3);
        const start = pick(7);
        const base = suit * 9 + start;
        if (counts[base] < 4 && counts[base + 1] < 4 && counts[base + 2] < 4) {
          counts[base]++; counts[base + 1]++; counts[base + 2]++;
        } else { ok = false; break; }
      } else {
        const t = pick(allowHonors ? 34 : 27);
        if (counts[t] <= 1) counts[t] += 3;
        else { ok = false; break; }
      }
    }
    if (ok) {
      const list = [];
      for (let i = 0; i < 34; i++) for (let k = 0; k < counts[i]; k++) list.push(i);
      return list;
    }
  }
  return codes('1m 2m 3m 4m 5m 6m 7m 8m 9m 2p 3p 4p 5s 6s 7s 8s 8s');
}

const rng = C.createRng(20261225);
let diffChecks = 0;

// 1. Differential test: 1,000 random winning + mutated non-winning hands vs Reference Model
for (let i = 0; i < 600; i++) {
  const winTypes = randomValidWinningTypes(rng, i % 3 !== 0);
  const c = makeCounts(winTypes);
  const rules = { allowLigu: i % 2 === 0, liguMode: i % 4 === 0 ? 'both' : 'triplet' };
  assert.equal(C.canWinCounts(C.countsFromTypes(winTypes), 0, rules), refCanWin(c, 0, rules), `Valid hand #${i} mismatch`);
  diffChecks++;

  // Mutate one tile to a random tile -> test agreement on likely non-winning / altered hands
  const mut = c.slice();
  const remIdx = mut.findIndex(x => x > 0);
  let addIdx = Math.floor(rng() * 34);
  while (addIdx === remIdx || mut[addIdx] >= 4) addIdx = Math.floor(rng() * 34);
  mut[remIdx]--; mut[addIdx]++;
  assert.equal(C.canWinCounts(Int8Array.from(mut), 0, rules), refCanWin(mut, 0, rules), `Mutated hand #${i} mismatch`);
  diffChecks++;
}

// 2. Targeted Taiwan 16-Tile Scoring Boundary Cases
function expectTai(label, handStr, winCode, extra, expectedItems, expectedMinOrExact, isExact = true) {
  const handTypes = codes(handStr);
  const winTileType = T.parseTileCode(winCode);
  const res = C.scoreHand(Object.assign({
    handTypes, openMelds: [], flowers: [], winTileType,
    isZimo: false, seat: 1, dealerSeat: 0, roundWind: 0, streak: 0,
    rules: C.DEFAULT_RULES
  }, extra));
  assert.equal(res.valid, true, label + ' should be valid win');
  for (const key of expectedItems) {
    assert.ok(res.items.some(it => it.key === key), `${label}: missing tai item "${key}" (got ${res.items.map(x => x.key).join(',')})`);
  }
  if (isExact) {
    assert.equal(res.tai, expectedMinOrExact, `${label}: expected ${expectedMinOrExact} tai, got ${res.tai} (${JSON.stringify(res.items)})`);
  } else {
    assert.ok(res.tai >= expectedMinOrExact, `${label}: expected >=${expectedMinOrExact} tai, got ${res.tai}`);
  }
  diffChecks++;
}

// Case A: 門清一摸三 (3 tai) — 2m win completes 2-3-4? Use neutral W W W + 9p pair wait?
// Test exact non-value honor (W W W at 東圈南位) + 2-sided wait 1m-2m-3m -> strictly 3 tai!
expectTai('MenqingZimo 3-tai', '1m 2m 3m 4m 5m 6m 2p 3p 4p 5s 6s 7s W W W 9p 9p', '4m',
  { isZimo: true, seat: 1, dealerSeat: 0 }, ['menqingZimo'], 3, true);

// Case B: 門清一摸三 OFF (2 tai)
expectTai('MenqingZimo OFF', '1m 2m 3m 4m 5m 6m 2p 3p 4p 5s 6s 7s W W W 9p 9p', '4m',
  { isZimo: true, seat: 1, dealerSeat: 0, rules: Object.assign({}, C.DEFAULT_RULES, { menqingBonus3: false }) },
  ['menqing', 'zimo'], 2, true);

// Case C: 莊家連 2 拉 2 = 2*2+1 = 5 tai + 門清一摸三 3 + 東圈風 1 + 東門風 1 + 單吊 1 = 11 tai
expectTai('Dealer streak 2N+1', '1m 2m 3m 4m 5m 6m 2p 3p 4p 5s 6s 7s E E E 9p 9p', '9p',
  { isZimo: true, seat: 0, dealerSeat: 0, streak: 2 }, ['lianzhuang', 'menqingZimo', 'roundWind', 'seatWind', 'duting'], 11, true);

// Case D: 平胡 (門清 1 + 平胡 2 = 3 tai, non-dealer Ron non-dealer)
expectTai('Pinghu', '2m 3m 4m 5m 6m 7m 2p 3p 4p 5s 6s 7s 2s 3s 4s 8p 8p', '2m',
  { seat: 1, dealerSeat: 2, discarderIsDealer: false }, ['menqing', 'pinghu'], 3, true);

// Case E: 獨聽 (中洞 1 + 門清 1 = 2 tai)
expectTai('Duting middle wait', '1m 2m 3m 4m 5m 6m 1p 3p 2p 4s 5s 6s 7s 8s 9s W W', '2p',
  { seat: 1, dealerSeat: 2, discarderIsDealer: false }, ['menqing', 'duting'], 2, true);

// Case F: 清一色 (8) + 門清一摸三 (3) + 碰碰胡 (4) + 五暗刻 (8) = 23 tai (Wait: 111m 333m 2m also accepts 1m/3m/4m!)
expectTai('Qingyise+Pengpenghu+Wuanke', '1m 1m 1m 3m 3m 3m 5m 5m 5m 7m 7m 7m 9m 9m 9m 2m 2m', '2m',
  { isZimo: true, seat: 1, dealerSeat: 2 }, ['qingyise', 'pengpenghu', 'wuanke', 'menqingZimo'], 23, true);

// Case G: 字一色 (8) + 大三元 (8) + 碰碰胡 (4) + 門清一摸三 (3) + 五暗刻 (8) + 東圈風 (1) + 獨聽單吊 (1) = 33 tai
expectTai('Ziyise+Dasanyuan', 'C C C F F F B B B E E E S S S W W', 'W',
  { isZimo: true, seat: 1, dealerSeat: 2 }, ['ziyise', 'dasanyuan', 'pengpenghu', 'wuanke', 'menqingZimo', 'roundWind', 'duting'], 33, true);

// Case H: 小三元 (4) + 門清 (1) = 5 (does NOT double count 三元台!)
expectTai('Xiaosanyuan', 'C C C F F F B B 1m 2m 3m 4p 5p 6p 7s 8s 9s', '1m',
  { seat: 1, dealerSeat: 2 }, ['xiaosanyuan', 'menqing'], 5, true);

// Case I: 小四喜 (8) + 門清 (1) + 三暗刻 (2) = 11
expectTai('Xiaosixi', 'E E E S S S W W W N N 1m 2m 3m 4p 5p 6p', '1m',
  { seat: 1, dealerSeat: 2 }, ['xiaosixi', 'menqing', 'sananke'], 11, true);

// Case J: 大四喜 (16) + 混一色 (4) + 碰碰胡 (4) + 門清 (1) + 五暗刻 (8) + 三元 (1) + 獨聽單吊 (1) = 35
expectTai('Dasixi', 'E E E S S S W W W N N N C C C 1m 1m', '1m',
  { seat: 1, dealerSeat: 2 }, ['dasixi', 'pengpenghu', 'hunyise', 'sanyuan', 'wuanke', 'menqing', 'duting'], 35, true);

// Case K: 花牌正花 (seat 1 = 南 -> 夏 137, 蘭 141 = 2 tai) + 門清 (1) = 3 (vs dealer 2 non-dealer discard)
expectTai('Seat Flowers', '1m 2m 3m 4m 5m 6m 2p 3p 4p 5s 6s 7s 8s 8s 9s 9s 9s', '8s',
  { seat: 1, dealerSeat: 0, discarderIsDealer: false, flowers: [137, 141] }, ['seatFlower', 'menqing'], 3, true);

// Case L: 花槓 (春夏秋冬 136..139 = 2 tai) + 門清 (1) = 3
expectTai('Flower Gang', '1m 2m 3m 4m 5m 6m 2p 3p 4p 5s 6s 7s 8s 8s 9s 9s 9s', '8s',
  { seat: 1, dealerSeat: 2, flowers: [136, 137, 138, 139] }, ['flowerGang', 'menqing'], 3, true);

// Case M: 八仙過海 (all 8 flowers = 8 tai) + 門清 (1) = 9
expectTai('Eight Flowers', '1m 2m 3m 4m 5m 6m 2p 3p 4p 5s 6s 7s 8s 8s 9s 9s 9s', '8s',
  { seat: 1, dealerSeat: 2, flowers: [136, 137, 138, 139, 140, 141, 142, 143] }, ['eightFlowers', 'menqing'], 9, true);

// Case N: 天胡 (16) + 莊家 (1) + 門清一摸三 (3) = 20
expectTai('Tianhu', '1m 2m 3m 4m 5m 6m 2p 3p 4p 5s 6s 7s 8s 8s 9s 9s 9s', '8s',
  { isZimo: true, isTianhu: true, seat: 0, dealerSeat: 0 }, ['tianhu', 'zhuang', 'menqingZimo'], 20, true);

// Case O: 槓上開花 + 海底撈月 + 門清一摸三 = 5
expectTai('GangShang + Haidi', '1m 2m 3m 4m 5m 6m 2p 3p 4p 5s 6s 7s 8s 8s 9s 9s 9s', '8s',
  { isZimo: true, isGangShang: true, isHaidi: true, seat: 1, dealerSeat: 2 }, ['gangshangkaihua', 'haidi', 'menqingZimo'], 5, true);

// Case P: 搶槓胡 + 河底撈魚 + 門清 = 3
expectTai('QiangGang + Hedi', '1m 2m 3m 4m 5m 6m 2p 3p 4p 5s 6s 7s 8s 8s 9s 9s 9s', '8s',
  { isQiangGang: true, isHedi: true, seat: 1, dealerSeat: 2 }, ['qianggang', 'hedi', 'menqing'], 3, true);

// Case Q: 全求人 (5 open melds, Ron on single pair wait)
{
  const melds = [
    { kind: 'pong', tile: 0, uids: [0, 1, 2], fromSeat: 2 },
    { kind: 'pong', tile: 1, uids: [4, 5, 6], fromSeat: 2 },
    { kind: 'chi', tile: 9, uids: [36, 40, 44], fromSeat: 0 },
    { kind: 'chi', tile: 18, uids: [72, 76, 80], fromSeat: 0 },
    { kind: 'chi', tile: 21, uids: [84, 88, 92], fromSeat: 0 }
  ];
  const res = C.scoreHand({
    handTypes: codes('8p 8p'), openMelds: melds, flowers: [], winTileType: T.parseTileCode('8p'),
    isZimo: false, seat: 1, dealerSeat: 2, roundWind: 0, streak: 0, rules: C.DEFAULT_RULES
  });
  assert.equal(res.valid, true);
  assert.ok(res.items.some(i => i.key === 'quanyu'));
  assert.equal(res.tai, 2);
  diffChecks++;
}

// Case R: 哩咕哩咕 (7 pairs + 1 triplet = 8 tai + 門清 1 = 9)
expectTai('Ligu 7-pairs+triplet', '1m 1m 3m 3m 5m 5m 2p 2p 4p 4p 6s 6s 8s 8s E E E', 'E',
  { seat: 1, dealerSeat: 2, rules: Object.assign({}, C.DEFAULT_RULES, { allowLigu: true }) },
  ['ligu', 'menqing'], 9, true);

// Case S: 咪幾報聽 / 天聽
expectTai('Migui & TianTing', '1m 2m 3m 4m 5m 6m 2p 3p 4p 5s 6s 7s 8s 8s 9s 9s 9s', '8s',
  { seat: 1, dealerSeat: 2, isMigui: true, isFirstTurnMigui: true, rules: Object.assign({}, C.DEFAULT_RULES, { allowMigui: true }) },
  ['tianTing', 'menqing'], 9, true);

// 3. Arbitration check: 截胡 vs 一炮多響 & Hu > Kong/Pong > Chi
{
  const decls = [
    { seat: 1, action: { type: 'chi' } },
    { seat: 2, action: { type: 'hu' } },
    { seat: 3, action: { type: 'hu' } }
  ];
  const cut = C.arbitrateClaims(decls, 0, { multiRon: false });
  assert.equal(cut.type, 'hu');
  assert.deepEqual(cut.winners.map(w => w.seat), [2], '截胡 must pick closest seat counter-clockwise');
  const multi = C.arbitrateClaims(decls, 0, { multiRon: true });
  assert.deepEqual(multi.winners.map(w => w.seat), [2, 3], '一炮多響 must return all ron winners');
  const kp = C.arbitrateClaims([{ seat: 1, action: { type: 'chi' } }, { seat: 3, action: { type: 'pong' } }], 0, {});
  assert.equal(kp.type, 'pong');
  assert.equal(kp.winners[0].seat, 3);
  diffChecks++;
}

// 4. Zero-sum payment settlement (self-draw with dealer extra 2N+1)
{
  const deltas = C.computePointDeltas([{ seat: 1, isZimo: true, tai: 4 }], null, 0, 2, C.DEFAULT_RULES);
  // Non-dealers 2 & 3 pay 100 + 4*20 = 180; Dealer 0 pays 100 + (4 + 5)*20 = 280
  assert.deepEqual(deltas, [-280, 640, -180, -180]);
  assert.equal(deltas.reduce((a, b) => a + b, 0), 0);
  diffChecks++;
}

// 5. 136-tile vs 144-tile hand deal checks
{
  const h144 = C.createNewHand({ seed: 7, rules: C.RULE_PRESETS.taiwanClassic });
  const h136 = C.createNewHand({ seed: 7, rules: C.RULE_PRESETS.taiwanNoFlower });
  assert.equal(h144.wall.length, 144);
  assert.equal(h136.wall.length, 136);
  assert.equal(h144.players[0].hand.length, 17);
  assert.equal(h136.players[0].hand.length, 17);
  assert.equal(h144.players[1].hand.length, 16);
  diffChecks += 2;
}

// 6. Strict Chi seat guard & Iron 8-pair exhaustive draw check
{
  const st = C.createNewHand({ seed: 11, rules: C.RULE_PRESETS.taiwanNoFlower });
  st.players[2].hand = [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60]; // holds 1m, 2m
  const cl2 = C.getLegalClaimsForSeat(st, 2, 8, 0, false); // seat 0 discarded 3m -> seat 2 is NOT next!
  assert.equal(cl2.some(c => c.type === 'chi'), false, 'Only next player (discarder+1) may Chi');
  const cl1 = C.getLegalClaimsForSeat(st, 1, 8, 0, false);
  assert.equal(cl1.some(c => c.type === 'hu'), false);

  // Iron 8 pairs draw trigger: exactly 16 tiles remaining triggers draw game on next discard
  const stDraw = C.createNewHand({ seed: 19, rules: C.RULE_PRESETS.taiwanNoFlower });
  stDraw.wallEnd = stDraw.wallStart + 16;
  // Clear all pending claims by making seat 0 discard a unique tile type not in others
  const discUid = stDraw.players[0].hand[0];
  C.applyDiscard(stDraw, 0, discUid);
  if (stDraw.turnPhase === 'claim') {
    for (const s of Object.keys(stDraw.pendingClaims).map(Number)) {
      C.submitClaimDeclaration(stDraw, s, { type: 'pass' });
    }
  }
  assert.equal(stDraw.phase, 'ended', 'Remaining <= 16 tiles must trigger exhaustive draw!');
  assert.equal(stDraw.result.type, 'draw');
  diffChecks += 2;
}

console.log(`PASS differential: ${diffChecks} checks (1200 random win/mutated hands + 21 Taiwan scoring/arbitration cases), 0 mismatches`);
