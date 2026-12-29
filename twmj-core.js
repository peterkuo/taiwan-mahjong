/*
 * Complete Taiwan 16-Tile Mahjong Core Engine (Mahjong Family Master Template).
 * Covers: 144/136-tile wall, opening deal & dead-wall flower replacement, iron-8-pair draw,
 *         chi/pong/ming-kong/an-kong/ka-kong (robbing the kong), priority arbitration,
 *         5-meld+1-pair & Ligu decomposition, exact Taiwan tai scoring (virtual points only),
 *         round wind / dealer rotation / 2N+1 streak, missed-win (過水), Undo/Redo snapshots,
 *         record export/import (TAIWAN-MAHJONG-RECORD v1), URL rule sync, and 8 curated puzzles.
 * Zero external dependencies. MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const T = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./mahjong-tiles.js')
    : root.MahjongTiles;

  const DEFAULT_RULES = {
    withFlowers: true,      // 144 tiles (false = 136 tiles)
    ironWall: 16,           // 鐵八墩流局剩餘牌數 (0..16)
    winds: 4,               // 1 = 東風圈, 4 = 一將 (東南西北)
    basePts: 100,           // 虛擬底點 (純休閒零賭博)
    taiPts: 20,             // 虛擬台點
    menqingBonus3: true,    // 門清一摸三
    streakFormula: '2n+1',  // '2n+1' | '2n'
    multiRon: false,        // false = 截胡, true = 一炮多響
    allowLigu: false,       // 嚦咕嚦咕 / 八對半 (7對1刻 8台)
    liguMode: 'triplet',    // 'triplet' (7對+1刻) | 'both' (另容8對+1單)
    allowMigui: false,      // 咪幾 / 報聽 (+4 台, 天地聽 +8 台)
    allowRenhu: true,       // 人胡 (+16 台)
    pinghuAllowFlower: false,
    pinghuAllowTsumo: false,
    pinghuAllowOpen: false
  };

  const RULE_PRESETS = {
    taiwanClassic: Object.assign({}, DEFAULT_RULES),
    taiwanNoFlower: Object.assign({}, DEFAULT_RULES, { withFlowers: false }),
    taiwanLigu: Object.assign({}, DEFAULT_RULES, { allowLigu: true, multiRon: true, allowMigui: true }),
    casualFast: Object.assign({}, DEFAULT_RULES, { winds: 1, basePts: 100, taiPts: 20, allowLigu: true })
  };

  function validTablePoint(key, value) {
    if (!Number.isSafeInteger(value)) return false;
    if (key === 'basePts') return value >= 0 && value <= 99999;
    if (key === 'taiPts') return value >= 1 && value <= 99999;
    return false;
  }

  function normalizeRules(r) {
    const o = Object.assign({}, DEFAULT_RULES, r || {});
    o.withFlowers = Boolean(o.withFlowers);
    o.ironWall = [0, 8, 12, 16].includes(Number(o.ironWall)) ? Number(o.ironWall) : 16;
    o.winds = [1, 2, 4].includes(Number(o.winds)) ? Number(o.winds) : 4;
    if (typeof o.basePts === 'string' && /^[0-9]+$/.test(o.basePts)) o.basePts = Number(o.basePts);
    o.basePts = validTablePoint('basePts', o.basePts) ? o.basePts : DEFAULT_RULES.basePts;
    if (typeof o.taiPts === 'string' && /^[0-9]+$/.test(o.taiPts)) o.taiPts = Number(o.taiPts);
    o.taiPts = validTablePoint('taiPts', o.taiPts) ? o.taiPts : DEFAULT_RULES.taiPts;
    o.menqingBonus3 = Boolean(o.menqingBonus3);
    o.streakFormula = o.streakFormula === '2n' ? '2n' : '2n+1';
    o.multiRon = Boolean(o.multiRon);
    o.allowLigu = Boolean(o.allowLigu);
    o.liguMode = o.liguMode === 'both' ? 'both' : 'triplet';
    o.allowMigui = Boolean(o.allowMigui);
    o.allowRenhu = Boolean(o.allowRenhu);
    o.pinghuAllowFlower = Boolean(o.pinghuAllowFlower);
    o.pinghuAllowTsumo = Boolean(o.pinghuAllowTsumo);
    o.pinghuAllowOpen = Boolean(o.pinghuAllowOpen);
    return o;
  }

  function detectPreset(rules) {
    const r = normalizeRules(rules);
    for (const [k, p] of Object.entries(RULE_PRESETS)) {
      if (Object.keys(DEFAULT_RULES).every(key => r[key] === p[key])) return k;
    }
    return 'custom';
  }

  function encodeRules(rules) {
    const r = normalizeRules(rules);
    return [
      r.withFlowers ? 1 : 0, r.ironWall, r.winds, r.basePts, r.taiPts,
      r.menqingBonus3 ? 1 : 0, r.streakFormula === '2n' ? 0 : 1,
      r.multiRon ? 1 : 0, r.allowLigu ? 1 : 0, r.liguMode === 'both' ? 1 : 0,
      r.allowMigui ? 1 : 0, r.allowRenhu ? 1 : 0
    ].join('.');
  }

  function decodeRules(str) {
    if (!str || typeof str !== 'string') return normalizeRules();
    const parts = str.split('.');
    if (parts.length < 12) return normalizeRules();
    return normalizeRules({
      withFlowers: parts[0] === '1',
      ironWall: Number(parts[1]),
      winds: Number(parts[2]),
      basePts: Number(parts[3]),
      taiPts: Number(parts[4]),
      menqingBonus3: parts[5] === '1',
      streakFormula: parts[6] === '0' ? '2n' : '2n+1',
      multiRon: parts[7] === '1',
      allowLigu: parts[8] === '1',
      liguMode: parts[9] === '1' ? 'both' : 'triplet',
      allowMigui: parts[10] === '1',
      allowRenhu: parts[11] === '1'
    });
  }

  // Deterministic PRNG (Mulberry32) for tests, calibration & reproducible records
  function createRng(seed) {
    let s = (Number(seed) || 1) >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleArray(arr, rng) {
    const out = arr.slice();
    const r = rng || Math.random;
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
  }

  function countsFromUids(uids) {
    const c = new Int8Array(34);
    for (let i = 0; i < uids.length; i++) {
      const t = T.tileType(uids[i]);
      if (t >= 0 && t < 34) c[t]++;
    }
    return c;
  }

  function countsFromTypes(types) {
    const c = new Int8Array(34);
    for (let i = 0; i < types.length; i++) {
      const t = types[i];
      if (t >= 0 && t < 34) c[t]++;
    }
    return c;
  }

  function cloneState(st) {
    if (typeof structuredClone === 'function') return structuredClone(st);
    try {
      return JSON.parse(JSON.stringify(st));
    } catch {
      return Object.assign({}, st);
    }
  }

  // ---- Winning Hand Decomposition (5 melds + 1 pair, plus Ligu) ----
  function decomposeMeldsRecursive(counts, needMelds, acc, results, limit) {
    if (results.length >= limit) return;
    if (needMelds === 0) {
      results.push(acc.slice());
      return;
    }
    let idx = -1;
    for (let i = 0; i < 34; i++) {
      if (counts[i] > 0) { idx = i; break; }
    }
    if (idx < 0) return;

    // Try triplet
    if (counts[idx] >= 3) {
      counts[idx] -= 3;
      acc.push({ kind: 'triplet', tile: idx, open: false });
      decomposeMeldsRecursive(counts, needMelds - 1, acc, results, limit);
      acc.pop();
      counts[idx] += 3;
    }

    // Try sequence (only suited tiles, rank 1..7)
    if (idx < 27 && (idx % 9) <= 6 && counts[idx + 1] > 0 && counts[idx + 2] > 0) {
      counts[idx]--; counts[idx + 1]--; counts[idx + 2]--;
      acc.push({ kind: 'seq', tile: idx, open: false });
      decomposeMeldsRecursive(counts, needMelds - 1, acc, results, limit);
      acc.pop();
      counts[idx]++; counts[idx + 1]++; counts[idx + 2]++;
    }
  }

  function findStandardDecompositions(counts34, neededMelds, limit) {
    const maxRes = limit || 32;
    const results = [];
    const c = Int8Array.from(counts34);
    for (let p = 0; p < 34; p++) {
      if (c[p] < 2) continue;
      c[p] -= 2;
      const meldSets = [];
      decomposeMeldsRecursive(c, neededMelds, [], meldSets, maxRes);
      for (const ms of meldSets) {
        results.push({ type: 'standard', pair: p, melds: ms });
        if (results.length >= maxRes) { c[p] += 2; return results; }
      }
      c[p] += 2;
    }
    return results;
  }

  // Taiwan Ligu / 嚦咕嚦咕 (17 concealed tiles, 0 open melds)
  // 'triplet': 7 pairs + 1 triplet (standard Taiwan rule)
  // 'both': also accepts 8 pairs + 1 single (alternate house rule)
  function isLiguHand(counts34, openMeldsCount, rules) {
    const r = rules || DEFAULT_RULES;
    if (!r.allowLigu || openMeldsCount !== 0) return false;
    let total = 0;
    for (let i = 0; i < 34; i++) total += counts34[i];
    if (total !== 17) return false;

    // 7 pairs + 1 triplet (4-of-a-kind can be split as 2 pairs)
    for (let t = 0; t < 34; t++) {
      if (counts34[t] >= 3) {
        let ok = true;
        let pairs = 0;
        for (let i = 0; i < 34; i++) {
          const rem = counts34[i] - (i === t ? 3 : 0);
          if (rem % 2 !== 0) { ok = false; break; }
          pairs += rem / 2;
        }
        if (ok && pairs === 7) return 'triplet';
      }
    }

    if (r.liguMode === 'both') {
      let odd = 0, pairs = 0;
      for (let i = 0; i < 34; i++) {
        pairs += Math.floor(counts34[i] / 2);
        if (counts34[i] % 2 === 1) odd++;
      }
      if (odd === 1 && pairs === 8) return 'eightPairsSingle';
    }
    return false;
  }

  function canWinCounts(counts34, openMeldsCount, rules) {
    const r = rules || DEFAULT_RULES;
    const neededMelds = 5 - openMeldsCount;
    if (neededMelds < 0) return false;
    let total = 0;
    for (let i = 0; i < 34; i++) {
      if (counts34[i] < 0 || counts34[i] > 4) return false;
      total += counts34[i];
    }
    if (total !== neededMelds * 3 + 2) return false;
    if (findStandardDecompositions(counts34, neededMelds, 1).length > 0) return true;
    if (isLiguHand(counts34, openMeldsCount, r)) return true;
    return false;
  }

  // Returns sorted array of waiting tile types (0..33) for a 3k+1 concealed hand
  function getWaitsForCounts(counts34, openMeldsCount, rules) {
    const c = Int8Array.from(counts34);
    const waits = [];
    for (let t = 0; t < 34; t++) {
      if (c[t] >= 4) continue;
      c[t]++;
      if (canWinCounts(c, openMeldsCount, rules)) waits.push(t);
      c[t]--;
    }
    return waits;
  }

  // Check if winning tile completes a two-sided wait (兩面聽) in a given decomposition
  function isTwoSidedWait(decomp, winType) {
    for (const m of decomp.melds) {
      if (m.kind !== 'seq') continue;
      const r = m.tile % 9; // 0..6 (ranks 1..7)
      // Win on low end of sequence, provided high end is NOT 9 (i.e. 1-2-3 winning on 1 is edge-wait)
      if (winType === m.tile && r !== 6) return true;
      // Win on high end of sequence, provided low end is NOT 1 (i.e. 1-2-3 winning on 3 is edge-wait)
      if (winType === m.tile + 2 && r !== 0) return true;
    }
    return false;
  }

  // Check if winning tile completes middle / edge / pair wait in a given decomposition
  function getWaitShape(decomp, winType) {
    if (isTwoSidedWait(decomp, winType)) return 'twoSided';
    for (const m of decomp.melds) {
      if (m.kind !== 'seq') continue;
      const r = m.tile % 9;
      if (winType === m.tile + 1) return 'middle';
      if ((winType === m.tile + 2 && r === 0) || (winType === m.tile && r === 6)) return 'edge';
    }
    if (decomp.pair === winType) return 'pair';
    return 'dual';
  }

  function dealerTaiValue(streak, rules) {
    const r = rules || DEFAULT_RULES;
    if (streak <= 0) return 1;
    return r.streakFormula === '2n' ? 2 * streak : 2 * streak + 1;
  }

  // ---- Complete Taiwan 16-Tile Tai Scorer ----
  // ctx: { handTypes/handCounts, openMelds, flowers, winTileType, isZimo, seat, dealerSeat,
  //        roundWind, streak, isTianhu, isDihu, isRenhu, isGangShang, isQiangGang,
  //        isHaidi, isHedi, isMigui, isFirstTurnMigui, discarderIsDealer, rules }
  // The dice select the East wall. Only undiced records and puzzles use dealer-relative winds.
  function seatWindOf(table, seat) {
    return (seat - (table.opening?.side ?? table.dealerSeat) + 4) % 4;
  }

  function scoreHand(ctx) {
    const rules = normalizeRules(ctx.rules);
    const openMelds = ctx.openMelds || [];
    const flowers = ctx.flowers || [];
    if (rules.withFlowers && flowers.length === 8 && new Set(flowers).size === 8 && flowers.every(T.isFlower)) {
      return { valid: true, tai: 8, items: [{ key: 'eightFlowers', tai: 8 }], decomp: null };
    }
    const counts = ctx.handCounts ? Int8Array.from(ctx.handCounts) : countsFromTypes(ctx.handTypes);
    const neededMelds = 5 - openMelds.length;
    const isMenqing = openMelds.every(m => m.kind === 'ankan'); // 暗槓不破門清
    const isQuanyu = openMelds.length === 5 && openMelds.every(m => m.kind !== 'ankan');
    const winType = ctx.winTileType;
    const seatWind = seatWindOf(ctx, ctx.seat); // 0=東, 1=南, 2=西, 3=北
    const roundWind = ctx.roundWind % 4;
    const involvesDealer = (ctx.seat === ctx.dealerSeat) || Boolean(ctx.discarderIsDealer);

    // Compute total waits before winTile for 獨聽/平胡 verification
    let waitsBefore = [];
    if (winType >= 0 && winType < 34 && counts[winType] > 0) {
      counts[winType]--;
      waitsBefore = getWaitsForCounts(counts, openMelds.length, rules);
      counts[winType]++;
    }

    // Collect candidate decompositions
    const decomps = findStandardDecompositions(counts, neededMelds, 32);
    const liguKind = isLiguHand(counts, openMelds.length, rules);
    if (liguKind) decomps.push({ type: 'ligu', liguKind, pair: winType, melds: [] });
    if (decomps.length === 0) return { valid: false, tai: 0, items: [] };

    // Precompute suit & honor membership across ALL tiles (concealed + open melds)
    let hasMan = false, hasPin = false, hasSou = false, hasHonor = false;
    for (let i = 0; i < 34; i++) {
      if (counts[i] > 0) {
        if (i < 9) hasMan = true;
        else if (i < 18) hasPin = true;
        else if (i < 27) hasSou = true;
        else hasHonor = true;
      }
    }
    for (const m of openMelds) {
      const t = m.tile;
      if (t < 9) hasMan = true;
      else if (t < 18) hasPin = true;
      else if (t < 27) hasSou = true;
      else hasHonor = true;
    }
    const suitCount = (hasMan ? 1 : 0) + (hasPin ? 1 : 0) + (hasSou ? 1 : 0);

    // Flower bonuses (computed once)
    const flowerItems = [];
    if (rules.withFlowers && flowers.length > 0) {
      const seasonTiles = flowers.map(u => T.tileType(u)).filter(t => t >= 34 && t <= 37);
      const plantTiles = flowers.map(u => T.tileType(u)).filter(t => t >= 38 && t <= 41);
      const seatFlowerNum = seatWind + 1;
      if (seasonTiles.length === 4) {
        flowerItems.push({ key: 'flowerGang', tai: 2, detail: 'season' });
      } else {
        for (const t of seasonTiles) {
          if (T.rankOfType(t) === seatFlowerNum) flowerItems.push({ key: 'seatFlower', tai: 1, tile: t });
        }
      }
      if (plantTiles.length === 4) {
        flowerItems.push({ key: 'flowerGang', tai: 2, detail: 'plant' });
      } else {
        for (const t of plantTiles) {
          if (T.rankOfType(t) === seatFlowerNum) flowerItems.push({ key: 'seatFlower', tai: 1, tile: t });
        }
      }
    }

    // Score each candidate decomposition and keep the maximum tai
    let best = null;
    for (const decomp of decomps) {
      const items = [];
      const add = (key, tai, extra) => {
        if (tai > 0) items.push(extra ? Object.assign({ key, tai }, extra) : { key, tai });
      };

      // Special instant wins
      if (ctx.isTianhu) add('tianhu', 16);
      else if (ctx.isDihu) add('dihu', 16);
      else if (ctx.isRenhu && rules.allowRenhu) add('renhu', 16);

      // Dealer & streak (applies when winner is dealer, or Ron against dealer)
      // Note: On non-dealer self-draw, dealer's extra payment is handled separately per-loser!
      if (involvesDealer && !ctx.isZimo) {
        if (ctx.streak > 0) {
          if (rules.streakFormula === '2n+1') add('lianzhuang', 2 * ctx.streak + 1, { n: ctx.streak });
          else add('lianzhuang', 2 * ctx.streak, { n: ctx.streak });
        } else {
          add('zhuang', 1);
        }
      } else if (ctx.seat === ctx.dealerSeat && ctx.isZimo) {
        if (ctx.streak > 0) {
          if (rules.streakFormula === '2n+1') add('lianzhuang', 2 * ctx.streak + 1, { n: ctx.streak });
          else add('lianzhuang', 2 * ctx.streak, { n: ctx.streak });
        } else {
          add('zhuang', 1);
        }
      }

      // 門清 / 自摸 / 門清一摸三
      if (isMenqing && ctx.isZimo) {
        if (rules.menqingBonus3) add('menqingZimo', 3);
        else { add('menqing', 1); add('zimo', 1); }
      } else if (isMenqing) {
        add('menqing', 1);
      } else if (ctx.isZimo) {
        add('zimo', 1);
      }

      // Migui / 咪幾報聽
      if (ctx.isMigui && rules.allowMigui) {
        add(ctx.isFirstTurnMigui ? 'tianTing' : 'migui', ctx.isFirstTurnMigui ? 8 : 4);
      }

      // Situational bonuses
      if (ctx.isGangShang) add('gangshangkaihua', 1);
      if (ctx.isQiangGang) add('qianggang', 1);
      if (ctx.isHaidi) add('haidi', 1);
      if (ctx.isHedi) add('hedi', 1);

      // Flush / All-Honors
      if (suitCount === 0 && hasHonor) add('ziyise', 8);
      else if (suitCount === 1 && !hasHonor) add('qingyise', 8);
      else if (suitCount === 1 && hasHonor) add('hunyise', 4);

      // Flower bonuses
      for (const fi of flowerItems) add(fi.key, fi.tai, fi.detail ? { detail: fi.detail } : fi.tile != null ? { tile: fi.tile } : null);

      if (decomp.type === 'ligu') {
        add('ligu', 8);
      } else {
        const allMelds = [
          ...openMelds.map(m => ({
            kind: m.kind === 'chi' ? 'seq' : 'triplet',
            tile: m.tile,
            open: m.kind !== 'ankan',
            isAnkan: m.kind === 'ankan'
          })),
          ...decomp.melds.map(m => ({ kind: m.kind, tile: m.tile, open: false, isAnkan: false }))
        ];

        const tripletMelds = allMelds.filter(m => m.kind === 'triplet');
        const seqMelds = allMelds.filter(m => m.kind === 'seq');
        const isAllTriplets = tripletMelds.length === 5;
        const isAllSeq = seqMelds.length === 5;

        // Concealed triplets (暗刻): concealed triplets NOT completed by Ron on that tile
        let concealedTriplets = 0;
        let ronTripletUsed = false;
        for (const m of allMelds) {
          if (m.kind !== 'triplet') continue;
          if (m.isAnkan) { concealedTriplets++; continue; }
          if (!m.open) {
            if (!ctx.isZimo && !ronTripletUsed && m.tile === winType && !isTwoSidedWait(decomp, winType)) {
              // If Ron could only complete this triplet (check: if also forms pair/seq wait, other decomp handles it)
              ronTripletUsed = true;
            } else {
              concealedTriplets++;
            }
          }
        }
        if (concealedTriplets === 5) add('wuanke', 8);
        else if (concealedTriplets === 4) add('sianke', 5);
        else if (concealedTriplets === 3) add('sananke', 2);

        if (isAllTriplets) add('pengpenghu', 4);

        // Dragons (中=31, 發=32, 白=33)
        let dragonTriplets = 0;
        for (const m of tripletMelds) {
          if (m.tile >= 31 && m.tile <= 33) dragonTriplets++;
        }
        const dragonPair = decomp.pair >= 31 && decomp.pair <= 33;
        if (dragonTriplets === 3) add('dasanyuan', 8);
        else if (dragonTriplets === 2 && dragonPair) add('xiaosanyuan', 4);
        else {
          for (const m of tripletMelds) {
            if (m.tile >= 31 && m.tile <= 33) add('sanyuan', 1, { tile: m.tile });
          }
        }

        // Winds (東=27, 南=28, 西=29, 北=30)
        let windTriplets = 0;
        for (const m of tripletMelds) {
          if (m.tile >= 27 && m.tile <= 30) windTriplets++;
        }
        const windPair = decomp.pair >= 27 && decomp.pair <= 30;
        if (windTriplets === 4) add('dasixi', 16);
        else if (windTriplets === 3 && windPair) add('xiaosixi', 8);
        else {
          for (const m of tripletMelds) {
            if (m.tile === 27 + roundWind) add('roundWind', 1, { wind: roundWind });
            if (m.tile === 27 + seatWind) add('seatWind', 1, { wind: seatWind });
          }
        }

        // 全求人 (all 5 melds open, Ron on single pair wait)
        if (isQuanyu && !ctx.isZimo) {
          add('quanyu', 2);
        }

        // 平胡 (Pinghu): all sequences, no honors, no flowers (opt), not zimo (opt), menqing (opt), 2-sided wait
        const canPinghuFlower = rules.pinghuAllowFlower || !rules.withFlowers || flowers.length === 0;
        const canPinghuZimo = rules.pinghuAllowTsumo || !ctx.isZimo;
        const canPinghuOpen = rules.pinghuAllowOpen || openMelds.length === 0;
        const shape = getWaitShape(decomp, winType);
        const isPinghu = isAllSeq && !hasHonor && canPinghuFlower && canPinghuZimo && canPinghuOpen && shape === 'twoSided' && waitsBefore.length >= 2;
        if (isPinghu) {
          add('pinghu', 2);
        } else if (!isQuanyu && waitsBefore.length === 1 && (shape === 'middle' || shape === 'edge' || shape === 'pair')) {
          add('duting', 1, { shape });
        }
      }

      const totalTai = items.reduce((s, it) => s + it.tai, 0);
      if (!best || totalTai > best.tai) {
        best = { valid: true, tai: totalTai, items, decomp, waitsBefore };
      }
    }
    return best;
  }

  // Zero-sum virtual point transfer settlement
  function computePointDeltas(winners, discarderSeat, dealerSeat, streak, rules) {
    const r = normalizeRules(rules);
    const deltas = [0, 0, 0, 0];
    const base = r.basePts;
    const perTai = r.taiPts;
    const dealerExtra = dealerTaiValue(streak, r);

    for (const w of winners) {
      const ws = w.seat;
      if (w.isZimo) {
        for (let s = 0; s < 4; s++) {
          if (s === ws) continue;
          // If winner is non-dealer and loser s is dealer, dealer pays extra 2N+1
          const extra = (!w.flowerWin && ws !== dealerSeat && s === dealerSeat) ? dealerExtra : 0;
          const pay = base + (w.tai + extra) * perTai;
          deltas[s] -= pay;
          deltas[ws] += pay;
        }
      } else {
        const pay = base + w.tai * perTai;
        deltas[discarderSeat] -= pay;
        deltas[ws] += pay;
      }
    }
    return deltas;
  }

  // ---- Legal Claims Helper (Hu > Kong/Pong > Chi) ----
  function getLegalChiCombos(handUids, discardUid) {
    const dt = T.tileType(discardUid);
    if (dt < 0 || dt > 26) return [];
    const r = dt % 9;
    const suitBase = dt - r;
    const byType = new Map();
    for (const u of handUids) {
      const t = T.tileType(u);
      if (!byType.has(t)) byType.set(t, []);
      byType.get(t).push(u);
    }
    const combos = [];
    const patterns = [
      [r - 2, r - 1],
      [r - 1, r + 1],
      [r + 1, r + 2]
    ];
    for (const [r1, r2] of patterns) {
      if (r1 < 0 || r1 > 8 || r2 < 0 || r2 > 8) continue;
      const t1 = suitBase + r1, t2 = suitBase + r2;
      const u1 = byType.get(t1), u2 = byType.get(t2);
      if (u1 && u1.length && u2 && u2.length) {
        combos.push({ tileTypes: [t1, t2].sort((a, b) => a - b), useUids: [u1[0], u2[0]] });
      }
    }
    return combos;
  }

  function getLegalClaimsForSeat(state, seat, discardUid, discarderSeat, isKakan) {
    const rules = state.rules;
    const p = state.players[seat];
    const claims = [];
    if (seat === discarderSeat) return claims;
    const dt = T.tileType(discardUid);
    const remainingWall = Math.max(0, state.wallEnd - state.wallStart);
    const canKongDraw = remainingWall > rules.ironWall;

    // 1. Ron (胡) — allowed unless blocked by 過水 (missedWin)
    if (!p.missedWin) {
      const c = countsFromUids(p.hand);
      c[dt]++;
      if (canWinCounts(c, p.melds.length, rules)) {
        claims.push({ type: 'hu', tileType: dt, priority: 3 });
      }
    }

    // Robbing the kong (搶槓胡) only allows hu
    if (isKakan) return claims;

    // If migui-locked, cannot chi/pong/kong (only Ron allowed)
    if (p.migui) return claims;

    const matching = p.hand.filter(u => T.tileType(u) === dt);
    if (matching.length >= 3 && canKongDraw) {
      claims.push({ type: 'kong', tileType: dt, useUids: matching.slice(0, 3), priority: 2 });
    }
    if (matching.length >= 2) {
      claims.push({ type: 'pong', tileType: dt, useUids: matching.slice(0, 2), priority: 2 });
    }
    if (seat === (discarderSeat + 1) % 4) {
      const chis = getLegalChiCombos(p.hand, discardUid);
      for (const ch of chis) {
        claims.push({ type: 'chi', tileType: dt, combo: ch.tileTypes, useUids: ch.useUids, priority: 1 });
      }
    }
    return claims;
  }

  // Arbitrate simultaneous claim declarations: Hu > Kong/Pong > Chi
  // declarations: [{ seat, action: { type: 'hu'|'kong'|'pong'|'chi'|'pass', ... } }]
  function arbitrateClaims(declarations, discarderSeat, rules) {
    const r = rules || DEFAULT_RULES;
    const active = declarations.filter(d => d && d.action && d.action.type !== 'pass');
    if (active.length === 0) return { type: 'pass', winners: [] };

    const huClaims = active.filter(d => d.action.type === 'hu');
    if (huClaims.length > 0) {
      huClaims.sort((a, b) => ((a.seat - discarderSeat + 4) % 4) - ((b.seat - discarderSeat + 4) % 4));
      return {
        type: 'hu',
        winners: r.multiRon ? huClaims : [huClaims[0]]
      };
    }

    const kongPong = active.filter(d => d.action.type === 'kong' || d.action.type === 'pong');
    if (kongPong.length > 0) {
      return { type: kongPong[0].action.type, winners: [kongPong[0]] };
    }

    const chi = active.filter(d => d.action.type === 'chi');
    if (chi.length > 0) {
      chi.sort((a, b) => ((a.seat - discarderSeat + 4) % 4) - ((b.seat - discarderSeat + 4) % 4));
      return { type: 'chi', winners: [chi[0]] };
    }
    return { type: 'pass', winners: [] };
  }

  function getSelfActions(state, seat) {
    const p = state.players[seat];
    const rules = state.rules;
    const actions = [];
    if (state.phase !== 'playing' || state.turnPhase !== 'discard' || state.currentTurn !== seat) return actions;

    const c = countsFromUids(p.hand);
    if (canWinCounts(c, p.melds.length, rules)) {
      actions.push({ type: 'zimo' });
    }

    const canKongDraw = Math.max(0, state.wallEnd - state.wallStart) > rules.ironWall;
    if (canKongDraw) {
      // Ankan (暗槓)
      const byType = new Map();
      for (const u of p.hand) {
        const t = T.tileType(u);
        if (!byType.has(t)) byType.set(t, []);
        byType.get(t).push(u);
      }
      for (const [t, uids] of byType) {
        if (uids.length === 4) {
          if (!p.migui) {
            actions.push({ type: 'ankan', tileType: t, useUids: uids.slice(0, 4) });
          } else {
            // In migui, only allow ankan of drawn tile if it doesn't alter waits
            const beforeC = Int8Array.from(c);
            if (state.lastDrawnUid != null && T.tileType(state.lastDrawnUid) === t) {
              beforeC[t] -= 1;
              const waitsBefore = getWaitsForCounts(beforeC, p.melds.length, rules);
              beforeC[t] = 0;
              const waitsAfter = getWaitsForCounts(beforeC, p.melds.length + 1, rules);
              if (waitsBefore.join(',') === waitsAfter.join(',')) {
                actions.push({ type: 'ankan', tileType: t, useUids: uids.slice(0, 4) });
              }
            }
          }
        }
      }

      // Kakan (加槓)
      if (!p.migui) {
        for (const m of p.melds) {
          if (m.kind === 'pong') {
            const extra = p.hand.find(u => T.tileType(u) === m.tile);
            if (extra !== undefined) {
              actions.push({ type: 'kakan', tileType: m.tile, useUid: extra });
            }
          }
        }
      }
    }

    // Migui (咪幾 / 報聽)
    if (rules.allowMigui && !p.migui && p.melds.every(m => m.kind === 'ankan')) {
      const miguiDiscards = [];
      const seenT = new Set();
      for (const u of p.hand) {
        const t = T.tileType(u);
        if (seenT.has(t)) continue;
        seenT.add(t);
        c[t]--;
        const waits = getWaitsForCounts(c, p.melds.length, rules);
        c[t]++;
        if (waits.length > 0) miguiDiscards.push({ uid: u, tileType: t, waits });
      }
      if (miguiDiscards.length > 0) {
        actions.push({ type: 'migui', options: miguiDiscards });
      }
    }

    return actions;
  }

  // The last flower may belong to either player. Leave every UID in its owner's rack.
  function exposeFlower(state, seat, uid, source) {
    state.players[seat].flowers.push(uid);
    state.log.push({ type: 'flower', seat, uid, source });
    const counts = state.players.map(p => p.flowers.length);
    if (counts.reduce((n, k) => n + k, 0) !== 8) return false;
    const winner = counts.findIndex(n => n >= 7);
    if (winner < 0) return false;
    const eight = counts[winner] === 8;
    const payer = eight ? null : counts.indexOf(1);
    const key = eight ? 'eightFlowers' : 'sevenFlowers';
    const winUid = eight ? uid : state.players[payer].flowers[0];
    state.lastDrawnUid = null;
    state.lastDiscard = null;
    state.pendingClaims = {};
    state.claimDeclarations = {};
    settleWinners(state, [{
      seat: winner, isZimo: eight, winUid, flowerWin: key,
      tai: 8, items: [{ key, tai: 8 }], decomp: null
    }], payer, eight);
    return true;
  }

  // Draw 1 tile from dead-wall tail and auto-replace any flowers drawn
  function drawFromDeadWallWithFlowers(state, seat) {
    while (state.wallEnd > state.wallStart) {
      const uid = state.wall[--state.wallEnd];
      if (state.rules.withFlowers && T.isFlower(uid)) {
        if (exposeFlower(state, seat, uid, 'deadWall')) return null;
        continue;
      }
      return uid;
    }
    return null;
  }

  function replaceOpeningFlowers(state) {
    // Standard dealer→south→west→north flower replacement rounds
    let replaced = true;
    while (replaced) {
      replaced = false;
      for (let off = 0; off < 4; off++) {
        const seat = (state.dealerSeat + off) % 4;
        const p = state.players[seat];
        const fls = p.hand.filter(u => state.rules.withFlowers && T.isFlower(u));
        if (fls.length > 0) {
          replaced = true;
          for (const fuid of fls) {
            p.hand.splice(p.hand.indexOf(fuid), 1);
            if (exposeFlower(state, seat, fuid, 'opening')) return;
            const rep = drawFromDeadWallWithFlowers(state, seat);
            if (state.phase === 'ended') return;
            if (rep !== null) p.hand.push(rep);
          }
          p.hand = T.sortTiles(p.hand);
        }
      }
    }
  }

  function makeInitialPlayer(seat) {
    return {
      seat,
      hand: [],
      melds: [],      // { kind: 'chi'|'pong'|'kong'|'ankan', tile: minTypeOrType, uids: [...], fromSeat }
      flowers: [],
      discards: [],   // { uid, claimed: false, isMiguiDeclare: false }
      migui: false,
      miguiFirstTurn: false,
      missedWin: false,
      firstDrawDone: false,
      hasDrawnOrMelded: false
    };
  }

  // Relative to East, seat order is counter-clockwise. The wall runs clockwise.
  function wallOpening(dice, size, dealerSeat) {
    if (!Array.isArray(dice) || dice.length !== 3 ||
        !dice.every(n => Number.isInteger(n) && n >= 1 && n <= 6)) throw new RangeError('Invalid dice');
    const total = dice.reduce((a, b) => a + b, 0);
    const side = (total - 1) % 4;
    const skip = total;
    const stacks = size === 108 ? [14, 13, 14, 13] : Array(4).fill(size / 8);
    let offset = 0;
    for (let w = 0; w !== side; w = (w + 3) % 4) offset += stacks[w];
    let first = side;
    let index = skip;
    while (index >= stacks[first]) {
      index -= stacks[first];
      first = (first + 3) % 4;
    }
    return {
      dice: dice.slice(), side: (dealerSeat + side) % 4, skip,
      firstSeat: (dealerSeat + first) % 4, firstStack: index + 1,
      offset: ((offset + skip) * 2) % size
    };
  }

  function cutWall(wall, opening) {
    if (!opening) return wall;
    return wall.slice(opening.offset).concat(wall.slice(0, opening.offset));
  }



  function createNewHand(opts) {
    const o = opts || {};
    const rules = normalizeRules(o.rules);
    const dealerSeat = o.dealerSeat || 0;
    const roundWind = o.roundWind || 0;
    const streak = o.streak || 0;
    const handNumber = o.handNumber || 1;
    const seed = o.seed != null ? o.seed : Math.floor(Math.random() * 0xffffffff);
    const rng = createRng(seed);

    const uncut = o.wall ? o.wall.slice() : shuffleArray(T.buildDeckUids(rules.withFlowers), rng);
    const opening = o.dice ? wallOpening(o.dice, uncut.length, dealerSeat) : null;
    const wall = cutWall(uncut, opening);
    const players = [0, 1, 2, 3].map(makeInitialPlayer);
    const state = {
      rules,
      seed,
      opening,
      roundWind,
      dealerSeat,
      initialDealerSeat: o.initialDealerSeat != null ? o.initialDealerSeat : 0,
      streak,
      handNumber,
      scores: o.scores ? o.scores.slice() : [0, 0, 0, 0],
      wall,
      wallStart: 0,
      wallEnd: wall.length,
      players,
      currentTurn: dealerSeat,
      turnPhase: 'discard', // 'discard' | 'claim' | 'ended'
      phase: 'playing',     // 'playing' | 'ended'
      lastDrawnUid: null,
      lastDiscard: null,    // { seat, uid, isKakan }
      pendingClaims: {},    // { seat: [legalClaims] }
      claimDeclarations: {},// { seat: action }
      justDrewFromKong: false,
      isLastWallTile: false,
      isRiverBottom: false,
      turnCount: 0,
      anyMeldMade: false,
      dealerFirstDiscardDone: false,
      log: [],
      result: null,
      cryptoProof: o.cryptoProof || null,
      puzzleId: null,
      seq: 0,
      controllerEpoch: [0, 0, 0, 0],
      processedReqIds: [],
      undoStack: [],
      redoStack: []
    };

    if (o.deferDeal) {
      state.phase = state.turnPhase = 'opening';
      return state;
    }
    state.log.push({ type: 'deal', dealerSeat, roundWind, streak, handNumber });
    // Deal 16 tiles to each, plus 17th to dealer
    // Older fixtures use the original one-at-a-time order. Live tables take two stacks at a time.
    for (let taken = 0; taken < 16;) {
      const packet = opening ? Math.min(4, 16 - taken) : 1;
      for (let off = 0; off < 4; off++) {
        const seat = (dealerSeat + off) % 4;
        for (let j = 0; j < packet; j++) players[seat].hand.push(state.wall[state.wallStart++]);
      }
      taken += packet;
    }
    const dealerExtra = state.wall[state.wallStart++];
    players[dealerSeat].hand.push(dealerExtra);
    state.lastDrawnUid = dealerExtra;

    if (rules.withFlowers) replaceOpeningFlowers(state);
    for (let s = 0; s < 4; s++) players[s].hand = T.sortTiles(players[s].hand);
    if (state.phase === 'ended') return state;
    if (!players[dealerSeat].hand.includes(state.lastDrawnUid)) {
      state.lastDrawnUid = players[dealerSeat].hand[players[dealerSeat].hand.length - 1];
    }
    return state;
  }

  function snapshotForUndo(state) {
    const copy = cloneState(state);
    copy.undoStack = [];
    copy.redoStack = [];
    return copy;
  }

  function pushUndo(state) {
    state.undoStack.push(snapshotForUndo(state));
    if (state.undoStack.length > 250) state.undoStack.shift();
    state.redoStack = [];
  }

  function restoreSnapshot(state, snap) {
    const undoStack = state.undoStack;
    const redoStack = state.redoStack;
    const kept = cloneState(snap);
    kept.undoStack = undoStack;
    kept.redoStack = redoStack;
    return kept;
  }

  function undoState(state) {
    if (!state.undoStack || state.undoStack.length === 0) return null;
    const curr = snapshotForUndo(state);
    const prev = state.undoStack.pop();
    state.redoStack.push(curr);
    return restoreSnapshot(state, prev);
  }

  function redoState(state) {
    if (!state.redoStack || state.redoStack.length === 0) return null;
    const curr = snapshotForUndo(state);
    const next = state.redoStack.pop();
    state.undoStack.push(curr);
    return restoreSnapshot(state, next);
  }

  function finishExhaustiveDraw(state) {
    state.phase = 'ended';
    state.turnPhase = 'ended';
    state.result = {
      type: 'draw',
      winners: [],
      deltas: [0, 0, 0, 0],
      dealerSeat: state.dealerSeat,
      nextDealerSeat: state.dealerSeat,
      nextStreak: state.streak + 1,
      nextRoundWind: state.roundWind,
      nextHandNumber: state.handNumber + 1
    };
    state.log.push({ type: 'draw_game', streak: state.streak + 1 });
    return state;
  }

  function drawNextTileForSeat(state, seat) {
    const remaining = Math.max(0, state.wallEnd - state.wallStart);
    if (remaining <= state.rules.ironWall) {
      return finishExhaustiveDraw(state);
    }
    const p = state.players[seat];
    p.missedWin = false; // reset 過水 on own draw
    state.currentTurn = seat;
    state.turnPhase = 'discard';
    state.justDrewFromKong = false;
    state.isRiverBottom = false;
    state.lastDiscard = null;
    state.pendingClaims = {};
    state.claimDeclarations = {};

    let drawn = state.wall[state.wallStart++];
    state.log.push({ type: 'draw', seat, uid: drawn });
    while (state.rules.withFlowers && T.isFlower(drawn)) {
      if (exposeFlower(state, seat, drawn, 'draw')) return state;
      drawn = drawFromDeadWallWithFlowers(state, seat);
      if (state.phase === 'ended') return state;
      if (drawn === null) return finishExhaustiveDraw(state);
    }
    p.hand.push(drawn);
    p.hand = T.sortTiles(p.hand);
    state.lastDrawnUid = drawn;
    p.hasDrawnOrMelded = true;
    state.isLastWallTile = Math.max(0, state.wallEnd - state.wallStart) <= state.rules.ironWall;
    return state;
  }

  function finalizeWin(state, winEntries, discarderSeat, isZimo) {
    const scoredWinners = winEntries.map(we => {
      const p = state.players[we.seat];
      const handTypes = p.hand.map(u => T.tileType(u));
      if (!isZimo) handTypes.push(T.tileType(we.winUid));
      const isTianhu = isZimo && we.seat === state.dealerSeat && state.turnCount === 0 && !state.anyMeldMade;
      const isDihu = isZimo && we.seat !== state.dealerSeat && !p.firstDrawDone && !state.anyMeldMade;
      const isRenhu = !isZimo && state.rules.allowRenhu && !state.dealerFirstDiscardDone && !state.anyMeldMade && we.seat !== state.dealerSeat;
      const res = scoreHand({
        handTypes,
        openMelds: p.melds,
        flowers: p.flowers,
        winTileType: T.tileType(we.winUid),
        isZimo,
        seat: we.seat,
        opening: state.opening,
        dealerSeat: state.dealerSeat,
        roundWind: state.roundWind,
        streak: state.streak,
        isTianhu,
        isDihu,
        isRenhu,
        isGangShang: isZimo && state.justDrewFromKong,
        isQiangGang: Boolean(we.isQiangGang),
        isHaidi: isZimo && state.isLastWallTile,
        isHedi: !isZimo && state.isRiverBottom,
        isMigui: p.migui,
        isFirstTurnMigui: p.miguiFirstTurn,
        discarderIsDealer: !isZimo && discarderSeat === state.dealerSeat,
        rules: state.rules
      });
      return {
        seat: we.seat,
        isZimo,
        winUid: we.winUid,
        tai: res.tai,
        items: res.items,
        decomp: res.decomp
      };
    });

    return settleWinners(state, scoredWinners, discarderSeat, isZimo);
  }

  function settleWinners(state, scoredWinners, discarderSeat, isZimo) {
    const deltas = computePointDeltas(scoredWinners, discarderSeat, state.dealerSeat, state.streak, state.rules);
    for (let s = 0; s < 4; s++) state.scores[s] += deltas[s];

    const dealerWon = scoredWinners.some(w => w.seat === state.dealerSeat);
    let nextDealer = state.dealerSeat;
    let nextStreak = state.streak;
    let nextWind = state.roundWind;
    if (dealerWon) {
      nextStreak += 1;
    } else {
      nextDealer = (state.dealerSeat + 1) % 4;
      nextStreak = 0;
      if (nextDealer === state.initialDealerSeat) nextWind = (state.roundWind + 1) % 4;
    }

    state.phase = 'ended';
    state.turnPhase = 'ended';
    state.result = {
      type: isZimo ? 'zimo' : 'ron',
      discarderSeat: isZimo ? null : discarderSeat,
      winners: scoredWinners,
      deltas,
      dealerSeat: state.dealerSeat,
      nextDealerSeat: nextDealer,
      nextStreak,
      nextRoundWind: nextWind,
      nextHandNumber: state.handNumber + 1
    };
    for (const w of scoredWinners) {
      state.log.push({ type: isZimo ? 'zimo' : 'ron', seat: w.seat, from: discarderSeat, uid: w.winUid, tai: w.tai, ...(w.flowerWin ? { flowerWin: w.flowerWin } : {}) });
    }
    return state;
  }

  function bumpControllerEpoch(state, seat) {
    if (!Array.isArray(state.controllerEpoch) || state.controllerEpoch.length !== 4) {
      state.controllerEpoch = [0, 0, 0, 0];
    }
    if (seat >= 0 && seat < 4) state.controllerEpoch[seat] = (state.controllerEpoch[seat] || 0) + 1;
    return state.controllerEpoch[seat];
  }

  function checkEnvelopeGuard(state, seat, opts) {
    if (!opts) return null;
    if (opts.reqId && Array.isArray(state.processedReqIds) && state.processedReqIds.includes(opts.reqId)) {
      return 'dup';
    }
    if (typeof opts.seq === 'number' && typeof state.seq === 'number' && opts.seq < state.seq) {
      return 'stale';
    }
    if (opts.controllerEpoch != null && seat >= 0 && seat < 4 && Array.isArray(state.controllerEpoch)) {
      if (opts.controllerEpoch < (state.controllerEpoch[seat] || 0)) return 'stale_epoch';
    }
    return null;
  }

  function commitEnvelope(state, opts) {
    state.seq = (typeof state.seq === 'number' ? state.seq : 0) + 1;
    if (opts && opts.reqId) {
      if (!Array.isArray(state.processedReqIds)) state.processedReqIds = [];
      state.processedReqIds.push(opts.reqId);
      if (state.processedReqIds.length > 64) state.processedReqIds.shift();
    }
  }

  function applyDiscard(state, seat, uid, opts) {
    const o = opts || {};
    if (checkEnvelopeGuard(state, seat, o)) return state;
    if (state.phase !== 'playing' || state.turnPhase !== 'discard' || state.currentTurn !== seat) {
      throw new Error('Not seat ' + seat + ' discard turn');
    }
    const p = state.players[seat];
    if (p.migui && state.lastDrawnUid !== null && uid !== state.lastDrawnUid) {
      throw new Error('Migui-locked player must discard drawn tile');
    }
    const idx = p.hand.indexOf(uid);
    if (idx < 0) throw new Error('Tile not in hand');
    if (!o.skipUndo) pushUndo(state);

    p.hand.splice(idx, 1);
    p.hand = T.sortTiles(p.hand);
    p.missedWin = false; // discard clears own 過水
    if (seat !== state.dealerSeat && p.hasDrawnOrMelded) p.firstDrawDone = true;

    let miguiDeclared = false;
    if (o.declareMigui && state.rules.allowMigui && !p.migui && p.melds.every(m => m.kind === 'ankan')) {
      const waits = getWaitsForCounts(countsFromUids(p.hand), p.melds.length, state.rules);
      if (waits.length > 0) {
        p.migui = true;
        p.miguiFirstTurn = state.turnCount === 0 && !state.anyMeldMade;
        miguiDeclared = true;
      }
    }

    p.discards.push({ uid, claimed: false, isMiguiDeclare: miguiDeclared });
    state.turnCount++;
    state.isRiverBottom = state.isLastWallTile;
    state.lastDrawnUid = null;
    state.justDrewFromKong = false;
    state.lastDiscard = { seat, uid, isKakan: false };
    state.log.push({ type: miguiDeclared ? 'migui' : 'discard', seat, uid });

    // Compute claims for the other 3 seats
    const pending = {};
    for (let off = 1; off < 4; off++) {
      const s = (seat + off) % 4;
      const cl = getLegalClaimsForSeat(state, s, uid, seat, false);
      if (cl.length > 0) pending[s] = cl;
    }
    if (Object.keys(pending).length > 0) {
      state.turnPhase = 'claim';
      state.pendingClaims = pending;
      state.claimDeclarations = {};
    } else {
      state.dealerFirstDiscardDone = true;
      drawNextTileForSeat(state, (seat + 1) % 4);
    }
    commitEnvelope(state, o);
    return state;
  }

  function applySelfAction(state, seat, action, opts) {
    const o = opts || {};
    if (checkEnvelopeGuard(state, seat, o)) return state;
    if (state.phase !== 'playing' || state.turnPhase !== 'discard' || state.currentTurn !== seat) {
      throw new Error('Invalid self action timing');
    }
    const p = state.players[seat];
    if (action.type === 'zimo') {
      const c = countsFromUids(p.hand);
      if (!canWinCounts(c, p.melds.length, state.rules)) throw new Error('Illegal zimo');
      if (!o.skipUndo) pushUndo(state);
      const winUid = state.lastDrawnUid != null && p.hand.includes(state.lastDrawnUid)
        ? state.lastDrawnUid
        : p.hand[p.hand.length - 1];
      finalizeWin(state, [{ seat, winUid }], null, true);
      commitEnvelope(state, o);
      return state;
    }

    if (action.type === 'ankan') {
      const uids = p.hand.filter(u => T.tileType(u) === action.tileType);
      if (uids.length !== 4) throw new Error('Illegal ankan');
      if (p.migui) {
        if (state.lastDrawnUid == null || T.tileType(state.lastDrawnUid) !== action.tileType) {
          throw new Error('Illegal ankan during migui');
        }
        const beforeC = countsFromUids(p.hand);
        beforeC[action.tileType] -= 1;
        const waitsBefore = getWaitsForCounts(beforeC, p.melds.length, state.rules);
        beforeC[action.tileType] = 0;
        const waitsAfter = getWaitsForCounts(beforeC, p.melds.length + 1, state.rules);
        if (waitsBefore.join(',') !== waitsAfter.join(',')) throw new Error('Ankan alters migui waits');
      }
      if (!o.skipUndo) pushUndo(state);
      p.hand = p.hand.filter(u => T.tileType(u) !== action.tileType);
      p.melds.push({ kind: 'ankan', tile: action.tileType, uids: uids.slice(0, 4), fromSeat: seat });
      state.anyMeldMade = true;
      state.dealerFirstDiscardDone = true;
      state.log.push({ type: 'ankan', seat, tileType: action.tileType });
      const rep = drawFromDeadWallWithFlowers(state, seat);
      if (rep === null) {
        if (state.phase !== 'ended') finishExhaustiveDraw(state);
        commitEnvelope(state, o);
        return state;
      }
      p.hand.push(rep);
      p.hand = T.sortTiles(p.hand);
      state.lastDrawnUid = rep;
      state.justDrewFromKong = true;
      state.isLastWallTile = Math.max(0, state.wallEnd - state.wallStart) <= state.rules.ironWall;
      commitEnvelope(state, o);
      return state;
    }

    if (action.type === 'kakan') {
      if (p.migui) throw new Error('Illegal kakan during migui');
      const meld = p.melds.find(m => m.kind === 'pong' && m.tile === action.tileType);
      const extraUid = p.hand.find(u => T.tileType(u) === action.tileType);
      if (!meld || extraUid === undefined) throw new Error('Illegal kakan');
      if (!o.skipUndo) pushUndo(state);
      p.hand = p.hand.filter(u => u !== extraUid);
      state.log.push({ type: 'kakan', seat, tileType: action.tileType, uid: extraUid });
      // Check Robbing the Kong (搶槓胡)
      const pending = {};
      for (let off = 1; off < 4; off++) {
        const s = (seat + off) % 4;
        const cl = getLegalClaimsForSeat(state, s, extraUid, seat, true);
        if (cl.length > 0) pending[s] = cl;
      }
      if (Object.keys(pending).length > 0) {
        state.turnPhase = 'claim';
        state.lastDiscard = { seat, uid: extraUid, isKakan: true };
        state.pendingClaims = pending;
        state.claimDeclarations = {};
        commitEnvelope(state, o);
        return state;
      }
      meld.kind = 'kong';
      meld.uids.push(extraUid);
      meld.addedUid = extraUid;
      state.dealerFirstDiscardDone = true;
      const rep = drawFromDeadWallWithFlowers(state, seat);
      if (rep === null) {
        if (state.phase !== 'ended') finishExhaustiveDraw(state);
        commitEnvelope(state, o);
        return state;
      }
      p.hand.push(rep);
      p.hand = T.sortTiles(p.hand);
      state.lastDrawnUid = rep;
      state.justDrewFromKong = true;
      state.isLastWallTile = Math.max(0, state.wallEnd - state.wallStart) <= state.rules.ironWall;
      commitEnvelope(state, o);
      return state;
    }

    throw new Error('Unknown self action: ' + action.type);
  }

  function submitClaimDeclaration(state, seat, action, opts) {
    const o = opts || {};
    if (checkEnvelopeGuard(state, seat, o)) return state;
    if (state.phase !== 'playing' || state.turnPhase !== 'claim') {
      throw new Error('Not in claim phase');
    }
    if (!state.pendingClaims[seat]) {
      throw new Error('Seat ' + seat + ' has no pending claim');
    }
    if (state.claimDeclarations[seat]) return state; // Idempotent guard against double submit
    if (!o.skipUndo && Object.keys(state.claimDeclarations).length === 0) pushUndo(state);

    // Record missed-win (過水) if player had legal hu and did not claim hu
    const hadHu = state.pendingClaims[seat].some(c => c.type === 'hu');
    state.claimDeclarations[seat] = action || { type: 'pass' };
    if (hadHu && (!action || action.type !== 'hu')) {
      state.players[seat].missedWin = true;
    }

    // Wait until ALL seats with pending claims have responded
    const waitingSeats = Object.keys(state.pendingClaims).map(Number);
    if (!waitingSeats.every(s => Boolean(state.claimDeclarations[s]))) {
      commitEnvelope(state, o);
      return state;
    }

    const decls = waitingSeats.map(s => ({ seat: s, action: state.claimDeclarations[s] }));
    const { seat: discarderSeat, uid: discardUid, isKakan } = state.lastDiscard;
    const verdict = arbitrateClaims(decls, discarderSeat, state.rules);

    if (verdict.type === 'hu') {
      if (!isKakan) {
        const dList = state.players[discarderSeat].discards;
        if (dList.length) dList[dList.length - 1].claimed = true;
      }
      finalizeWin(
        state,
        verdict.winners.map(w => ({ seat: w.seat, winUid: discardUid, isQiangGang: isKakan })),
        discarderSeat,
        false
      );
      commitEnvelope(state, o);
      return state;
    }

    if (isKakan) {
      // Robbing the kong declined -> complete kakan & draw dead wall
      const p = state.players[discarderSeat];
      const meld = p.melds.find(m => m.kind === 'pong' && m.tile === T.tileType(discardUid));
      if (meld) {
        meld.kind = 'kong';
        meld.uids.push(discardUid);
        meld.addedUid = discardUid;
      }
      state.turnPhase = 'discard';
      state.lastDiscard = null;
      state.pendingClaims = {};
      state.claimDeclarations = {};
      const rep = drawFromDeadWallWithFlowers(state, discarderSeat);
      if (rep === null) {
        if (state.phase !== 'ended') finishExhaustiveDraw(state);
        commitEnvelope(state, o);
        return state;
      }
      p.hand.push(rep);
      p.hand = T.sortTiles(p.hand);
      state.lastDrawnUid = rep;
      state.justDrewFromKong = true;
      state.isLastWallTile = Math.max(0, state.wallEnd - state.wallStart) <= state.rules.ironWall;
      commitEnvelope(state, o);
      return state;
    }

    if (verdict.type === 'pass') {
      state.dealerFirstDiscardDone = true;
      drawNextTileForSeat(state, (discarderSeat + 1) % 4);
      commitEnvelope(state, o);
      return state;
    }

    // Apply winning Kong / Pong / Chi
    const winner = verdict.winners[0];
    const wp = state.players[winner.seat];
    const act = winner.action;
    const dList = state.players[discarderSeat].discards;
    if (dList.length) dList[dList.length - 1].claimed = true;
    state.anyMeldMade = true;
    state.dealerFirstDiscardDone = true;
    wp.missedWin = false;

    if (act.type === 'kong') {
      const used = wp.hand.filter(u => T.tileType(u) === T.tileType(discardUid)).slice(0, 3);
      wp.hand = wp.hand.filter(u => !used.includes(u));
      wp.melds.push({ kind: 'kong', tile: T.tileType(discardUid), uids: [...used, discardUid], fromSeat: discarderSeat, calledUid: discardUid });
      state.log.push({ type: 'kong', seat: winner.seat, from: discarderSeat, tileType: T.tileType(discardUid) });
      state.currentTurn = winner.seat;
      state.turnPhase = 'discard';
      state.lastDiscard = null;
      state.pendingClaims = {};
      state.claimDeclarations = {};
      const rep = drawFromDeadWallWithFlowers(state, winner.seat);
      if (rep === null) {
        if (state.phase !== 'ended') finishExhaustiveDraw(state);
        commitEnvelope(state, o);
        return state;
      }
      wp.hand.push(rep);
      wp.hand = T.sortTiles(wp.hand);
      state.lastDrawnUid = rep;
      state.justDrewFromKong = true;
      state.isLastWallTile = Math.max(0, state.wallEnd - state.wallStart) <= state.rules.ironWall;
      commitEnvelope(state, o);
      return state;
    }

    if (act.type === 'pong') {
      const used = wp.hand.filter(u => T.tileType(u) === T.tileType(discardUid)).slice(0, 2);
      wp.hand = wp.hand.filter(u => !used.includes(u));
      wp.melds.push({ kind: 'pong', tile: T.tileType(discardUid), uids: [...used, discardUid], fromSeat: discarderSeat, calledUid: discardUid });
      state.log.push({ type: 'pong', seat: winner.seat, from: discarderSeat, tileType: T.tileType(discardUid) });
    } else if (act.type === 'chi') {
      const used = act.useUids.slice(0, 2);
      wp.hand = wp.hand.filter(u => !used.includes(u));
      const allUids = T.sortTiles([...used, discardUid]);
      const minType = Math.min(...allUids.map(u => T.tileType(u)));
      wp.melds.push({ kind: 'chi', tile: minType, uids: allUids, fromSeat: discarderSeat, calledUid: discardUid });
      state.log.push({ type: 'chi', seat: winner.seat, from: discarderSeat, tileType: minType, uid: discardUid });
    }

    state.currentTurn = winner.seat;
    state.turnPhase = 'discard';
    state.lastDiscard = null;
    state.lastDrawnUid = null;
    state.pendingClaims = {};
    state.claimDeclarations = {};
    commitEnvelope(state, o);
    return state;
  }

  // ---- Plaintext Record Serialization / Restore (#ioDialog) ----
  function exportRecordText(state) {
    const payload = {
      rules: state.rules,
      seed: state.seed,
      opening: state.opening || null,
      roundWind: state.roundWind,
      dealerSeat: state.dealerSeat,
      initialDealerSeat: state.initialDealerSeat,
      streak: state.streak,
      handNumber: state.handNumber,
      scores: state.scores,
      currentTurn: state.currentTurn,
      turnPhase: state.turnPhase,
      phase: state.phase,
      wall: state.wall,
      wallStart: state.wallStart,
      wallEnd: state.wallEnd,
      players: state.players,
      lastDrawnUid: state.lastDrawnUid,
      lastDiscard: state.lastDiscard,
      pendingClaims: state.pendingClaims,
      claimDeclarations: state.claimDeclarations,
      justDrewFromKong: state.justDrewFromKong,
      isLastWallTile: state.isLastWallTile,
      isRiverBottom: state.isRiverBottom,
      turnCount: state.turnCount,
      anyMeldMade: state.anyMeldMade,
      dealerFirstDiscardDone: state.dealerFirstDiscardDone,
      log: state.log,
      result: state.result,
      cryptoProof: state.cryptoProof || null,
      puzzleId: state.puzzleId || null,
      seq: typeof state.seq === 'number' ? state.seq : 0,
      controllerEpoch: Array.isArray(state.controllerEpoch) ? state.controllerEpoch.slice() : [0, 0, 0, 0],
      processedReqIds: Array.isArray(state.processedReqIds) ? state.processedReqIds.slice() : []
    };
    const header = [
      'TAIWAN-MAHJONG-RECORD v1',
      `# Hand ${state.handNumber} | Wind ${['E', 'S', 'W', 'N'][state.roundWind]} | Dealer Seat ${state.dealerSeat + 1} | Streak ${state.streak}`,
      `# Moves: ${state.log.length} | Phase: ${state.phase}`,
      JSON.stringify(payload)
    ];
    return header.join('\n');
  }

  function importRecordText(text) {
    const lines = String(text || '').trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length || !lines[0].startsWith('TAIWAN-MAHJONG-RECORD v1')) {
      throw new Error('Invalid record header (expected TAIWAN-MAHJONG-RECORD v1)');
    }
    const jsonLine = lines.find(l => l.startsWith('{'));
    if (!jsonLine) throw new Error('Missing record payload');
    let data;
    try {
      data = JSON.parse(jsonLine);
    } catch {
      throw new Error('Malformed record JSON');
    }
    if (!Array.isArray(data.players) || data.players.length !== 4 || !Array.isArray(data.wall)) {
      throw new Error('Corrupted record structure');
    }
    if (data.phase === 'opening') throw new Error('Incomplete deal');
    data.rules = normalizeRules(data.rules);
    data.undoStack = [];
    data.redoStack = [];
    data.cryptoProof = data.cryptoProof || null;
    data.puzzleId = data.puzzleId || null;
    data.seq = typeof data.seq === 'number' ? data.seq : 0;
    data.controllerEpoch = Array.isArray(data.controllerEpoch) && data.controllerEpoch.length === 4
      ? data.controllerEpoch.slice()
      : [0, 0, 0, 0];
    data.processedReqIds = Array.isArray(data.processedReqIds) ? data.processedReqIds.slice() : [];
    return data;
  }

  // ---- Curated Classic Puzzles (何切 / 聽牌 / 防守) ----
  function pickUidsFromCodes(codes, usedSet) {
    const used = usedSet || new Set();
    const out = [];
    for (const code of codes) {
      const t = T.parseTileCode(code);
      if (t < 0) throw new Error('Bad puzzle tile code: ' + code);
      const start = t >= 34 ? 136 + (t - 34) : t * 4;
      const end = t >= 34 ? start + 1 : start + 4;
      let picked = -1;
      for (let u = start; u < end; u++) {
        if (!used.has(u)) { picked = u; break; }
      }
      if (picked < 0) throw new Error('Puzzle tile exhausted: ' + code);
      used.add(picked);
      out.push(picked);
    }
    return out;
  }

  const PUZZLES = [
    {
      id: 'p1-heqie-ukeire',
      category: 'heqie',
      titleKey: 'pz1Title',
      descKey: 'pz1Desc',
      hand: ['1m', '2m', '3m', '4m', '5m', '6m', '2p', '3p', '5p', '6p', '7p', '3s', '4s', '5s', '7s', '7s', 'E'],
      bestDiscards: ['E'],
      discardsBySeat: { 1: ['1m'], 2: ['9p'], 3: ['1s'] },
      roundWind: 0,
      dealerSeat: 0
    },
    {
      id: 'p2-heqie-pinghu',
      category: 'heqie',
      titleKey: 'pz2Title',
      descKey: 'pz2Desc',
      hand: ['2m', '3m', '4m', '5m', '6m', '2p', '3p', '4p', '6p', '7p', '2s', '3s', '4s', '6s', '7s', '8s', '9s'],
      bestDiscards: ['9s', '6s'],
      discardsBySeat: { 1: ['C'], 2: ['B'], 3: ['N'] },
      roundWind: 0,
      dealerSeat: 1
    },
    {
      id: 'p3-heqie-pair',
      category: 'heqie',
      titleKey: 'pz3Title',
      descKey: 'pz3Desc',
      hand: ['1m', '1m', '2m', '3m', '4m', '5m', '3p', '4p', '5p', '6p', '7p', '8p', '2s', '3s', '4s', '9s', '9s'],
      bestDiscards: ['1m', '9s'],
      discardsBySeat: { 1: ['W'], 2: ['F'], 3: ['N'] },
      roundWind: 0,
      dealerSeat: 0
    },
    {
      id: 'p4-heqie-dragon',
      category: 'heqie',
      titleKey: 'pz4Title',
      descKey: 'pz4Desc',
      hand: ['2m', '3m', '4m', '6m', '7m', '8m', '2p', '3p', '4p', '5p', '6p', '7p', 'C', 'C', 'C', '1s', '9s'],
      bestDiscards: ['1s', '9s'],
      discardsBySeat: { 1: ['W'], 2: ['S'], 3: ['N'] },
      roundWind: 0,
      dealerSeat: 0
    },
    {
      id: 'p5-tenpai-sanmen',
      category: 'tenpai',
      titleKey: 'pz5Title',
      descKey: 'pz5Desc',
      hand: ['2m', '3m', '4m', '5m', '6m', '7m', '8m', '3p', '4p', '5p', '6p', '7p', '8p', '5s', '5s', '5s', 'N'],
      bestDiscards: ['N'],
      discardsBySeat: { 1: ['E'], 2: ['S'], 3: ['W'] },
      roundWind: 0,
      dealerSeat: 0
    },
    {
      id: 'p6-tenpai-qingyise',
      category: 'tenpai',
      titleKey: 'pz6Title',
      descKey: 'pz6Desc',
      hand: ['1m', '1m', '1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '8m', '8m', '9m', '9m', '9m', '2p', '7m'],
      bestDiscards: ['2p'],
      discardsBySeat: { 1: ['C'], 2: ['F'], 3: ['B'] },
      roundWind: 0,
      dealerSeat: 0
    },
    {
      id: 'p7-defense-genbutsu',
      category: 'defense',
      titleKey: 'pz7Title',
      descKey: 'pz7Desc',
      hand: ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '2p', '3p', '4p', '5p', '6s', '7s', '4s', 'E'],
      bestDiscards: ['E'],
      discardsBySeat: { 1: ['E', '1s', '9s', '2s', '8s'], 2: ['E', 'C', 'F'], 3: ['E', 'B'] },
      miguiSeat: 1,
      roundWind: 0,
      dealerSeat: 1
    },
    {
      id: 'p8-defense-dead-honor',
      category: 'defense',
      titleKey: 'pz8Title',
      descKey: 'pz8Desc',
      hand: ['1m', '2m', '3m', '4m', '5m', '6m', '2p', '3p', '4p', '5p', '6p', '7p', '5s', '6s', '7s', '8s', 'B'],
      bestDiscards: ['B'],
      discardsBySeat: { 1: ['B', 'B', '1s', '9s'], 2: ['B', 'E', 'S'], 3: ['W', 'N'] },
      miguiSeat: 1,
      roundWind: 0,
      dealerSeat: 1
    }
  ];

  function createPuzzleState(puzzleId, baseRules) {
    const pz = PUZZLES.find(p => p.id === puzzleId);
    if (!pz) throw new Error('Unknown puzzle: ' + puzzleId);
    const rules = normalizeRules(Object.assign({}, baseRules, { withFlowers: false }));
    const used = new Set();
    const players = [0, 1, 2, 3].map(makeInitialPlayer);
    players[0].hand = T.sortTiles(pickUidsFromCodes(pz.hand, used));
    if (pz.discardsBySeat) {
      for (const [seatStr, codes] of Object.entries(pz.discardsBySeat)) {
        const s = Number(seatStr);
        const uids = pickUidsFromCodes(codes, used);
        players[s].discards = uids.map(u => ({ uid: u, claimed: false, isMiguiDeclare: false }));
      }
    }
    if (pz.miguiSeat != null) players[pz.miguiSeat].migui = true;
    // Fill remaining 3 players' concealed hands with 16 tiles each and wall with the rest
    const remaining = [];
    for (let u = 0; u < 136; u++) if (!used.has(u)) remaining.push(u);
    const shuffled = shuffleArray(remaining, createRng(pz.id.length * 997 + 42));
    let ptr = 0;
    for (let s = 1; s < 4; s++) {
      for (let i = 0; i < 16; i++) players[s].hand.push(shuffled[ptr++]);
      players[s].hand = T.sortTiles(players[s].hand);
    }
    const wall = shuffled.slice(ptr);
    return {
      rules,
      seed: 42,
      roundWind: pz.roundWind || 0,
      dealerSeat: pz.dealerSeat || 0,
      initialDealerSeat: pz.dealerSeat || 0,
      streak: 0,
      handNumber: 1,
      scores: [0, 0, 0, 0],
      wall,
      wallStart: 0,
      wallEnd: wall.length,
      players,
      currentTurn: 0,
      turnPhase: 'discard',
      phase: 'playing',
      lastDrawnUid: players[0].hand[players[0].hand.length - 1],
      lastDiscard: null,
      pendingClaims: {},
      claimDeclarations: {},
      justDrewFromKong: false,
      isLastWallTile: false,
      isRiverBottom: false,
      turnCount: pz.miguiSeat != null ? 8 : 3,
      anyMeldMade: false,
      dealerFirstDiscardDone: true,
      log: [{ type: 'puzzle', id: pz.id }],
      result: null,
      cryptoProof: null,
      puzzleId: pz.id,
      seq: 0,
      controllerEpoch: [0, 0, 0, 0],
      processedReqIds: [],
      undoStack: [],
      redoStack: []
    };
  }

  const api = {
    DEFAULT_RULES,
    RULE_PRESETS,
    PUZZLES,
    wallOpening,
    seatWindOf,
    validTablePoint,
    normalizeRules,
    detectPreset,
    encodeRules,
    decodeRules,
    createRng,
    shuffleArray,
    countsFromUids,
    countsFromTypes,
    cloneState,
    findStandardDecompositions,
    isLiguHand,
    canWinCounts,
    getWaitsForCounts,
    dealerTaiValue,
    scoreHand,
    computePointDeltas,
    getLegalChiCombos,
    getLegalClaimsForSeat,
    arbitrateClaims,
    getSelfActions,
    createNewHand,
    createPuzzleState,
    undoState,
    redoState,
    bumpControllerEpoch,
    applyDiscard,
    applySelfAction,
    submitClaimDeclaration,
    exportRecordText,
    importRecordText
  };

  root.TwmjCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
