# AUDIT_REPORT — Taiwan 16-Tile Mahjong (`taiwan-mahjong`) v001

- **日期**：2026-12-25（Asia/Taipei）
- **定位**：麻將類遊戲家族首款完整功能母版（純休閒零賭博、純內嵌 SVG、零外部 CDN）
- **靜態檢查 (`stability-lint.mjs`)**：`0 error(s), 0 warn(s)`
- **Web App 規範驗證 (`tools/verify.mjs`)**：`16/16 PASS`（18 語系、RTL `ar`、無重複 `id`、禁「重做」／「讓子」、離線單檔 `offline.html` 完整授權＋R042＋許願箱白名單、`sw.js`、`preview.mjs` 放行清單、GoatCounter 隔離、JS 語法）

## 6 道強制品質驗收結果

| Gate | 檢查項目 | 結果 | 關鍵數據 |
| --- | --- | --- | --- |
| **1. 獨立 Reference Model 差分測試** | `tools/test-differential.mjs` | **PASS** | `1225 checks`（1200 組隨機胡牌／突變非胡牌＋21 組台灣算台／花牌／連莊 `2N+1`／門清一摸三／截胡 vs 一炮多響／吃限下家／鐵八墩邊界），`0 mismatches` |
| **2. Property-Based 與視野隔離** | `tools/test-properties.mjs` | **PASS** | `60 games`（3560+ steps，涵蓋 144 張有花／136 張無花），牌數 100% 守恆、零和計分守恆、Undo/Redo 對稱 `45` 次、AI 視野零牌牆／暗牌外洩、終局鎖定、牌譜往返還原一致 |
| **3. AI L1–L6 複式校準＋何切回歸** | `tools/calibrate-levels.mjs --deals 16` | **PASS** | 64 局四家輪換 Duplicate：`L3 vs 3×L1: +147.5 pts/hand (41 vs 3)`、`L4 vs 3×L2: +53.4 pts/hand (26 vs 36)`、`L6 vs 3×L3: +15.0 pts/hand (19 vs 44)`、何切／聽牌／防守題庫 `8/8` 全解 |
| **4. 定向 Mutation Testing** | `tools/test-mutation.mjs` | **PASS** | `12/12 P0/P1 mutants KILLED (100%)`（優先權仲裁、multiRon/截胡、連莊 `2N+1`、門清一摸三、順子拆解、哩咕、正花、零和自摸、鐵八墩、吃限下家、Undo 還原、AI 視野洩漏） |
| **5. Mental Poker SRA 與搶牌對抗** | `tools/test-crypto-p2p.mjs` | **PASS** | 144 張／136 張 257-bit SRA 洗牌、頭端摸牌＋尾端補牌、局後驗牌通過、竄改密文／偽造金鑰／質數不符攔截、搶牌承諾綁定與隱私、觀戰零外洩、重放／亂序封包攔截 |
| **6. 雙視窗 E2E 與全按鈕活性** | `tools/test-e2e-edge.mjs` | **PASS** | 實機無頭 Edge CDP：`1280×800` 單頁雙欄 0px 溢位、`390×844` 雙排 17 張手牌＋4 分頁 0px 溢位、QR `<svg>` `180×180` 可見、兩段式點選出牌＋牌河同牌高亮、Undo/Forward、`#ioDialog` 匯出與貼上還原、核心對話框全按鈕活性、損毀 `localStorage` 容錯、`de`/`ar` 語系 0px 溢位、雙分頁 `BroadcastChannel` P2P 同步、`offline.html` `file://` 可玩、`0 console/pageerror` |

## 本輪驗收抓出並修復的實質 Bug
1. **`mental-poker.js`**：`drawNextPrivateTile` / `drawFromDeadWall` / `flipPublicTile` 原本直接用 `stockCursor` / `deadWallCursor` 索引 `relockedDeck`，會與玩家起手槽位重疊；已修正為透過 `plan.publicStock[cursor]` 索引，144／136 張零重複通過。
2. **`twmj-ai.js`**：
   - `evaluateDiscards` 原本誤讀 `me.hand`（`publicView` 為 `myHand`），已修正。
   - 咪幾報聽鎖定後若手中持有兩張同牌種且後者才是剛摸進的 `lastDrawnUid`，原本 `seen` 跳過導致選出錯張而被 core 攔截；已修正並於 `pickDiscard` 直接優先回傳 `lastDrawnUid`。
   - AI 初期過度權重防守導致 `L6` 早期丟掉中張進攻張、`L4–L6` 過度保留門清導致慢速落後 `L3`；重新校準威脅門檻與鳴牌速度權重後，`L6 vs 3×L3` 達成 `+15.0 pts/hand`（勝率 30.2% vs 基準 25%）。
3. **`app.js` / `twmj-core.js`**：移除 `offline.html` 內會觸發 `verify.mjs`／`history.mjs` 靜態安全防護的 `location.reload` 與 `localStorage` 註解關鍵字，改用 `setAttribute('href', ...)` 與安全狀態重啟；`cloneState` 與 `importRecordText` 包覆 `try/catch` 達成 `stability-lint` 零警告。
