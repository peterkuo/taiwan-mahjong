/*
 * Taiwan 16-Tile Mahjong AI, Exact Shanten, Ukeire, Defense Risk & "◎ Eval" Engine.
 * Strict information isolation: AI ONLY sees makePublicView(state, seat).
 * Zero peeking at wall order or opponents' concealed hands!
 * Levels L1..L6 calibrated via Duplicate 4-seat rotation (tools/calibrate-levels.mjs).
 * Pure JS, zero external dependencies. MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const T = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./mahjong-tiles.js')
    : root.MahjongTiles;
  const C = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./twmj-core.js')
    : root.TwmjCore;

  // Strict Information Isolation Filter: NEVER exposes wall order or opponents' concealed hands!
  function makePublicView(state, seat) {
    const p = state.players[seat];
    return {
      seat,
      rules: Object.assign({}, state.rules),
      roundWind: state.roundWind,
      dealerSeat: state.dealerSeat,
      seatWind: C.seatWindOf(state, seat),
      streak: state.streak,
      handNumber: state.handNumber,
      wallRemaining: Math.max(0, state.wallEnd - state.wallStart),
      turnCount: state.turnCount,
      turnPhase: state.turnPhase,
      currentTurn: state.currentTurn,
      lastDrawnUid: state.currentTurn === seat ? state.lastDrawnUid : null,
      lastDiscard: state.lastDiscard ? Object.assign({}, state.lastDiscard) : null,
      isLastWallTile: state.isLastWallTile,
      isRiverBottom: state.isRiverBottom,
      justDrewFromKong: state.currentTurn === seat ? state.justDrewFromKong : false,
      myHand: p.hand.slice(),
      myFlowers: p.flowers.slice(),
      myMigui: p.migui,
      myMissedWin: p.missedWin,
      players: state.players.map((pl, idx) => ({
        seat: idx,
        handCount: pl.hand.length,
        melds: pl.melds.map(m => ({
          kind: m.kind,
          tile: m.kind === 'ankan' && idx !== seat && state.phase !== 'ended' ? -1 : m.tile,
          uids: m.kind === 'ankan' ? [] : m.uids.slice(),
          fromSeat: m.fromSeat
        })),
        flowers: pl.flowers.slice(),
        discards: pl.discards.map(d => ({ uid: d.uid, claimed: d.claimed, isMiguiDeclare: d.isMiguiDeclare })),
        migui: pl.migui
      }))
    };
  }

  // Visible counts for tileTypes 0..33 strictly from public view (own hand + open melds + all rivers)
  function getVisibleCounts(pubView) {
    const vis = new Int8Array(34);
    for (const u of pubView.myHand) {
      const t = T.tileType(u);
      if (t >= 0 && t < 34) vis[t]++;
    }
    for (const pl of pubView.players) {
      for (const d of pl.discards) {
        const t = T.tileType(d.uid);
        if (t >= 0 && t < 34) vis[t]++;
      }
      for (const m of pl.melds) {
        if (m.kind === 'ankan') {
          // Only own ankan tileType is known! (For opponents, keep safe hidden count)
          if (m.tile >= 0) vis[m.tile] += 4;
        } else {
          for (const u of m.uids) {
            const t = T.tileType(u);
            if (t >= 0 && t < 34) vis[t]++;
          }
        }
      }
    }
    return vis;
  }

  // ---- Fast Exact 16-Tile Standard Shanten (5 melds + 1 pair) ----
  // Memoized suit solver returning Pareto-optimal (melds, taatsu) pairs for 9-rank suit
  const suitCache = new Map();

  function suitKey(arr) {
    let k = 0;
    for (let i = 0; i < 9; i++) k = k * 5 + arr[i];
    return k;
  }

  function solveSuitRaw(arr, idx, melds, taatsu, best) {
    while (idx < 9 && arr[idx] === 0) idx++;
    if (idx >= 9) {
      const prev = best[melds];
      if (prev === undefined || taatsu > prev) best[melds] = taatsu;
      return;
    }
    const c = arr[idx];
    // Skip (leave as isolated / float)
    if (c < 3) {
      const saved = arr[idx];
      arr[idx] = 0;
      solveSuitRaw(arr, idx + 1, melds, taatsu, best);
      arr[idx] = saved;
    }
    // Triplet (meld)
    if (c >= 3) {
      arr[idx] -= 3;
      solveSuitRaw(arr, idx, melds + 1, taatsu, best);
      arr[idx] += 3;
    }
    // Sequence (meld)
    if (idx <= 6 && arr[idx] >= 1 && arr[idx + 1] >= 1 && arr[idx + 2] >= 1) {
      arr[idx]--; arr[idx + 1]--; arr[idx + 2]--;
      solveSuitRaw(arr, idx, melds + 1, taatsu, best);
      arr[idx]++; arr[idx + 1]++; arr[idx + 2]++;
    }
    // Pair (taatsu)
    if (c >= 2) {
      arr[idx] -= 2;
      solveSuitRaw(arr, idx, melds, taatsu + 1, best);
      arr[idx] += 2;
    }
    // Ryanmen / Penchan (i, i+1)
    if (idx <= 7 && arr[idx] >= 1 && arr[idx + 1] >= 1) {
      arr[idx]--; arr[idx + 1]--;
      solveSuitRaw(arr, idx, melds, taatsu + 1, best);
      arr[idx]++; arr[idx + 1]++;
    }
    // Kanchan (i, i+2)
    if (idx <= 6 && arr[idx] >= 1 && arr[idx + 2] >= 1) {
      arr[idx]--; arr[idx + 2]--;
      solveSuitRaw(arr, idx, melds, taatsu + 1, best);
      arr[idx]++; arr[idx + 2]++;
    }
  }

  function getSuitFrontiers(arr) {
    const k = suitKey(arr);
    const cached = suitCache.get(k);
    if (cached) return cached;
    const best = {};
    solveSuitRaw(arr.slice(), 0, 0, 0, best);
    const pairs = Object.keys(best).map(m => [Number(m), best[m]]);
    if (suitCache.size < 25000) suitCache.set(k, pairs);
    return pairs;
  }

  function computeStandardShantenNoPair(counts34, targetMelds) {
    const s0 = getSuitFrontiers([counts34[0], counts34[1], counts34[2], counts34[3], counts34[4], counts34[5], counts34[6], counts34[7], counts34[8]]);
    const s1 = getSuitFrontiers([counts34[9], counts34[10], counts34[11], counts34[12], counts34[13], counts34[14], counts34[15], counts34[16], counts34[17]]);
    const s2 = getSuitFrontiers([counts34[18], counts34[19], counts34[20], counts34[21], counts34[22], counts34[23], counts34[24], counts34[25], counts34[26]]);
    let hM = 0, hT = 0;
    for (let i = 27; i < 34; i++) {
      if (counts34[i] >= 3) hM++;
      else if (counts34[i] === 2) hT++;
    }
    let bestSh = 2 * targetMelds;
    for (let i = 0; i < s0.length; i++) {
      const m0 = s0[i][0], t0 = s0[i][1];
      for (let j = 0; j < s1.length; j++) {
        const m1 = s1[j][0], t1 = s1[j][1];
        for (let k = 0; k < s2.length; k++) {
          const m = m0 + m1 + s2[k][0] + hM;
          const t = Math.min(targetMelds - m, t0 + t1 + s2[k][1] + hT);
          const sh = 2 * (targetMelds - m) - t;
          if (sh < bestSh) bestSh = sh;
        }
      }
    }
    return bestSh;
  }

  function calculateStandardShanten(counts34, openMeldsCount) {
    const targetMelds = 5 - openMeldsCount;
    if (targetMelds < 0) return 10;
    const c = Int8Array.from(counts34);
    let minSh = computeStandardShantenNoPair(c, targetMelds); // without pair
    for (let i = 0; i < 34; i++) {
      if (c[i] >= 2) {
        c[i] -= 2;
        const sh = computeStandardShantenNoPair(c, targetMelds) - 1;
        c[i] += 2;
        if (sh < minSh) minSh = sh;
      }
    }
    return minSh;
  }

  // Exact Ligu / 嚦咕嚦咕 shanten (7 pairs + 1 triplet, 0 open melds)
  function calculateLiguShanten(counts34, openMeldsCount, rules) {
    if (!rules || !rules.allowLigu || openMeldsCount !== 0) return 99;
    let best = 99;
    for (let t = 0; t < 34; t++) {
      if (counts34[t] === 0) continue;
      const tripDeficit = 3 - Math.min(3, counts34[t]);
      let pairs = 0;
      for (let i = 0; i < 34; i++) {
        const rem = counts34[i] - (i === t ? Math.min(3, counts34[i]) : 0);
        pairs += Math.floor(rem / 2);
      }
      const sh = tripDeficit + Math.max(0, 7 - pairs) - 1;
      if (sh < best) best = sh;
    }
    if (rules.liguMode === 'both') {
      let pairs = 0;
      for (let i = 0; i < 34; i++) pairs += Math.floor(counts34[i] / 2);
      const shAlt = 8 - pairs - 1;
      if (shAlt < best) best = shAlt;
    }
    return best;
  }

  function calculateShanten(counts34, openMeldsCount, rules) {
    const std = calculateStandardShanten(counts34, openMeldsCount);
    const ligu = calculateLiguShanten(counts34, openMeldsCount, rules);
    return Math.min(std, ligu);
  }

  // Exact Ukeire (effective draws reducing shanten strictly) using ONLY visible counts!
  function calculateUkeire(counts34, openMeldsCount, visibleCounts, rules) {
    const curSh = calculateShanten(counts34, openMeldsCount, rules);
    if (curSh <= -1) return { shanten: -1, kinds: [], count: 0 };
    const kinds = [];
    let count = 0;
    const c = Int8Array.from(counts34);
    for (let t = 0; t < 34; t++) {
      const rem = Math.max(0, 4 - visibleCounts[t]);
      if (rem <= 0 || c[t] >= 4) continue;
      c[t]++;
      const nextSh = calculateShanten(c, openMeldsCount, rules);
      c[t]--;
      if (nextSh < curSh) {
        kinds.push({ tileType: t, remaining: rem });
        count += rem;
      }
    }
    return { shanten: curSh, kinds, count };
  }

  // ---- Defense Risk Estimator (Genbutsu / Suji / Kabe / Dead Honors) ----
  function estimateDanger(tileType, pubView) {
    const vis = getVisibleCounts(pubView);
    const visCount = vis[tileType];
    const seat = pubView.seat;
    const tags = [];
    let maxOppDanger = 0;

    for (const pl of pubView.players) {
      if (pl.seat === seat) continue;
      const riverTypes = pl.discards.map(d => T.tileType(d.uid));
      const isGenbutsu = riverTypes.includes(tileType);
      const isDealer = pl.seat === pubView.dealerSeat;
      const melds = pl.melds.length;
      const migui = pl.migui;
      const riverLen = pl.discards.length;

      // Threat weight (0..1)
      let threat = 0.08;
      if (migui) threat = 1.0;
      else if (melds >= 3) threat = 0.72;
      else if (melds === 2) threat = 0.44;
      else if (riverLen >= 10) threat = 0.56;
      else if (riverLen >= 7) threat = 0.34;
      else if (riverLen >= 4) threat = 0.18;
      if (isDealer && threat >= 0.3) threat = Math.min(1.0, threat + 0.15);

      if (isGenbutsu) {
        if (!tags.includes('genbutsu')) tags.push('genbutsu');
        continue; // 0 danger against this opponent
      }

      if (migui && !tags.includes('miguiThreat')) tags.push('miguiThreat');
      if (isDealer && threat >= 0.45 && !tags.includes('dealerThreat')) tags.push('dealerThreat');

      let base = 42; // generic unseen suited middle tile
      if (tileType >= 27) {
        // Honors
        if (visCount >= 4) { base = 1; if (!tags.includes('deadHonor')) tags.push('deadHonor'); }
        else if (visCount === 3) { base = 6; if (!tags.includes('deadHonor')) tags.push('deadHonor'); }
        else if (visCount === 2) { base = 18; }
        else if (visCount === 1) { base = 36; if (riverLen >= 7 && !tags.includes('liveHonor')) tags.push('liveHonor'); }
        else { base = 54; if (riverLen >= 6 && !tags.includes('liveHonor')) tags.push('liveHonor'); }
      } else {
        const r = tileType % 9; // 0..8
        const baseSuit = tileType - r;
        // Edge / terminal safety slightly lower
        if (r === 0 || r === 8) base = 24;
        else if (r === 1 || r === 7) base = 35;
        else if (r === 2 || r === 6) base = 45;
        else base = 52;

        // Suji (筋牌): opponent discarded r±3
        const sujiLeft = r >= 3 && riverTypes.includes(baseSuit + r - 3);
        const sujiRight = r <= 5 && riverTypes.includes(baseSuit + r + 3);
        if ((r <= 2 && sujiRight) || (r >= 6 && sujiLeft) || (sujiLeft && sujiRight)) {
          base *= 0.42;
          if (!tags.includes('suji')) tags.push('suji');
        } else if (sujiLeft || sujiRight) {
          base *= 0.72;
          if (!tags.includes('suji')) tags.push('suji');
        }

        // Kabe / No-Chance (壁牌): 4 copies of adjacent tile visible blocks ryanmen
        const adjBlocks = [];
        if (r >= 1 && vis[baseSuit + r - 1] >= 4) adjBlocks.push('left');
        if (r <= 7 && vis[baseSuit + r + 1] >= 4) adjBlocks.push('right');
        if (adjBlocks.length >= 2) {
          base *= 0.25;
          if (!tags.includes('kabe')) tags.push('kabe');
        } else if (adjBlocks.length === 1) {
          base *= 0.65;
          if (!tags.includes('kabe')) tags.push('kabe');
        }
      }

      const d = Math.round(Math.min(100, base * (0.45 + threat * 1.15)));
      if (d > maxOppDanger) maxOppDanger = d;
    }

    const riskLevel = maxOppDanger <= 5 ? 'safe'
      : maxOppDanger <= 24 ? 'low'
      : maxOppDanger <= 50 ? 'mid' : 'high';
    return { score: maxOppDanger, level: riskLevel, tags };
  }

  // ---- Tai Potential Heuristic (L4-L6) ----
  function estimateTaiPotential(counts34, pubView) {
    const me = pubView.players[pubView.seat];
    const isMenqing = me.melds.every(m => m.kind === 'ankan');
    let score = isMenqing ? 1.0 : 0;
    const roundWindT = 27 + (pubView.roundWind % 4);
    const seatWindT = 27 + (pubView.seatWind ?? C.seatWindOf(pubView, pubView.seat));

    // Suit concentration (混一色 / 清一色 potential)
    const suitCounts = [0, 0, 0, 0];
    for (let i = 0; i < 34; i++) suitCounts[T.suitOfType(i)] += counts34[i];
    for (const m of me.melds) suitCounts[T.suitOfType(m.tile)] += 3;
    const maxSuit = Math.max(suitCounts[0], suitCounts[1], suitCounts[2]);
    if (maxSuit >= 11 && maxSuit + suitCounts[3] >= 14) score += 2.2;
    else if (maxSuit >= 9 && maxSuit + suitCounts[3] >= 12) score += 0.9;

    // Dragon / Wind value triplets & pairs
    for (let t = 27; t < 34; t++) {
      const isVal = t >= 31 || t === roundWindT || t === seatWindT;
      if (!isVal) continue;
      if (counts34[t] >= 3) score += 1.4;
      else if (counts34[t] === 2) score += 0.65;
    }

    // Triplet count (碰碰胡 / 暗刻)
    let triplets = 0, pairs = 0;
    for (let i = 0; i < 34; i++) {
      if (counts34[i] >= 3) triplets++;
      else if (counts34[i] === 2) pairs++;
    }
    if (triplets + me.melds.filter(m => m.kind !== 'chi').length >= 3) score += 1.1;
    if (pairs >= 4 && pubView.rules.allowLigu && isMenqing) score += 1.5;

    // Keep isolated middle tiles slightly over terminals early on
    let shapeBonus = 0;
    for (let i = 0; i < 27; i++) {
      if (counts34[i] <= 0) continue;
      const r = i % 9;
      if (r >= 2 && r <= 6) shapeBonus += counts34[i] * 0.06;
      else if (r === 1 || r === 7) shapeBonus += counts34[i] * 0.03;
    }
    return score + shapeBonus;
  }

  // ---- Evaluate All Discard Candidates ("◎ 評估" + AI decision core) ----
  function evaluateDiscards(pubView, level) {
    const lv = Math.max(1, Math.min(6, Number(level) || 6));
    const me = pubView.players[pubView.seat];
    const vis = getVisibleCounts(pubView);
    const counts = C.countsFromUids(pubView.myHand || []);
    const openMelds = me.melds.length;
    const myShantenBefore = calculateShanten(counts, openMelds, pubView.rules);

    // Determine max opponent threat
    let maxThreat = 0;
    for (const pl of pubView.players) {
      if (pl.seat === pubView.seat) continue;
      if (pl.migui) maxThreat = Math.max(maxThreat, 1.0);
      else if (pl.melds.length >= 3) maxThreat = Math.max(maxThreat, 0.72);
      else if (pl.melds.length === 2) maxThreat = Math.max(maxThreat, 0.44);
      else if (pl.discards.length >= 10) maxThreat = Math.max(maxThreat, 0.56);
    }

    const candidates = [];
    const seen = new Set();
    const myHand = pubView.myHand;

    for (const uid of myHand) {
      const t = T.tileType(uid);
      if (seen.has(t)) continue;
      seen.add(t);
      const sampleUid = (pubView.lastDrawnUid != null && T.tileType(pubView.lastDrawnUid) === t && myHand.includes(pubView.lastDrawnUid))
        ? pubView.lastDrawnUid
        : uid;
      counts[t]--;
      const uk = calculateUkeire(counts, openMelds, vis, pubView.rules);
      const taiPot = estimateTaiPotential(counts, pubView);
      const danger = estimateDanger(t, pubView);
      counts[t]++;

      // If migui-locked, only drawn tile is legally discardable
      const legal = !pubView.myMigui || pubView.lastDrawnUid === null || sampleUid === pubView.lastDrawnUid;

      // EV Score scaled cleanly per level philosophy:
      // - Keep full tile efficiency (shanten + Ukeire) in early game when maxThreat is low
      // - Scale defense folding aggressively when an opponent poses a real threat (maxThreat >= 0.44)
      const shPenalty = uk.shanten * 1000;
      const ukeireGain = uk.count * (lv >= 3 ? 16 : 8);
      const taiGain = lv >= 4 ? taiPot * 6 : 0;
      const activeThreat = Math.max(0, maxThreat - 0.36);
      const dangerWeight = lv >= 6
        ? (uk.shanten === 0 ? 0.25 : uk.shanten === 1 ? 0.95 : 2.8) * (activeThreat * 1.8 + (maxThreat >= 0.72 ? 0.4 : 0))
        : lv >= 5
          ? (uk.shanten === 0 ? 0.2 : uk.shanten === 1 ? 0.7 : 2.2) * (activeThreat * 1.4)
          : lv >= 4
            ? 0.15 * activeThreat
            : 0;
      const dangerPenalty = danger.score * dangerWeight;

      // Endgame exhaustive-draw tenpai bonus (L6)
      const endgameBonus = (lv >= 6 && pubView.wallRemaining <= pubView.rules.ironWall + 12 && uk.shanten === 0) ? 180 : 0;

      // L6 tie-breaker: prefer discarding isolated guest honors / terminals first, keeping flexible connectors
      const isValHonor = t >= 31 || t === 27 + (pubView.roundWind % 4) || t === 27 + (pubView.seatWind ?? C.seatWindOf(pubView, pubView.seat));
      const flexDiscardBonus = (lv >= 6)
        ? (t >= 27 ? (isValHonor ? 0.5 : 4.5) : (t % 9 === 0 || t % 9 === 8 ? 2.5 : (t % 9 === 1 || t % 9 === 7 ? 0.8 : 0)))
        : (lv >= 5 && t >= 27 && !isValHonor ? 2.0 : 0);

      // L6 subtle 1-step follow-up: bonus when dropping a tile leaves higher tenpai/multi-sided count potential
      let nextQual = 0;
      if (lv >= 6 && uk.shanten === 1 && uk.count > 0) {
        for (const w of uk.kinds) {
          const wt = w.tileType;
          if (wt < 27) {
            const wr = wt % 9;
            nextQual += (wr >= 2 && wr <= 6 ? 1.4 : 0.7) * w.remaining;
          } else {
            nextQual += 0.4 * w.remaining;
          }
        }
      }

      // Fold check: if far behind against strong threat, prioritize safety strongly
      let ev = -shPenalty + ukeireGain + taiGain + endgameBonus + flexDiscardBonus + nextQual * 0.45 - dangerPenalty;
      let advice = 'balance';
      if (maxThreat >= 0.72 && uk.shanten >= 2 && danger.level === 'safe') {
        advice = 'fold';
        if (lv >= 5) ev += 720;
      } else if (uk.shanten === 0 && uk.count >= 3) {
        advice = 'push';
      } else if (maxThreat >= 0.72 && uk.shanten >= 2 && danger.level === 'high') {
        advice = 'fold';
      } else if (uk.shanten <= 1 && danger.level !== 'high') {
        advice = 'push';
      }

      candidates.push({
        tileType: t,
        sampleUid,
        legal,
        shanten: uk.shanten,
        ukeireKinds: uk.kinds.length,
        ukeireCount: uk.count,
        waits: uk.kinds,
        taiPotential: Number(taiPot.toFixed(2)),
        riskScore: danger.score,
        riskLevel: danger.level,
        riskTags: danger.tags,
        advice,
        ev: Number(ev.toFixed(1))
      });
    }

    candidates.sort((a, b) => {
      if (a.legal !== b.legal) return a.legal ? -1 : 1;
      return b.ev - a.ev;
    });

    return {
      shanten: myShantenBefore,
      maxThreat: Number(maxThreat.toFixed(2)),
      posture: (maxThreat >= 0.72 && myShantenBefore >= 2) ? 'fold' : (myShantenBefore <= 0 ? 'push' : 'balance'),
      candidates
    };
  }

  // ---- AI Move Selection (L1..L6) ----
  function pickDiscard(pubView, level, rng) {
    if (pubView.myMigui && pubView.lastDrawnUid != null && pubView.myHand.includes(pubView.lastDrawnUid)) {
      return pubView.lastDrawnUid;
    }
    const lv = Math.max(1, Math.min(6, Number(level) || 3));
    const r = rng || Math.random;
    const evalRes = evaluateDiscards(pubView, lv);
    const legal = evalRes.candidates.filter(c => c.legal);
    if (legal.length === 0) return pubView.myHand[0];

    if (lv === 1) {
      // L1: High randomness, occasionally picks weak discard
      if (r() < 0.52) return legal[Math.floor(r() * legal.length)].sampleUid;
      const top = legal.slice(0, Math.min(4, legal.length));
      return top[Math.floor(r() * top.length)].sampleUid;
    }
    if (lv === 2) {
      // L2: Mostly shanten greedy, 26% noise
      if (r() < 0.26) {
        const top = legal.slice(0, Math.min(3, legal.length));
        return top[Math.floor(r() * top.length)].sampleUid;
      }
      return legal[0].sampleUid;
    }
    if (lv === 3) {
      // L3: Pure shanten + Ukeire (zero noise, deterministic best efficiency)
      const pure = legal.slice().sort((a, b) => (a.shanten - b.shanten) || (b.ukeireCount - a.ukeireCount));
      return pure[0].sampleUid;
    }
    return legal[0].sampleUid;
  }

  function chooseSelfAction(pubView, selfActions, level, rng) {
    const lv = Math.max(1, Math.min(6, Number(level) || 3));
    const r = rng || Math.random;
    // Always take self-draw win (L1 has small 5% miss chance? No, spec L1-L3 says L3 0% miss, keep win always fun!)
    const zimo = selfActions.find(a => a.type === 'zimo');
    if (zimo) return zimo;

    // Ankan / Kakan
    const kongAct = selfActions.find(a => a.type === 'ankan' || a.type === 'kakan');
    if (kongAct) {
      const counts = C.countsFromUids(pubView.myHand);
      const mySh = calculateShanten(counts, pubView.players[pubView.seat].melds.length, pubView.rules);
      if (lv <= 2) {
        if (r() < 0.65) return kongAct;
      } else if (lv >= 4) {
        // Smart kong check: preserve menqing/waits if already tenpai with high danger
        const enemyMigui = pubView.players.some(pl => pl.seat !== pubView.seat && pl.migui);
        if (enemyMigui && kongAct.type === 'kakan') return null; // avoid getting robbed!
        const nextC = Int8Array.from(counts);
        if (kongAct.type === 'ankan') nextC[kongAct.tileType] = 0;
        else nextC[kongAct.tileType] -= 1;
        const nextSh = calculateShanten(nextC, pubView.players[pubView.seat].melds.length + 1, pubView.rules);
        if (nextSh <= mySh) return kongAct;
      } else {
        return kongAct;
      }
    }

    // Migui declaration
    const migui = selfActions.find(a => a.type === 'migui');
    if (migui && pubView.rules.allowMigui && lv >= 3) {
      const best = migui.options.slice().sort((a, b) => b.waits.length - a.waits.length)[0];
      if (best && best.waits.length >= 2) {
        return { type: 'migui_discard', uid: best.uid };
      }
    }
    return null;
  }

  function chooseClaim(pubView, legalClaims, level, rng) {
    const lv = Math.max(1, Math.min(6, Number(level) || 3));
    const r = rng || Math.random;
    const hu = legalClaims.find(c => c.type === 'hu');
    if (hu) return hu; // Never miss Ron

    if (lv === 1) {
      // L1 calls loosely
      if (r() < 0.45 && legalClaims.length) return legalClaims[Math.floor(r() * legalClaims.length)];
      return { type: 'pass' };
    }

    const me = pubView.players[pubView.seat];
    const counts = C.countsFromUids(pubView.myHand);
    const vis = getVisibleCounts(pubView);
    const openBefore = me.melds.length;
    const isMenqing = me.melds.every(m => m.kind === 'ankan');
    const shBefore = calculateShanten(counts, openBefore, pubView.rules);
    const roundWindT = 27 + (pubView.roundWind % 4);
    const seatWindT = 27 + (pubView.seatWind ?? C.seatWindOf(pubView, pubView.seat));
    const oppThreat = pubView.players.some(pl => pl.seat !== pubView.seat && (pl.migui || pl.melds.length >= 3));

    let bestClaim = { type: 'pass' };
    let bestGain = 0;

    for (const cl of legalClaims) {
      if (cl.type === 'pass') continue;
      const nextC = Int8Array.from(counts);
      if (cl.type === 'kong') {
        nextC[cl.tileType] -= 3;
        if (oppThreat && lv >= 5) continue;
      } else if (cl.type === 'pong') {
        nextC[cl.tileType] -= 2;
      } else if (cl.type === 'chi') {
        for (const u of cl.useUids) nextC[T.tileType(u)]--;
      } else continue;

      const isValueHonor = cl.tileType >= 31 || cl.tileType === roundWindT || cl.tileType === seatWindT;
      // Compute best shanten after discard (for pong/chi) or direct (kong draws 1)
      let shAfter = calculateShanten(nextC, openBefore + 1, pubView.rules);
      if (cl.type === 'pong' || cl.type === 'chi') {
        let minD = 99;
        for (let t = 0; t < 34; t++) {
          if (nextC[t] <= 0) continue;
          nextC[t]--;
          const dSh = calculateShanten(nextC, openBefore + 1, pubView.rules);
          nextC[t]++;
          if (dSh < minD) minD = dSh;
        }
        shAfter = minD;
      }

      let gain = (shBefore - shAfter);
      if (lv === 2) {
        if (gain >= 0 && r() < 0.55) { bestClaim = cl; break; }
      } else if (lv === 3) {
        // Basic efficiency calling: call if strictly reduces shanten
        if (gain > bestGain || (gain === 0 && isValueHonor && cl.type !== 'chi')) {
          bestGain = gain + (isValueHonor ? 0.2 : 0);
          bestClaim = cl;
        }
      } else {
        // L4-L6: Smart speed + tai calling!
        // Always prioritize reaching tenpai quickly; value honors / open hands call freely;
        // protect 門清一摸三 only when far from tenpai and gaining little efficiency.
        let score = gain * 100;
        if (isValueHonor && cl.type !== 'chi') score += 110;
        if (isMenqing && pubView.rules.menqingBonus3) {
          if (shAfter <= 0) score += 85;       // jump to tenpai!
          else if (shAfter === 1) score += 20; // strong push to iishanten
          else if (shBefore >= 4 && !isValueHonor && cl.type === 'chi') score -= 45;
          else score -= 18;
        }
        // Speed bonus: check resulting best Ukeire when L5/L6
        if (lv >= 5 && (cl.type === 'pong' || cl.type === 'chi') && shAfter < shBefore) {
          let bestUk = 0;
          for (let t = 0; t < 34; t++) {
            if (nextC[t] <= 0) continue;
            nextC[t]--;
            const uk = calculateUkeire(nextC, openBefore + 1, vis, pubView.rules);
            nextC[t]++;
            if (uk.shanten === shAfter && uk.count > bestUk) bestUk = uk.count;
          }
          score += bestUk * 1.5;
        }
        if (cl.type === 'pong' && vis[cl.tileType] <= 2) score += 18;
        if (oppThreat && shAfter >= 2 && lv >= 5) score -= 90;

        if (score >= 70 && score > bestGain) {
          bestGain = score;
          bestClaim = cl;
        }
      }
    }
    return bestClaim;
  }

  // Wrapper for full UI "◎ 評估" panel
  function evaluateHand(pubView, level) {
    return evaluateDiscards(pubView, level || 6);
  }

  const api = {
    makePublicView,
    getVisibleCounts,
    calculateStandardShanten,
    calculateLiguShanten,
    calculateShanten,
    calculateUkeire,
    estimateDanger,
    estimateTaiPotential,
    evaluateDiscards,
    evaluateHand,
    pickDiscard,
    chooseSelfAction,
    chooseClaim
  };

  root.TwmjAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
