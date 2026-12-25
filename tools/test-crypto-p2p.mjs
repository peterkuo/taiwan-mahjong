// Gate 5: Mental Poker 144/136-tile SRA Crypto Wall & P2P Simultaneous Claim Arbitration Adversarial Suite
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MP = require('../mental-poker.js');
const P2P = require('../p2p-net.js');
const C = require('../twmj-core.js');

const start = Date.now();

// 1. Complete 4-player 144-tile SRA shuffle, deal, front draw, dead-wall draw & post-round verify
{
  const mp = MP.runFullProtocol(['P0', 'P1', 'P2', 'P3'], { deckSize: 144, handSize: 16, dealerSeat: 0, dealerExtra: true });
  const hands = mp.dealHands();
  assert.equal(hands.P0.length, 17);
  assert.equal(hands.P1.length, 16);
  assert.equal(hands.P2.length, 16);
  assert.equal(hands.P3.length, 16);
  assert.equal(mp.remainingWallCount(), 144 - 65);

  const front = mp.drawNextPrivateTile('P1');
  const dead = mp.drawFromDeadWall('P0');
  const pub = mp.flipPublicTile();
  assert.ok(front && dead && pub);
  assert.equal(mp.remainingWallCount(), 144 - 65 - 3);

  const allDrawn = [...hands.P0, ...hands.P1, ...hands.P2, ...hands.P3, front.tile, dead.tile, pub.tile];
  assert.equal(new Set(allDrawn).size, allDrawn.length, 'No duplicate tiles across hands/front/dead-wall');

  const proof = mp.buildProofBundle();
  const ver = MP.verifyProofBundle(proof);
  assert.equal(ver.ok, true, '144-tile SRA proof verification failed: ' + ver.errors.join(', '));
  assert.equal(ver.deckOrder.length, 144);
  assert.equal(new Set(ver.deckOrder).size, 144);

  // Adversarial: tamper one relocked tile ciphertext -> MUST fail!
  const tampered = JSON.parse(JSON.stringify(proof));
  tampered.relockTranscript[1][0] = tampered.relockTranscript[1][1];
  assert.equal(MP.verifyProofBundle(tampered).ok, false, 'Tampered relock ciphertext must be rejected');

  // Adversarial: forge one participant key -> MUST fail!
  const badKey = JSON.parse(JSON.stringify(proof));
  badKey.participants[0].outerKey.d = '12345';
  assert.equal(MP.verifyProofBundle(badKey).ok, false, 'Forged decryption key must be rejected');

  // Adversarial: prime mismatch -> MUST fail!
  const badPrime = JSON.parse(JSON.stringify(proof));
  badPrime.primeHex = 'ff';
  assert.equal(MP.verifyProofBundle(badPrime).ok, false, 'Prime mismatch must be rejected');
}

// 2. Complete 136-tile no-flower SRA verification
{
  const mp136 = MP.runFullProtocol(['P0', 'P1', 'P2', 'P3'], { deckSize: 136, handSize: 16, dealerSeat: 0, dealerExtra: true });
  const proof136 = mp136.buildProofBundle();
  const ver136 = MP.verifyProofBundle(proof136);
  assert.equal(ver136.ok, true);
  assert.equal(ver136.deckOrder.length, 136);
}

// 3. Simultaneous claim commitment privacy & binding verification
{
  const c1 = MP.createClaimCommitment({ type: 'hu', tileType: 5 });
  const c2 = MP.createClaimCommitment({ type: 'pass' });
  assert.notEqual(c1.commit, c2.commit);
  assert.equal(MP.verifyClaimCommitment(c1.commit, { type: 'hu', tileType: 5 }, c1.nonce), true);
  assert.equal(MP.verifyClaimCommitment(c1.commit, { type: 'pass' }, c1.nonce), false, 'Binding failed!');
  assert.equal(MP.verifyClaimCommitment(c1.commit, { type: 'hu', tileType: 5 }, 'deadbeef'), false, 'Nonce check failed!');
}

// 4. Spectator zero-leakage filter
{
  assert.equal(MP.sanitizeForSpectator({ type: 'mp_card_key', scope: 'private', d: 'abc' }), null);
  assert.equal(MP.sanitizeForSpectator({ type: 'mp_hand_private', hand: [1, 2, 3] }), null);
  assert.equal(MP.sanitizeForSpectator({ type: 'mp_key_handover', keys: {} }), null);
  assert.equal(MP.sanitizeForSpectator({ type: 'claim_reveal', phase: 'pending', action: { type: 'hu' } }), null);
  assert.ok(MP.sanitizeForSpectator({ type: 'action_discard', seat: 0, uid: 12 }));
  assert.ok(MP.sanitizeForSpectator({ type: 'mp_card_key', scope: 'public', slot: 70 }));
}

// 5. P2P envelope replay & out-of-order rejection
{
  const tr = new P2P.PeerTransport({ mode: 'local', roomCode: 'MJ88', isHost: true });
  const validMsg = { roomCode: 'MJ88', msgId: 'p1:1:abc', fromPeer: 'p1', seq: 1, type: 'action_discard' };
  const wrongRoom = { roomCode: 'XXXX', msgId: 'p1:2:abc', fromPeer: 'p1', seq: 2, type: 'action_discard' };
  const outOfOrder = { roomCode: 'MJ88', msgId: 'p1:3:abc', fromPeer: 'p1', seq: 1, type: 'action_discard' };
  const nextSeq = { roomCode: 'MJ88', msgId: 'p1:4:abc', fromPeer: 'p1', seq: 2, type: 'action_discard' };
  assert.equal(tr._validateEnvelope(validMsg), true);
  assert.equal(tr._validateEnvelope(validMsg), false, 'Replay message must be rejected!');
  assert.equal(tr._validateEnvelope(wrongRoom), false, 'Wrong room must be rejected!');
  assert.equal(tr._validateEnvelope(outOfOrder), false, 'Out-of-order sequence must be rejected!');
  assert.equal(tr._validateEnvelope(nextSeq), true);
}

// 6. Simultaneous claim priority arbitration (Hu > Kong/Pong > Chi, multiRon vs 截胡)
{
  const d = [
    { seat: 1, action: { type: 'chi' } },
    { seat: 2, action: { type: 'pong' } },
    { seat: 3, action: { type: 'hu' } }
  ];
  assert.equal(C.arbitrateClaims(d, 0, { multiRon: false }).type, 'hu');
  assert.equal(C.arbitrateClaims(d, 0, { multiRon: false }).winners[0].seat, 3);
  assert.equal(C.arbitrateClaims(d.slice(0, 2), 0, {}).type, 'pong');
  assert.equal(C.arbitrateClaims(d.slice(0, 1), 0, {}).type, 'chi');
}

const ms = Date.now() - start;
console.log(`PASS crypto-p2p (${ms}ms): SRA-144=OK, SRA-136=OK, tamper-reject=OK, claim-commit=OK, spectator-filter=OK, replay/order-guard=OK, arb=OK`);
