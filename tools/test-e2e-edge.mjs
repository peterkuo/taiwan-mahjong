// Gate 6: Real Headless Chrome CDP Dual-Viewport, Dual-Tab P2P, Offline, Chaos & Button Liveness Audit
// Uses built-in Node WebSocket + local Edge binary (zero Playwright/CDN install needed).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAllowedPreviewFile } from './preview.mjs';

const CHROME_PATHS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
];
const BROWSER = CHROME_PATHS.find(p => existsSync(p));
if (!BROWSER) throw new Error('No Chromium/Chrome binary found for E2E.');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml'
};

function startStaticServer(rootDir) {
  const server = createServer(async (req, res) => {
    const p = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = p === '/' ? 'index.html' : p.slice(1);
    if (isAllowedPreviewFile(file)) {
      try {
        const data = await readFile(join(rootDir, file));
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data);
        return;
      } catch { /* fallthrough */ }
    }
    res.writeHead(404).end();
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('Eval error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const rootDir = resolve('.');
const { server, url } = await startStaticServer(rootDir);
const userData = mkdtempSync(join(tmpdir(), 'twmj-edge-'));
const debugPort = 9300 + Math.floor(Math.random() * 400);
const proc = spawn(BROWSER, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userData}`,
  'about:blank'
], { stdio: 'ignore' });

async function getJSON(u) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(u); if (r.ok) return r.json(); } catch { /* retry */ }
    await wait(150);
  }
  throw new Error('CDP endpoint timeout: ' + u);
}

// Check the actual random start before loading a player-dealer record for discard and layout tests.
async function captureThrow(client, name) {
  if (!process.env.MJ_SHOTS) return;
  const { writeFile } = await import('node:fs/promises');
  const shot = async key => {
    const { data } = await client.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(process.env.MJ_SHOTS, name + key + '.png'), Buffer.from(data, 'base64'));
  };
  await shot('ready');
  await client.eval("if (!TwmjApp.getState().opening) document.getElementById('throwButton').click()");
  await wait(2310);
  await shot('east');
  await wait(930);
  await shot('deal');
}
async function checkOpening(client) {
  for (let i = 0; i < 80; i++) {
    await client.eval(`(() => {
      const btn = document.querySelector('#throwButton');
      if (btn?.getClientRects().length) btn.click();
    })()`);
    if (await client.eval(`Boolean(window.TwmjApp?.getState().phase && document.querySelector('#playerHand .tile-btn'))`)) break;
    await wait(100);
  }
  const start = await client.eval(`(() => {
    const state = window.TwmjApp.getState();
    return { seat: state.dealerSeat, actual: state.handCount, count: document.querySelectorAll('#playerHand .tile-btn').length };
  })()`);
  assert.ok(Number.isInteger(start.seat) && start.seat >= 0 && start.seat < 4);
  if (start.actual != null) assert.equal(start.count, start.actual);
  assert.ok([16, 17].includes(start.count), "Invalid solo hand size");
  if (start.seat === 0) assert.equal(start.count, 17);
}

async function loadDealerRecord(client) {
  await checkOpening(client);
  if (await client.eval("document.documentElement.lang === 'zh-TW'")) {
    for (const [lastDie, pair, side, winds] of [
      [4, '秋 菊', 2, '門風 西 +1台'],
      [3, '冬 竹', 1, '門風 北 +1台'],
      [5, '夏 蘭', 3, '門風 南 +1台'],
      [2, '春 梅', 0, '圈風＋門風 東 +2台']
    ]) {
      const title = await client.eval(`(() => {
        const core = window.TwmjCore;
        const hand = core.createNewHand({ seed: 251, dealerSeat: 0, initialDealerSeat: 0, dice: [1,2,${lastDie}] });
        document.getElementById('ioTextarea').value = core.exportRecordText(hand);
        document.getElementById('ioImportBtn').click();
        return document.getElementById('openingInfo').title;
      })()`);
      assert.ok(title.includes('正花 ' + pair), title);
      const guide = await client.eval(`(() => {
        const el = document.getElementById('windGuide');
        return {
          width: innerWidth, overflow: el.scrollWidth - el.clientWidth, visible: !!el.offsetWidth,
          round: el.textContent, detail: el.dataset.details,
          markers: [...document.querySelectorAll('.seat-break:not([hidden])')].map(m => [m.id,m.innerText])
        };
      })()`);
      assert.ok(guide.visible && guide.overflow <= 0, JSON.stringify(guide));
      assert.equal(guide.round, '東風一');
      assert.deepEqual(guide.markers, [['seat' + side + 'Break', '開門']]);
      assert.ok(guide.detail.includes(winds),guide.detail);
      if (process.env.MJ_SHOTS && (lastDie === 4 || lastDie === 2)) {
        const { writeFile } = await import('node:fs/promises');
        const { data } = await client.send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(process.env.MJ_SHOTS, 'guide-' + guide.width + '-' + lastDie + '.png'), Buffer.from(data,'base64'));
      }
    }
    // A repeated North 3 with a nonzero starting dealer. The draw crosses a wall.
    const across = await client.eval(`(() => {
      const core = window.TwmjCore;
      const hand = core.createNewHand({ seed: 251, dealerSeat: 0, initialDealerSeat: 2, roundWind: 3, handNumber: 20, streak: 2, dice: [6,6,6] });
      document.getElementById('ioTextarea').value = core.exportRecordText(hand);
      document.getElementById('ioImportBtn').click();
      document.getElementById('windGuide').click();
      const terms = document.getElementById('pointTerms').textContent;
      document.getElementById('pointAccept').click();
      return [terms, document.getElementById('openingInfo').textContent];
    })()`);
    assert.match(across[0], /北風三局 · 右家開門/);
    assert.match(across[0], /圈風＋門風 北 \+2台/);
    assert.equal(across[1], '18點 · 北第1墩');
  }
  // Import a live concealed kong, then check the same hand at final inspection.
  const kongCheck = await client.eval(`(() => {
    const core = window.TwmjCore, ai = window.TwmjAI;
    const el = id=>document.getElementById(id);
    const hand = core.createNewHand({ seed: 93, dealerSeat: 0 });
    const p = hand.players[1];
    const tile = 8;
    p.hand.splice(0,3);
    p.melds.push({kind:'ankan',tile,uids:[32,33,34,35],fromSeat:1});
    hand.log.push({type:'ankan',seat:1,tileType:tile});
    // Both an open kong and a promoted pong are stored as kind 'kong'.
    hand.players[2].melds.push({kind:'kong',tile:7,uids:[28,29,30,31],fromSeat:0,calledUid:31});
    hand.players[3].melds.push({kind:'kong',tile:6,uids:[24,25,26,27],fromSeat:1,calledUid:26});
    hand.log.push({type:'kong',seat:2,tileType:7},{type:'kakan',seat:3,tileType:6});
    const load = () => {
      el('ioTextarea').value = core.exportRecordText(hand);
      el('ioImportBtn').click();
    };
    load();
    const backs = el('seat1Melds').querySelectorAll('svg.mj-back').length;
    const exposed = el('seat1Melds').querySelectorAll('[data-meld-type],svg[aria-label]').length;
    const liveLog = el('moveLog').textContent;
    const open = el('seat2Melds').querySelectorAll('svg[aria-label="八萬"]').length;
    const added = el('seat3Melds').querySelectorAll('svg[aria-label="七萬"]').length;
    el('ioBtn').click();
    const blocked = !el('ioTextarea').value && el('ioCopyBtn').disabled &&
      el('ioDownloadBtn').disabled && !!el('ioStatus').textContent;
    el('ioDialog').close();
    const masked = ai.makePublicView(hand,0).players[1].melds[0].tile;
    const owner = ai.makePublicView(hand,1).players[1].melds[0].tile;
    hand.phase='ended';
    hand.result={ type:'draw', winners:[], deltas:[0,0,0,0], dealerSeat:0,
      nextDealerSeat:0,nextStreak:1,nextRoundWind:0,nextHandNumber:2 };
    load();
    const faces = el('showdownHands').querySelectorAll('.meld-group[data-meld-type="8"] svg[aria-label="九萬"]').length;
    const review = el('moveLog').textContent;
    el('ioBtn').click();
    const restored = !!el('ioTextarea').value && !el('ioCopyBtn').disabled && !el('ioDownloadBtn').disabled;
    el('ioDialog').close();
    return {backs,exposed,masked,owner,faces,liveLog,review,open,added,blocked,restored};
  })()`);
  assert.deepEqual([kongCheck.backs,kongCheck.exposed,kongCheck.masked,kongCheck.owner,kongCheck.faces],
    [4,0,-1,8,4],JSON.stringify(kongCheck));
  assert.deepEqual([kongCheck.open,kongCheck.added,kongCheck.blocked,kongCheck.restored],
    [4,4,true,true],JSON.stringify(kongCheck));
  assert.doesNotMatch(kongCheck.liveLog,/9萬|9m/);
  assert.match(kongCheck.review,/9萬|9m/);
  const dealer = await client.eval(`(() => {
    const core = window.TwmjCore;
    const hand = core.createNewHand({ seed: 251, dealerSeat: 0, initialDealerSeat: 0 });
    document.getElementById('ioTextarea').value = core.exportRecordText(hand);
    document.getElementById('ioImportBtn').click();
    return window.TwmjApp.getState().dealerSeat;
  })()`);
  assert.equal(dealer, 0, 'Imported dealer must not be redrawn');
  assert.equal(await client.eval("document.querySelectorAll('.seat-break:not([hidden])').length"), 0, 'Legacy hands have no known break');
}

async function openTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
  const info = await res.json();
  const c = new CDPClient(info.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
  await c.send('Page.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
  return { client: c, id: info.id };
}

try {
  await getJSON(`http://127.0.0.1:${debugPort}/json/version`);
  const errors = [];
  function watchErrors(client, label) {
    client.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') errors.push(`[${label}] exception: ${m.params?.exceptionDetails?.text}`);
      if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') errors.push(`[${label}] console.error: ${JSON.stringify(m.params.args)}`);
    });
  }

  if (process.argv.includes('--wins')) {
    const { checkWins } = await import('./test-wins.mjs');
    await checkWins({ url, openTab, watchErrors });
    assert.deepEqual(errors, []);
    console.log('PASS winning tiles, sources, multiple winners and offline results');
  } else if (process.argv.includes('--rivers')) {
    const { checkTable } = await import('./test-rivers.mjs');
    await checkTable({ url, openTab, watchErrors });
    assert.deepEqual(errors, []);
    console.log('PASS live and offline dense rivers, seat marker, claim targets and two-tap discard');
  } else {
    await runStandard(watchErrors, errors);
  }
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  server.close();
  await wait(250);
  try { rmSync(userData, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(process.exitCode || 0);
}

async function runStandard(watchErrors, errors) {
  // ---- 1. Desktop 1280x800 single-page dual-pane + core interactions + Button Liveness ----
  const desk = await openTab(url + '?lang=zh-TW');
  watchErrors(desk.client, 'desktop');
  await desk.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await wait(700);
  await captureThrow(desk.client, 'desk');
  await loadDealerRecord(desk.client);

  const dInfo = await desk.client.eval(`(() => {
    const tableRect = document.querySelector('.pane-table').getBoundingClientRect();
    const topbarRect = document.querySelector('.topbar').getBoundingClientRect();
    const sideRect = document.querySelector('.pane-side').getBoundingClientRect();
    const firstTile = document.querySelector('#playerHand .tile-btn');
    const tileRect = firstTile.getBoundingClientRect();
    const hitEl = document.elementFromPoint(tileRect.left + tileRect.width / 2, tileRect.top + tileRect.height / 2);
    const evalPill = document.getElementById('evalStatusTag');
    return {
      lang: document.documentElement.lang,
      version: document.getElementById('version')?.textContent,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      tableTop: Math.round(tableRect.top),
      topbarTop: Math.round(topbarRect.top),
      tableH: Math.round(tableRect.height),
      tableRight: Math.round(tableRect.right),
      topbarLeft: Math.round(topbarRect.left),
      sideTop: Math.round(sideRect.top),
      topbarBottom: Math.round(topbarRect.bottom),
      tileW: Math.round(tileRect.width),
      tileHitOk: hitEl === firstTile || firstTile.contains(hitEl),
      seat0Name: document.getElementById('seat0Name')?.textContent,
      seat1Name: document.getElementById('seat1Name')?.textContent,
      seat2Name: document.getElementById('seat2Name')?.textContent,
      seat3Name: document.getElementById('seat3Name')?.textContent,
      scoreText: document.getElementById('scoreboardGrid')?.textContent,
      logText: document.getElementById('moveLog')?.textContent,
      evalPillTag: evalPill?.tagName,
      evalPillPressed: evalPill?.getAttribute('aria-pressed'),
      hasSide: getComputedStyle(document.querySelector('.pane-side')).display !== 'none',
      mobileTabsHidden: getComputedStyle(document.querySelector('.mobile-tabs')).display === 'none',
      handSvgCount: document.querySelectorAll('#playerHand svg.mj-svg').length,
      undoText: document.getElementById('undoBtn')?.textContent,
      fwdText: document.getElementById('redoBtn')?.textContent,
      trackerCells: document.querySelectorAll('#tileMatrix .tm-cell').length,
      moreAppsHref: document.getElementById('moreApps')?.href,
      feedbackHref: document.getElementById('feedbackLink')?.href
    };
  })()`);
  assert.equal(dInfo.lang, 'zh-TW');
  assert.match(dInfo.version, /^v\d{3,} by TaiOne$/);
  assert.equal(dInfo.overflow, false, `Desktop horizontal overflow! ${dInfo.scrollW} > ${dInfo.innerW}`);
  assert.ok(Math.abs(dInfo.tableTop - dInfo.topbarTop) <= 2, `Desktop left table top (${dInfo.tableTop}) must align with topbar top (${dInfo.topbarTop})`);
  assert.ok(dInfo.topbarLeft >= dInfo.tableRight - 1, `Desktop topbar (${dInfo.topbarLeft}) must sit inside right sidebar (>= ${dInfo.tableRight})`);
  assert.ok(dInfo.sideTop >= dInfo.topbarBottom - 2, `Desktop side pane (${dInfo.sideTop}) must sit below topbar (${dInfo.topbarBottom})`);
  assert.ok(dInfo.tableH >= 760, `Desktop left table must fill full viewport height, got ${dInfo.tableH}`);
  assert.ok(dInfo.tileW >= 46, `Desktop hand tile should scale generously >= 46px, got ${dInfo.tileW}`);
  assert.equal(dInfo.tileHitOk, true, 'Desktop hand tile center must pass elementFromPoint hit-test');
  assert.equal(dInfo.seat0Name, '東家（你）', 'Player seat must show compass direction + (你)');
  assert.equal(dInfo.seat1Name, '南家');
  assert.equal(dInfo.seat2Name, '西家');
  assert.equal(dInfo.seat3Name, '北家');
  assert.match(dInfo.scoreText, /東家（你）/);
  assert.match(dInfo.logText, /東家（你）/);
  assert.equal(dInfo.evalPillTag, 'BUTTON', '#evalStatusTag must be a real <button>, not a fake <span> pill');
  assert.equal(dInfo.evalPillPressed, 'false');
  assert.equal(dInfo.hasSide, true);
  assert.equal(dInfo.mobileTabsHidden, true);
  assert.equal(dInfo.handSvgCount, 17, 'Dealer starts with 17 SVG tiles');
  assert.match(dInfo.undoText, /悔棋/);
  assert.match(dInfo.fwdText, /前進/);
  assert.doesNotMatch(dInfo.fwdText, /重做/);
  assert.equal(dInfo.trackerCells, 34, 'Tracker matrix must show all 34 tile types');
  assert.equal(dInfo.moreAppsHref, 'https://peterkuo.github.io/webApps/');
  assert.match(dInfo.feedbackHref, /https:\/\/peterkuo\.github\.io\/webApps\/feedback\/\?app=taiwan-mahjong/);

  // Two-tap discard check: 1st tap lifts tile, 2nd tap on the same physical tile plays it
  await desk.client.eval(`document.querySelector('#playerHand .tile-btn').click()`);
  await wait(120);
  const selAfter1 = await desk.client.eval(`window.TwmjApp.getState().selected`);
  assert.ok(selAfter1 !== null, 'First click must select/raise tile');
  await desk.client.eval(`document.querySelector('#playerHand .tile-btn.selected').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.TwmjApp.getState().undoDepth`), 1, 'Discard must record undo step');

  // Undo -> Forward symmetry
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.TwmjApp.getState().handCount`), 17);
  await desk.client.eval(`document.getElementById('redoBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.TwmjApp.getState().undoDepth`), 1);

  // Toggle Evaluation panel ("◎ 評估") + verify #evalStatusTag pill button toggles on/off
  await desk.client.eval(`document.getElementById('evalToggleBtn').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`document.getElementById('paneSide').dataset.sideTab`), 'eval');
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').getAttribute('aria-pressed')`), 'true');
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').textContent`), '開啟');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').getAttribute('aria-pressed')`), 'false');
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').textContent`), '關閉');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').getAttribute('aria-pressed')`), 'true');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(100);

  // Toggle Tile Corner Index off/on
  await desk.client.eval(`document.getElementById('tileIndexToggle').click()`);
  await wait(100);
  assert.equal(await desk.client.eval(`document.getElementById('tileIndexToggle').getAttribute('aria-pressed')`), 'false');
  await desk.client.eval(`document.getElementById('tileIndexToggle').click()`);

  // Share dialog QR <svg> check
  await desk.client.eval(`document.getElementById('shareBtn').click()`);
  await wait(200);
  const qrCheck = await desk.client.eval(`(() => {
    const svg = document.querySelector('#shareQrBox svg');
    if (!svg) return { ok: false };
    const r = svg.getBoundingClientRect();
    return { ok: r.width >= 100 && r.height >= 100 && !!svg.querySelector('path'), w: r.width, h: r.height };
  })()`);
  assert.equal(qrCheck.ok, true, 'QR <svg> must render visibly in Share dialog');
  await desk.client.eval(`document.getElementById('shareDialog').close()`);

  // Record export / paste restore (#ioDialog) + result overlay close (×) & compass consistency check
  await desk.client.eval(`document.getElementById('ioBtn').click()`);
  await wait(150);
  const recTxt = await desk.client.eval(`document.getElementById('ioTextarea').value`);
  assert.match(recTxt, /^TAIWAN-MAHJONG-RECORD v1/);
  await desk.client.eval(`(() => {
    const lines = document.getElementById('ioTextarea').value.split('\\n');
    const jsonIdx = lines.findIndex(l => l.startsWith('{'));
    const data = JSON.parse(lines[jsonIdx]);
    data.phase = 'ended';
    data.turnPhase = 'ended';
    data.result = { type: 'draw', winners: [], deltas: [0, 0, 0, 0], dealerSeat: 0, nextDealerSeat: 0, nextStreak: 1, nextRoundWind: 0, nextHandNumber: 2 };
    lines[jsonIdx] = JSON.stringify(data);
    document.getElementById('ioTextarea').value = lines.join('\\n');
  })()`);
  await desk.client.eval(`document.getElementById('ioImportBtn').click()`);
  await wait(180);
  const resInfo = await desk.client.eval(`(() => {
    const ov = document.getElementById('roundResult');
    const xBtn = document.getElementById('resultDismissBtn');
    const r = xBtn.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      ovHidden: ov.hidden,
      hasX: !!xBtn,
      xHitOk: hit === xBtn || xBtn.contains(hit),
      resScores: document.getElementById('resultScores')?.textContent,
      sdHands: document.getElementById('showdownHands')?.textContent
    };
  })()`);
  assert.equal(resInfo.ovHidden, false, 'Restored ended record must open #roundResult');
  assert.equal(resInfo.hasX, true, 'Result overlay must have × close button');
  assert.equal(resInfo.xHitOk, true, 'Result × button must pass elementFromPoint hit-test');
  assert.match(resInfo.resScores, /東家（你）/);
  assert.match(resInfo.sdHands, /東家（你）/);
  await desk.client.eval(`document.getElementById('resultDismissBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden && !document.getElementById('reviewBar').hidden`), true, 'Clicking × must dismiss #roundResult and reveal #reviewBar');
  // A repeat keeps the dealer but must wait for a fresh manual throw.
  await desk.client.eval("document.getElementById('reviewNextHandBtn').click()");
  const repeat = await desk.client.eval('TwmjApp.getState()');
  assert.equal(repeat.phase, 'opening');
  assert.equal(repeat.dealerSeat, 0);
  assert.equal(repeat.handCount, 0);
  assert.equal(repeat.opening, null);
  assert.equal(await desk.client.eval("document.getElementById('throwButton').textContent"),'擲骰子');
  await desk.client.eval("document.getElementById('throwButton').click()");
  const rolled = await desk.client.eval('TwmjApp.getState().opening');
  await desk.client.eval("document.getElementById('throwButton').click()");
  assert.deepEqual(await desk.client.eval('TwmjApp.getState().opening'),rolled);
  assert.equal(await desk.client.eval('TwmjApp.getState().handCount'),17);
  assert.equal(await desk.client.eval("document.getElementById('seat0Wind').textContent"),'東南西北'[(4-rolled.side)%4]);
  // Restore active record so following in-progress New-Game dialog test runs against live hand
  await desk.client.eval(`document.getElementById('ioBtn').click(); document.getElementById('ioTextarea').value = ${JSON.stringify(recTxt)}; document.getElementById('ioImportBtn').click()`);
  await wait(150);

  // Button Liveness Audit: check core toolbar/dialog buttons open/react cleanly
  for (const [id, verifyExpr] of [
    ['puzzleBtn', `document.getElementById('puzzleDialog').open`],
    ['modeBtn', `document.getElementById('modeDialog').open`],
    ['help', `document.getElementById('helpDialog').open`]
  ]) {
    await desk.client.eval(`document.querySelectorAll('dialog[open]').forEach(d=>d.close()); document.getElementById('${id}').click()`);
    await wait(120);
    assert.equal(await desk.client.eval(verifyExpr), true, `Button #${id} failed to open its dialog!`);
    await desk.client.eval(`document.querySelectorAll('dialog[open]').forEach(d=>d.close())`);
  }

  // Review v002 regression checks: New-Game anti-misclick, Mode->Puzzle tab, Puzzle wrong-answer retry lock
  await desk.client.eval(`document.getElementById('newRoundBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`document.getElementById('confirmNewDialog').open`), true, 'In-progress New Game must open confirmation dialog');
  await desk.client.eval(`document.getElementById('confirmNewDialog').close()`);

  await desk.client.eval(`document.getElementById('modeBtn').click(); document.querySelector('#modeSegRow [data-mode="puzzle"]').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`!document.getElementById('modePuzzleBox').hidden && document.querySelectorAll('#modePuzzleList [data-pz-id]').length === 8`), true, 'Mode dialog Puzzle tab must show 8 puzzles');
  await desk.client.eval(`document.getElementById('modeDialog').close()`);

  // Verify Online Lobby lives inside Mode menu and not on solo home screen
  const lobbyCheck = await desk.client.eval(`(() => {
    const homeP2P = [...document.querySelectorAll('.topbar button, .side-toolbar button')].some(b => /p2p|連線/i.test(b.textContent || ''));
    document.getElementById('modeBtn').click();
    const title = document.querySelector('#p2pLobbyBox .p2p-lobby-title')?.textContent || '';
    document.querySelector('#modeSegRow [data-mode="p2p"]').click();
    const vis = !document.getElementById('p2pLobbyBox').hidden;
    document.getElementById('modeDialog').close();
    return { homeP2P, title, vis };
  })()`);
  assert.equal(lobbyCheck.homeP2P, false, 'Solo screen must not expose P2P button outside Mode menu');
  assert.ok(lobbyCheck.title.includes('連線大廳'), 'Mode dialog P2P box must have Online Lobby heading');
  assert.equal(lobbyCheck.vis, true, 'Online Lobby must open when P2P mode is selected');

  // Verify R163 eye-care shell theme swatches + dark-mode tracker separation + custom color contrast
  await desk.client.eval(`document.getElementById('sideTabTracker').click(); document.getElementById('help').click();`);
  await wait(120);
  const darkCheck = await desk.client.eval(`(() => {
    document.querySelector('#helpShellSwatches [data-swatch="pineDark"]').click();
    const cs = getComputedStyle(document.documentElement);
    const cellBg = getComputedStyle(document.querySelector('#tileMatrix .tm-cell')).backgroundColor;
    const tileRectFill = document.querySelector('#playerHand svg.mj-svg rect')?.getAttribute('fill');
    return { shell: document.documentElement.dataset.shell, tone: document.documentElement.dataset.themeTone, bg: cs.getPropertyValue('--bg').trim(), cellBg, tileRectFill };
  })()`);
  assert.equal(darkCheck.shell, 'pineDark');
  assert.equal(darkCheck.tone, 'dark');
  assert.equal(darkCheck.bg, '#17211d');
  assert.notEqual(darkCheck.cellBg, 'rgb(255, 255, 255)', 'Dark mode 34-tile tracker cell must not stay pure white');
  assert.ok(darkCheck.tileRectFill && darkCheck.tileRectFill !== '#17211d', 'Mahjong tile face must remain light high-contrast');
  await desk.client.eval(`(() => {
    const inp = document.getElementById('helpShellColor');
    inp.value = '#334433';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const customTone = await desk.client.eval(`({ shell: document.documentElement.dataset.shell, tone: document.documentElement.dataset.themeTone })`);
  assert.equal(customTone.shell, 'custom');
  assert.equal(customTone.tone, 'dark');
  await desk.client.eval(`document.querySelector('#helpShellSwatches [data-swatch="warm"]').click(); document.getElementById('helpDialog').close();`);

  await desk.client.eval(`window.TwmjApp.loadPuzzle('p1-heqie-ukeire')`);
  await wait(150);
  await desk.client.eval(`document.querySelector('#playerHand .tile-btn').click(); document.querySelector('#playerHand .tile-btn.selected').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`window.TwmjApp.getState().handCount`), 17, 'Wrong discard in puzzle mode must keep hand intact for retry');

  // Dynamic compass rotation check on puzzle p7 (dealerSeat = 1 -> player seat 0 is 北家（你）)
  await desk.client.eval(`window.TwmjApp.loadPuzzle('p7-defense-genbutsu')`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.getElementById('seat0Name').textContent`), '北家（你）', 'Player compass label must rotate with dealerSeat');

  // ---- 2. Mobile 390x844 full-viewport + 2-row hand + 4 tabs + 0px horizontal overflow ----
  const mob = await openTab(url + '?lang=zh-TW');
  watchErrors(mob.client, 'mobile');
  await mob.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(700);
  await captureThrow(mob.client, 'phone');
  await loadDealerRecord(mob.client);
  await mob.client.eval(`window.TwmjApp.loadPuzzle('p1-heqie-ukeire')`);
  await wait(250);

  const mobHandInfo = await mob.client.eval(`({
    rows: document.querySelectorAll('#playerHand .hand-row').length,
    tiles: document.querySelectorAll('#playerHand .tile-btn').length,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    seat0Name: document.getElementById('seat0Name')?.textContent,
    seat0Clipped: (() => { const el = document.getElementById('seat0Name'); return el ? el.scrollWidth > el.clientWidth + 1 : true; })(),
    mqHeight: document.querySelector('.mq-btn').getBoundingClientRect().height,
    actHeight: document.querySelector('#playerHand .tile-btn').getBoundingClientRect().height,
    discardButton: !!document.getElementById('discardBtn'),
    tabHeight: document.getElementById('tabTable').getBoundingClientRect().height
  })`);
  assert.equal(mobHandInfo.rows, 2, 'Mobile 17-tile hand must render in 2 rows!');
  assert.equal(mobHandInfo.tiles, 17);
  assert.equal(mobHandInfo.discardButton, false);
  assert.equal(mobHandInfo.seat0Name, '東家（你）');
  assert.equal(mobHandInfo.seat0Clipped, false, 'Mobile seat0Name must not clip compass + (你)');
  assert.ok(mobHandInfo.overflow <= 0, `Mobile table overflow: ${mobHandInfo.overflow}px`);
  assert.ok(mobHandInfo.mqHeight >= 44 && mobHandInfo.actHeight >= 44 && mobHandInfo.tabHeight >= 44, 'Mobile primary controls must meet 44px tap target');

  // Check all 4 tabs switch cleanly with 0px overflow
  for (const tabId of ['tabTracker', 'tabRecord', 'tabEval', 'tabTable']) {
    await mob.client.eval(`document.getElementById('${tabId}').click()`);
    await wait(140);
    const ov = await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(ov <= 0, `Mobile ${tabId} horizontal overflow: ${ov}px`);
  }

  // ---- 3. Corrupted localStorage resilience ----
  await mob.client.eval(`localStorage.setItem('taiwan-mahjong:state:v1', '{BROKEN_JSON!!!'); location.reload()`);
  await wait(600);
  const fatalVis = await mob.client.eval(`!document.getElementById('fatalOverlay').hidden`);
  assert.equal(fatalVis, false, 'Corrupted localStorage must NOT trigger fatal crash!');

  // ---- 4. Extreme locales: German (longest words) & Arabic (RTL) ----
  for (const [loc, expectDir] of [['de', 'ltr'], ['ar', 'rtl']]) {
    const lt = await openTab(url + '?lang=' + loc);
    watchErrors(lt.client, 'locale-' + loc);
    await lt.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await wait(500);
    const lInfo = await lt.client.eval(`({
      dir: document.documentElement.dir,
      overflow: document.documentElement.scrollWidth - window.innerWidth
    })`);
    assert.equal(lInfo.dir, expectDir);
    assert.ok(lInfo.overflow <= 0, `Locale ${loc} mobile overflow: ${lInfo.overflow}px`);
    lt.client.close();
  }

  // ---- 5. Multi-tab same-browser P2P (Host + Guest1 + Guest2 + Spectator) ----
  const host = await openTab(url + '?lang=en');
  const guest = await openTab(url + '?lang=en');
  const guest2 = await openTab(url + '?lang=en');
  const spec = await openTab(url + '?lang=en');
  watchErrors(host.client, 'p2p-host');
  watchErrors(guest.client, 'p2p-guest1');
  watchErrors(guest2.client, 'p2p-guest2');
  watchErrors(spec.client, 'p2p-spec');
  await wait(500);
  await host.client.eval(`window.TwmjApp.startLocalP2P({ isHost: true, roomCode: 'MJ77', role: 'player' })`);
  await wait(1400);
  await guest.client.eval(`window.TwmjApp.startLocalP2P({ isHost: false, roomCode: 'MJ77', role: 'player' })`);
  await wait(450);
  await guest2.client.eval(`window.TwmjApp.startLocalP2P({ isHost: false, roomCode: 'MJ77', role: 'player' })`);
  await wait(450);
  await spec.client.eval(`window.TwmjApp.startLocalP2P({ isHost: false, roomCode: 'MJ77', role: 'spectator' })`);
  await wait(500);
  const guest3 = await openTab(url + '?lang=en');
  watchErrors(guest3.client, 'p2p-guest3');
  await wait(500);
  await guest3.client.eval(`window.TwmjApp.startLocalP2P({ isHost: false, roomCode: 'MJ77', role: 'player' })`);
  await wait(500);
  const tableClients = [host, guest, guest2, guest3, spec].map(tab => tab.client);
  const tableStates = () => Promise.all(tableClients.map(client => client.eval('TwmjApp.getState()')));
  const lobby = await tableStates();
  assert.ok(lobby.every(s => s.phase === 'opening' && !s.opening && !s.handCount), 'No hands before the roll');
  await host.client.eval("document.getElementById('roomBegin').click()");
  await wait(220);
  const dealerIndex = lobby.findIndex(s => s.p2pRole !== 'spectator' && s.dealerSeat === s.p2pSeat);
  assert.ok(dealerIndex >= 0);
  for (const [i, client] of tableClients.entries()) {
    const rollControl = await client.eval(`(() => {
      const btn = document.getElementById('throwButton');
      const r = btn.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
      return {canRoll:!btn.hidden && hit === btn, hidden:btn.hidden, hit:hit?.outerHTML.slice(0,120),
        rect:r.toJSON(), viewport:[innerWidth,innerHeight], state:TwmjApp.getState()};
    })()`);
    assert.equal(rollControl.canRoll, i === dealerIndex, 'Only the dealer can roll ' + JSON.stringify(rollControl));
  }
  if (dealerIndex >= 0) await tableClients[dealerIndex].eval("document.getElementById('throwButton').click()");
  await wait(850);
  const rolling = await tableStates();
  assert.equal(rolling[0].opening?.dice.length, 3);
  for (const st of rolling) {
    assert.deepEqual(st.opening, rolling[0].opening);
    assert.equal(st.handCount, 0);
  }
  for (let i = 0; i < 55; i++) {
    if ((await tableStates()).every(s => s.phase === 'playing')) break;
    await wait(100);
  }
  const hSt = await host.client.eval(`window.TwmjApp.getState()`);
  const gSt = await guest.client.eval(`window.TwmjApp.getState()`);
  const g2St = await guest2.client.eval(`window.TwmjApp.getState()`);
  const spSt = await spec.client.eval(`window.TwmjApp.getState()`);
  assert.equal(hSt.room, 'MJ77');
  assert.equal(gSt.room, 'MJ77');
  for (const view of [gSt, g2St, spSt]) {
    assert.equal(view.dealerSeat, hSt.dealerSeat);
    assert.equal(view.currentTurn, hSt.dealerSeat, 'No solo timer may play into a waiting room');
    assert.equal(view.turnPhase, hSt.turnPhase);
  }
  const g3St = await guest3.client.eval('TwmjApp.getState()');
  const drawnSeats = [0, gSt.p2pSeat, g2St.p2pSeat, g3St.p2pSeat];
  assert.equal(new Set(drawnSeats).size, 4, 'Four distinct human seats');
  for (const st of [hSt,gSt,g2St,g3St,spSt]) {
    assert.deepEqual(st.opening,rolling[0].opening);
    assert.equal(st.phase,'playing');
  }
  for (const [i, seat] of drawnSeats.entries()) {
    const rank = (seat - hSt.opening.side + 4) % 4 + 1;
    const summary = await tableClients[i].eval("document.getElementById('openingInfo').title");
    assert.ok(summary.includes('S' + rank + ' F' + rank), summary);
    const marker = await tableClients[i].eval("document.querySelector('.seat-break:not([hidden])').id");
    assert.equal(marker, 'seat' + ((hSt.opening.side - seat + 4) % 4) + 'Break');
  }
  assert.equal(await spec.client.eval("document.querySelectorAll('.seat-break:not([hidden])').length"), 1);
  assert.doesNotMatch(await spec.client.eval("document.getElementById('windGuide').dataset.details"), /Seat/);
  assert.equal(g3St.ownValidTileCount,16 + Number(g3St.p2pSeat === hSt.dealerSeat));
  assert.equal(g3St.otherConcealedNonMaskedCount,0);
  assert.equal(g3St.wallArrayLen,0);
  assert.ok(drawnSeats.every(n => Number.isInteger(n) && n >= 0 && n < 4));
  assert.deepEqual(hSt.seatTypes, [0, 1, 2, 3].map(n => drawnSeats.includes(n) ? 'human' : 'ai'));
  assert.equal(gSt.ownValidTileCount, 16 + Number(gSt.p2pSeat === hSt.dealerSeat), 'Dealer receives the extra tile');
  assert.equal(g2St.ownValidTileCount, 16 + Number(g2St.p2pSeat === hSt.dealerSeat), 'Dealer receives the extra tile');
  assert.equal(gSt.otherConcealedNonMaskedCount, 0, 'Guest 1 must NEVER receive other players concealed tiles');
  assert.equal(g2St.otherConcealedNonMaskedCount, 0, 'Guest 2 must NEVER receive other players concealed tiles');
  assert.equal(gSt.wallArrayLen, 0, 'Guest 1 must NEVER receive wall tiles');
  assert.equal(g2St.wallArrayLen, 0, 'Guest 2 must NEVER receive wall tiles');
  assert.equal(spSt.p2pRole, 'spectator');
  assert.equal(spSt.ownValidTileCount, 0, 'Spectator must NEVER receive any concealed hand tiles');
  assert.equal(spSt.otherConcealedNonMaskedCount, 0, 'Spectator must NEVER receive other concealed tiles');
  assert.equal(spSt.wallArrayLen, 0, 'Spectator must NEVER receive wall tiles');

  // ---- 5b. Hash #room= auto-join check ----
  const roomJoinTab = await openTab(url + '?lang=zh-TW#room=AB99');
  watchErrors(roomJoinTab.client, 'room-hash');
  await wait(500);
  assert.equal(await roomJoinTab.client.eval(`window.TwmjApp.getState().room`), 'AB99', 'Hash #room= must auto-join room');
  roomJoinTab.client.close();

  // ---- 6. Standalone offline.html (file://) check ----
  const offUrl = 'file:///' + join(rootDir, 'offline.html').replaceAll('\\', '/');
  const off = await openTab(offUrl);
  watchErrors(off.client, 'offline');
  await wait(500);
  await loadDealerRecord(off.client);
  const offTiles = await off.client.eval(`document.querySelectorAll('#playerHand svg.mj-svg').length`);
  assert.equal(offTiles, 17, 'offline.html must render 17 playable SVG tiles via file://');

  assert.equal(errors.length, 0, 'Browser errors detected:\n' + errors.join('\n'));
  console.log(`PASS e2e-edge: desktop(1280x800)=0px (tableTop=${dInfo.tableTop}, topbarTop=${dInfo.topbarTop}, tableH=${dInfo.tableH}, tileW=${dInfo.tileW}), mobile(390x844)=${mobHandInfo.overflow}px (2-row 17 tiles, 4 tabs), seat=${dInfo.seat0Name}, evalBtn=OK, resultX=OK, qr=${qrCheck.w}x${qrCheck.h}, undo/redo/io=OK, liveness=OK, chaos-ls=OK, de/ar=OK, p2p-5tab-dice-privacy=OK, offline-file=OK, errors=0`);
  desk.client.close(); mob.client.close(); host.client.close(); guest.client.close(); guest2.client.close(); guest3.client.close(); spec.client.close(); off.client.close();
}
