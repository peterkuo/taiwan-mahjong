// Gate 2: Property-Based Invariant & AI Information Isolation Tests
// Tests across 144-tile and 136-tile full automated games:
//   - Exact tile conservation (144/136 unique uids, zero duplicates, zero losses)
//   - Undo / Redo exact symmetry
//   - Zero-sum score conservation across every settled hand
//   - Terminal state lock (no moves allowed after end)
//   - Strict AI view isolation (no wall order, no opponents' concealed hands)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../mahjong-tiles.js');
const C = require('../twmj-core.js');
const AI = require('../twmj-ai.js');

function collectAllUids(state) {
  const uids = [];
  for (let i = state.wallStart; i < state.wallEnd; i++) uids.push(state.wall[i]);
  for (const p of state.players) {
    uids.push(...p.hand);
    uids.push(...p.flowers);
    for (const m of p.melds) uids.push(...m.uids);
    for (const d of p.discards) {
      if (!d.claimed) uids.push(d.uid);
    }
  }
  if (state.lastDiscard && (state.lastDiscard.isKakan || (state.phase === 'ended' && state.result?.type === 'ron'))) {
    uids.push(state.lastDiscard.uid);
  }
  return uids;
}

function assertConservation(state, label) {
  const expected = state.rules.withFlowers ? 144 : 136;
  const all = collectAllUids(state);
  assert.equal(all.length, expected, `${label}: expected ${expected} tiles, got ${all.length}`);
  const set = new Set(all);
  assert.equal(set.size, expected, `${label}: duplicate uid detected!`);
  for (const u of all) assert.ok(u >= 0 && u < expected, `${label}: uid out of range: ${u}`);
  // Zero-sum score invariant
  assert.equal(state.scores.reduce((a, b) => a + b, 0), 0, `${label}: scores not zero-sum!`);
}

function assertViewIsolation(state, seat) {
  const pub = AI.makePublicView(state, seat);
  assert.equal('wall' in pub, false, 'Public view must NEVER expose wall array');
  assert.equal('wallStart' in pub, false);
  assert.equal('wallEnd' in pub, false);
  for (const pl of pub.players) {
    assert.equal('hand' in pl, false, 'Public view must NEVER expose players[i].hand');
    for (const m of pl.melds) {
      if (m.kind === 'ankan') {
        assert.equal(m.uids.length, 0, 'Public view must mask ankan uids');
      }
    }
  }
  // Mutating wall & opponent concealed hands must NOT change AI pickDiscard output!
  const before = AI.pickDiscard(AI.makePublicView(state, seat), 6, C.createRng(123));
  const tampered = C.cloneState(state);
  // Swap un-drawn wall tiles
  for (let i = tampered.wallStart; i < tampered.wallEnd - 1; i += 2) {
    const tmp = tampered.wall[i]; tampered.wall[i] = tampered.wall[i + 1]; tampered.wall[i + 1] = tmp;
  }
  // Rotate opponents' concealed hands
  const otherSeats = [0, 1, 2, 3].filter(s => s !== seat);
  const pool = otherSeats.flatMap(s => tampered.players[s].hand);
  let p = 0;
  for (const s of otherSeats) {
    const len = tampered.players[s].hand.length;
    tampered.players[s].hand = pool.slice(pool.length - p - len, pool.length - p);
    p += len;
  }
  const after = AI.pickDiscard(AI.makePublicView(tampered, seat), 6, C.createRng(123));
  assert.equal(before, after, 'AI decision changed when hidden wall/hands were mutated — LEAK DETECTED!');
}

let totalGames = 0;
let totalSteps = 0;
let undoChecks = 0;

for (const withFlowers of [true, false]) {
  for (let g = 0; g < 30; g++) {
    const rng = C.createRng(9000 + g * 17 + (withFlowers ? 0 : 500));
    const rules = C.normalizeRules({
      withFlowers,
      allowLigu: g % 3 === 0,
      multiRon: g % 2 === 0,
      allowMigui: g % 4 === 0
    });
    let st = C.createNewHand({ seed: 1000 + g * 31, rules });
    assertConservation(st, `init-${withFlowers}-${g}`);

    let safety = 0;
    while (st.phase === 'playing' && safety++ < 400) {
      totalSteps++;
      if (st.turnPhase === 'discard') {
        const s = st.currentTurn;
        if (safety === 5) {
          assertViewIsolation(st, s);
        }
        // Snapshot Undo/Redo check once per game
        if (safety === 10 && st.undoStack.length === 0) {
          const snapBefore = JSON.stringify({ p: st.players, w: [st.wallStart, st.wallEnd], t: st.currentTurn });
          const pub = AI.makePublicView(st, s);
          const uid = AI.pickDiscard(pub, 3, rng);
          C.applyDiscard(st, s, uid);
          const stUndo = C.undoState(st);
          assert.ok(stUndo);
          const snapAfterUndo = JSON.stringify({ p: stUndo.players, w: [stUndo.wallStart, stUndo.wallEnd], t: stUndo.currentTurn });
          assert.equal(snapBefore, snapAfterUndo, 'Undo did not restore exact state!');
          const stRedo = C.redoState(stUndo);
          assert.ok(stRedo);
          st = stRedo;
          undoChecks++;
        } else {
          const pub = AI.makePublicView(st, s);
          const acts = C.getSelfActions(st, s);
          const pickAct = AI.chooseSelfAction(pub, acts, (s % 6) + 1, rng);
          if (pickAct && pickAct.type === 'zimo') C.applySelfAction(st, s, { type: 'zimo' }, { skipUndo: true });
          else if (pickAct && (pickAct.type === 'ankan' || pickAct.type === 'kakan')) C.applySelfAction(st, s, pickAct, { skipUndo: true });
          else if (pickAct && pickAct.type === 'migui_discard') C.applyDiscard(st, s, pickAct.uid, { declareMigui: true, skipUndo: true });
          else {
            const uid = AI.pickDiscard(pub, (s % 6) + 1, rng);
            C.applyDiscard(st, s, uid, { skipUndo: true });
          }
        }
      } else if (st.turnPhase === 'claim') {
        const waiters = Object.keys(st.pendingClaims).map(Number).filter(s => !st.claimDeclarations[s]);
        for (const s of waiters) {
          const pub = AI.makePublicView(st, s);
          const cl = AI.chooseClaim(pub, st.pendingClaims[s], (s % 6) + 1, rng);
          C.submitClaimDeclaration(st, s, cl, { skipUndo: true });
          if (st.phase === 'ended' || st.turnPhase !== 'claim') break;
        }
      }
      assertConservation(st, `step-${withFlowers}-${g}-${safety}`);
    }
    assert.equal(st.phase, 'ended', `Game ${g} did not terminate within 400 steps`);
    // Terminal state lock check
    assert.throws(() => C.applyDiscard(st, st.currentTurn, st.players[st.currentTurn].hand[0]), 'Terminal state must reject discards!');
    totalGames++;
  }
}

// Check record export/import roundtrip fidelity
{
  const st = C.createNewHand({ seed: 12345, rules: C.RULE_PRESETS.taiwanClassic });
  const txt = C.exportRecordText(st);
  const restored = C.importRecordText(txt);
  assert.deepEqual(restored.players, st.players);
  assert.deepEqual(restored.wall, st.wall);
  assert.equal(restored.dealerSeat, st.dealerSeat);
}

console.log(`PASS properties: ${totalGames} games (${totalSteps} steps, 144+136 tiles), conservation=OK, zero-sum=OK, undo/redo=${undoChecks}, isolation=OK, record-roundtrip=OK`);
