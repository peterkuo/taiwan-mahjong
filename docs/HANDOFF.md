# 專案交接 (`taiwan-mahjong`)

## 目標與使用情境
獨立靜態 Web App「台灣 16 張麻將 (`taiwan-mahjong`)」，為麻將類遊戲家族首款完整功能母版。支援桌機單頁雙欄、手機 `390×844` 滿版牌桌搭底部 4 輕分頁（`牌桌 / 記牌 / 紀錄 / 評估`），純休閒零賭博、純內嵌 SVG 牌面與零外部 CDN。

## 使用者已確認的偏好、專案例外及原因
- 使用者全權授權自主完成母版實作、通過 6 道品質驗收、完成本地 `git commit`，並視 GitHub `createRepository` 速率冷卻狀態嘗試 `gh` 建庫與啟用 GitHub Pages。
- 專案例外：`offline.html` 保留 R042 `moreAppsLink`（`https://peterkuo.github.io/webApps/`）與意見許願箱連結（`https://peterkuo.github.io/webApps/feedback/?app=taiwan-mahjong...`）；`p2p-net.js` 僅於連網版載入，離線單檔停用線上房。

## 檔案分工、資料保存、版本與快取機制
- `mahjong-tiles.js`：標準 144 張 `uid: 0..143` 編碼＋純 SVG 牌面（附角落索引開關）
- `mental-poker.js`：257-bit SRA 加密牌牆（支援 108/136/144 張頭尾摸牌與搶牌承諾雜湊）
- `p2p-net.js`：零 CDN WebRTC / BroadcastChannel P2P 通道（重放與亂序防護）
- `twmj-core.js`：完整台灣 16 張規則引擎、5 搭 1 眼＋哩咕拆解、算台、搶牌仲裁、Undo/Forward、牌譜 `#ioDialog`、8 題何切／聽牌／防守題庫
- `twmj-ai.js`：視野隔離 `makePublicView`、精確向聽與進張、現物／筋牌／壁牌風險評估、L1–L6 AI 與 `◎ 評估`
- `app.js` / `style.css` / `index.html` / `locales.js`：18 語系（含 RTL `ar`）、4 套護眼桌布、兩段式點選防誤觸、手機雙排 16–17 張手牌
- 本機儲存鍵：`taiwan-mahjong:state:v1`（帶 `schemaVersion: 1`，單／多人戰績分離）
- 版號：`v010`（`version.js`）
- `sw.js` 離線快取所有本機資源（不含 `history/`）

## 單檔離線版產生與驗收、授權和素材來源
- 以 `node tools/offline.mjs` 產生 `offline.html`（內嵌完整 MIT 授權與所有離線腳本，排除 `site.js`、`download.js`、`versions.js`、`p2p-net.js`）。
- 全站 SVG 牌面與 `icons/app-{180,192,512}.png` 皆由純程式碼產生，MIT License © 2026 TaiOne。

## 本機預覽、測試、建置及發布指令
```powershell
node tools/prepare-preview.mjs
node tools/preview.mjs
node ..\webapp-kit\tools\stability-lint.mjs taiwan-mahjong
node --test tools/verify.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 16
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node tools/test-e2e-edge.mjs
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 狀態：**已建立並推送 GitHub，已啟用 GitHub Pages**（`2026-12-25`）。
- 儲存庫：`https://github.com/peterkuo/taiwan-mahjong`（`public`）
- 分支：`main`（Pages 來源：`main` 根目錄 `/`、`https_enforced: true`）
- 正式網址：`https://peterkuo.github.io/taiwan-mahjong/`
- 首次提交：`25259a5`（`feat: initial Taiwan 16-Tile Mahjong master template (v001)`）

## 已測項目與結果、實機待測項目
- 已測並全數通過：`verify.mjs`（16/16）、`stability-smoke`（8/8）、6 道品質驗收與千局壓測全數 PASS（詳見 [AUDIT_REPORT.md](../AUDIT_REPORT.md)）。
- 2026-12-27 `v006` Wave 1 麻將母版新規與共通規範對齊：
  - **`R163` 綠氈校準護眼主題**：於「？」外觀偏好新增背景與功能區護眼配色（6 組色票圓點：暖米白／柔暖羊皮紙／森霧淺綠／霧石淺灰／松林深墨／胡桃暗木＋自訂 `<input type="color">`，依相對亮度自動推導表層與對比度 ≥ 7:1 之文字），獨立於既有桌布／角落索引／出牌節奏、即時生效、持久化至 `taiwan-mahjong:state:v1`、18 語系完整；深色模式下右側 34 張記牌矩陣（`.tm-cell*`）、評估表（`.top-pick`、`.risk-pill*`）、`.status-pill.on`、`.result-crypto` 與 `.app-toast` 全面 token 化，牌桌麻將 SVG 維持獨立高對比象牙卡面。
  - **`P2P 連線` 入口收斂至 `☰ 模式`「連線大廳」**：單機首屏維持純淨無連線按鈕，`#p2pLobbyBox` 補上「連線大廳」標題與 `#p2pInviteBtn` 一鍵邀請 / QR 按鈕，保留完整 257-bit SRA 加密牌牆與局後驗牌；移除 `#modeDialog` 重複 Appearance 區塊（R141），將 `<select id="language">` 從 `<header>` 移入「？」外觀偏好以消除 `header-language-select` 警告。
  - **共通規範對齊（`R105` / `R110` / `R115` / `R154` / `R157` / `R161`）**：`[hidden] !important` 限縮 `@media screen` 相容列印顯露、`#appToast` 補預設 `display: none` 並錨定頂部安全區、`.room-input` 加 `flex-shrink: 0; max-width: 100%;`、`.share-url` 補 `min-width: 0`、`version.js` 進位 `v006`（同步 `index.html` 靜態字面、`#feedbackLink` 與 `offline.html`）、`tools/test-e2e-edge.mjs` 補 CDP `setDownloadBehavior: deny` 與 R163／連線大廳實機斷言。
  - **驗證結果**：`verify.mjs`（16/16）、`stability-smoke`（8/8）、`state-test.mjs`（1000 games, 0 errors）、`test-differential.mjs`（1225 checks）、`test-properties.mjs`（60 games, 3560 steps）、`test-crypto-p2p.mjs`、`test-mutation.mjs`（12/12 KILLED）、`test-e2e-edge.mjs`（經 `concurrency-gate.mjs`，`errors=0`）全數 PASS。`stability-lint` 僅餘 2 項已確認之探針誤報（未為了迎合誤報破壞道地術語或正常樣式）：`zh-TW.tai_lianzhuang`「連 {n} 拉 {n}」（已立案 **`R167`**，id: 2963）與 `.tile-btn` 跨選擇器 `css-flex-column-basis`（已立案 **`R166`**，id: 2962）。
- 2026-12-26 七點式靜態邏輯／狀態機審查＋千局無頭壓測（`tools/state-test.mjs`）：
  - 最小局部修復 9 處（`twmj-core.js`、`app.js`、`p2p-net.js`）：核心 `seq`／`controllerEpoch`／`processedReqIds` 冪等與亂序防護、`submitClaimDeclaration` 重複宣告鎖、`applySelfAction` 咪幾暗槓／加槓防禦、`exportRecordText`/`importRecordText` 往返欄位對稱、`makeSanitizedSnapshotForSeat` 五項側通道遮蔽（`seed`、根層 `lastDrawnUid`、他家暗槓、摸牌／暗槓 `log`、他家 `pendingClaims`/`claimDeclarations`）、`scheduleAiIfNeeded` 二次狀態／epoch 檢查與 `claim` 迴圈提前 `break`、移除 `state._scoreCommitted` 改用模組層 `lastCommittedScoreKey`、集中式 `cleanup()` 與退出 P2P 重置 `seatTypes`/`p2pPeers`、真人動作 `actionPending` 連點鎖與例外保護、`ioImportBtn` 匯入後補排程 AI、`p2p-net.js` `close()` 清除 `seenMsgIds`/`lastSeqByPeer`。
  - 驗證結果：`node tools/state-test.mjs` → `PASS: [taiwan-mahjong] 1000 games, 0 errors`（Node v24 `--expose-gc` 實測 Heap `11.4 -> 12.2MB`，淨增 `+0.8MB`，400→1000 局 `0.0MB`）；`offline.mjs` 重建；`verify.mjs`（16/16）、`stability-lint`（0 error / 0 warn）、`test-properties.mjs`（60 局）、`test-differential.mjs`（1225 checks）、`test-crypto-p2p.mjs`、`test-mutation.mjs`（12/12 KILLED）、`test-e2e-edge.mjs`（4 分頁 P2P + 離線檔 `errors=0`）全數 PASS。
  - `[KNOWN_BUGS_CANDIDATE] [資訊隔離側通道與批次 AI 搶牌崩潰] 逐席過濾快照易漏刪根層 lastDrawnUid、事件 log（摸牌/暗槓）與他家 pendingClaims/claimDeclarations，且多 AI 搶牌迴圈若前家胡牌轉 ended 未 break 會拋例外 -> sanitizeStateForPlayer 必同步遮蔽根層暫存、暗槓/摸牌 log 與他家待搶牌欄位，AI 搶牌迴圈每步須檢查 phase/turnPhase 並帶 controllerEpoch，退出 P2P 必集中 cleanup() 並重置 seatTypes。`
- 2026-12-26 依 `docs/REVIEW.md` 完成 `v002` 實戰互動與 P2P 接線修繕（Top 3 與關鍵 Bug）：
  - **覆盤 ⇄ 結算／下一局雙向流**：`#roundResult` 按下 `復盤` 後於牌桌浮出 `#reviewBar`（`查看結算 ｜ 下一局`），保留連莊／風圈／累計積分；不再被迫按 `↺ 新一局` 洗白進度。
  - **防誤觸與手機 44px 熱區（R099 / R100）**：對局進行中點擊 `#newRoundBtn` / `#mNewBtn` 改為彈出 `#confirmNewDialog` 二次確認；手機版 `.mq-btn`、`.act-btn`、`.tab-btn`、`.claim-btn` 全數拉高至 `min-height: 44px`；拉高 `.table-felt .act-btn.primary` 暖金／深綠高對比主強調色；補齊桌面鍵盤流（`←/→` 選牌、`Enter/Space` 出牌、`Ctrl+Z/Y` 悔棋前進）與多組暗槓／加槓選擇器。
  - **題庫升格與減法瘦身**：`☰ 模式` 新增第四主頁籤「殘局練習」直達 8 題何切／聽牌／防守題庫；修正題庫答錯後鎖定原題重試（不再讓 AI 繼續把題目打成普通牌局），於橫幅補上「下一題」；移除與 `◎ 評估` 重疊的手牌區 `#hintBtn` / `#clearSelBtn`，非 AI 模式隱藏頂列難度選單，並將規則標籤／累計戰績／連線方式改為自然中文。
  - **P2P 接線補齊與文案對齊**：`init()` 接通分享網址 `#room=` 自動進房；補上 P2P 遠端悔棋請求／同意制（`undo_request` / `undo_response`）與自摸／槓（`action_self`）同步；將 SRA 文案誠實對齊為「房主洗牌、逐席視野隔離＋局後公開金鑰驗牌」。
  - 驗證結果：`offline.mjs` 重建、`verify.mjs`（16/16）、`stability-lint`（0 error / 0 warn）、`stability-smoke`（5/5）、`test-properties.mjs`、`test-crypto-p2p.mjs`、`test-e2e-edge.mjs`（含新局防誤觸、模式題庫、題庫重試鎖、手機 44px 熱區、`#room=` 自動進房）全數 PASS。
- 2026-12-27 UI/Layout 規範對齊（依 `POKER-GAME-SPEC.md` / `MAHJONG-GAME-SPEC.md`）：
  - **桌機 `>= 960px` 左側 100% 全滿屏大牌桌**：以 CSS Grid ＋ `.workspace { display: contents }` 將 `.topbar` 收進右側欄（`308px–344px`）最上方（零重複 DOM id、不影響手機頂列），左側牌桌頂底滿屏（`1280×800` 下 `tableTop=10, topbarTop=10, tableH=782`），自適應放大桌機手牌／牌河／副露／羅盤尺寸（手牌寬 `tileW=53px`），手機 `390×844` 維持 0px 溢出與兩排 17 張手牌。
  - **四家門風方位標示一致性與錯位修正**：修正原 `solo` 模式座位名稱錯位（原 `seat 1..3` 標為西/對家/東且 `seat 0` 僅寫「你」），改依 `sw = (seat - state.dealerSeat + 4) % 4` 統一於牌桌座位、計分板、牌譜紀錄、結算明細與 `river` `aria-label` 顯示門風與玩家標記（如 `東家（你）`、`南家`、`西家`、`北家`，並隨換莊動態輪轉，18 語系同步補齊 `south` / `compass*` / `seatYouFmt` / `seatCompassNumFmt`）。
  - **消滅偽按鈕與結算 `×` 關閉鍵**：將 `#evalStatusTag` 狀態膠囊由 `<span>` 改為真正可點擊切換的 `<button>`（同步更新 `aria-pressed` 與鎖定停用狀態）；於 `#roundResult .result-card` 補上右上角 `#resultDismissBtn`（`×`，支援 RTL 與多語 `aria-label`），點擊可關閉彈窗並顯示 `#reviewBar` 檢視殘餘牌面；`.mj-svg` 與 `.risk-dot` 補上 `pointer-events: none`。
  - **E2E 與錯誤可視化**：`tools/test-e2e-edge.mjs` 補上 `catch` 避免 `finally` 吞掉斷言錯誤，並新增桌機滿屏頂部對齊、手牌與 `×` 鍵 `elementFromPoint` hit-test、門風方位與換莊旋轉、`#evalStatusTag` 可點切換、結算彈窗 `×` 關閉與手機 `seat0Name` 零截字斷言。
  - 驗證結果：`offline.mjs` 重建、`verify.mjs`（16/16）、`stability-lint`（0 error / 0 warn）、`test-e2e-edge.mjs`（`desktop(1280x800)=0px, tableH=782, tileW=53, mobile(390x844)=0px, evalBtn=OK, resultX=OK, errors=0`）全數 PASS。
- 實機待測項目：iPhone Safari / Android Chrome 真機加入主畫面、雙指縮放與長局舒適度、跨網路真實 WebRTC 連線（PeerJS 雲端信令）。

## 已知限制與下一步
- 線上 P2P 跨裝置目前依賴 PeerJS 免費公共信令伺服器（WebRTC DataChannel 本身零伺服器）；離線版停用線上對戰。
- 後續若需納入 `webApps` 公開清單，待正式推上 GitHub Pages 後執行 `publish-app.mjs taiwan-mahjong --publish --queue` 投遞。
- 麻將家族下一款建議：`riichi-mahjong`（立直麻將）或 `sichuan-mahjong`（血戰到底），可直接複用 `mahjong-tiles.js`、`mental-poker.js`、`p2p-net.js`、`qr.js`。

## v007 回歸檢查

支援分開設定底分與每台點數。保留快速組合，新增放銃、自摸及莊家試算，開房採本桌設定，舊牌譜仍依原分值結算。桌心與剩牌旁依莊位顯示風局，連莊不進位。點桌規查看常見台數與計分。

## v008 回歸檢查

抽位定莊、擲骰開門與四張輪取。風局、開門牆與計台說明可在桌面查閱，連線同步並保留於牌譜。

## v009 回歸檢查

單人新場由四家等機率抽莊。新場和續局分流，連莊、輪莊、牌譜與指定題目依原局面。驗收需涵蓋玩家及 AI 起莊，固定手牌測試另載指定牌譜。進入連線房前取消單人 AI 計時器，防止舊桌回呼修改新桌。

## 2026-12-29 · wave1 TAIWAN-MAHJONG-P1-001

單人前進至歷史末端才交回既有 scheduleAiIfNeeded 判斷下一手。保留中途回看，不改叫牌、出牌、棋力、同機或連線規則。 Chrome 桌機及手機尺寸離線檔、專案測試 16 項通過，靜態檢查無新增錯誤或警告。v010 僅本機預覽，未提交、未發布。

## T5 靜態回測 · v010

已處理 clipboard-missing-execcommand、css-grid-unbounded-single-col、moreapps-id-nonstandard、multi-dialog-help-order。Chrome 網頁與離線版、專案測試 16 項及 strict 通過。沿用本機候選，未提交、未發布。

## 2026-12-30 · v010 擲骰、開門與花牌胡牌

- v010 已獲本次 Git 和 GitHub 發布授權，包含先前已測的本機候選修改。沿用 main 根目錄 Pages，Actions 維持暫停。其他四款獨立處理。共用驗收提案 R260（#3333）待審。
- 每手先進入 `opening` 等待莊家擲骰。真人手動，AI 自動。三骰、點數逐席亮起、門風正花及四張輪取共約 4.3 秒。單機可直接跳過，連線略過僅跳過本機動畫，等房主同步發牌。房主核對該手及擲骰者，開門完成前不發送手牌。連莊重新擲，牌譜和題庫不重擲。
- 先前交接以莊家為東的描述已由本次定案取代。用開門牆定東，座位逆時針，右手邊為下家。東春梅、南夏蘭、西秋竹、北冬菊。圈風與莊家分開。缺開門資料沿用原有相對位置。
- 七搶一不分先後，一花者獨付。八仙過海其餘三家各付。兩者不需手牌成胡，每位付款者固定付底加八台，莊家連莊與輪莊正常處理。
- 驗收指令另加 `node --test tools/opening-flowers.test.mjs tools/points.test.mjs`。涵蓋兩種順序、開局、摸牌、連補與暗槓、六加二、牌張和點數守恆、跨牆、門風正花與莊家實際自摸結算。六道驗收及一千局狀態測試通過。Chrome 桌機與手機尺寸、離線單檔、同瀏覽器四人加觀戰通過。未測實體手機及跨裝置 WebRTC。

## 2026-12-30 · v011 台灣正花

- 本版取代 v010 西、北正花對應。東春梅、南夏蘭、西秋菊、北冬竹，單張正花一台。花槓、七搶一、八仙過海與開門方向不變。保留舊牌譜花牌 UID，牌面數字、英文索引及開門提示一併更新。
- 已重建 offline.html。Actions 維持暫停。27 項測試及六道驗收通過，包含四門風逐張正花、實際自摸結算、桌機及手機尺寸、同機四人加觀戰和離線檔。

## 2026-12-30 · v011 牌桌局況

- 牌桌上方常駐完整風局、從玩家看出去的開門箭頭、圈風和門風加台。相同時合併顯示兩台，點整列可看條件與正花。觀戰只列圈風，無擲骰紀錄時標示開門未知。次列顯示點數與實際起牌墩。紀錄中的發牌事件也依風局顯示。
- 本次 Git 與 GitHub 發布範圍為台灣麻將 v011，包含正花與局況列，保留 v010 歷史版。Actions 維持暫停。已重建離線檔，27 項測試、六道驗收和 stability-lint 通過。Chrome 桌機、手機尺寸和離線檔驗證四種開門方向、雙風、北風三局連莊與 18 點跨牆。同瀏覽器四人加觀戰驗證各自方位。未測實機與跨裝置 WebRTC。

## 2026-12-30 · v012 暗槓驗牌

- 牌桌與動作提示一律蓋住暗槓四張，紀錄只寫暗槓。胡牌或流局後，桌面與驗牌畫面都亮四張，紀錄可顯示牌名。明槓及加槓照常公開。有暗槓時到本手結束前暫停匯出完整牌譜，仍可匯入。
- 本次授權提交 v012 至 main 並發布至 https://peterkuo.github.io/taiwan-mahjong/ ，封存 v011，Actions 維持暫停。桌機、手機尺寸、離線版與同瀏覽器四人加觀戰通過。未測實體手機或跨裝置 WebRTC。

## 2026-12-30 · v013 手機搶牌

- 真人回報小螢幕的搶牌按鈕被牌遮擋。限制牌河繪製範圍、獨立保留動作列與至少 44px 觸控區；短螢幕搶牌時暫收次要操作，短橫向手牌分區顯示。未改牌例、AI 或搶牌仲裁。
- 已重建離線檔。本機 Chrome 觸控模擬驗證吃與二次選組、碰、過，核對副露、輪到自己和兩段出牌。網頁 320×568、360×640、375×667、390×844、568×320、844×390、1280×800；離線檔 360×640、844×390。未測實體手機及跨機連線。本次授權提交 v013 至 main 並發布至 https://peterkuo.github.io/taiwan-mahjong/ ，封存 v012。自訂 Actions 維持暫停。

## 2026-12-30 · v014 牌桌空間與出牌操作

- 臺灣十六張取消獨立局況列。左上在原資訊列顯示「東風二」等局名，點按可查原本的風牌與計台明細。依 opening.side 在對應座位標示「開門」。舊牌譜不補猜。手機窄版將骰點和起牌位置收進明細，保留 1m 切換。
- 移除「打出」按鈕。第一次選取，第二次點相同實體牌才打出。點別張只改選，保留原有鍵盤確認、自摸、槓、報聽與搶牌操作。
- 牌河按實際寬高和四家張數等比縮放，四家同尺寸，不設牌河捲軸。矮畫面對家手牌用張數表示，短橫向擲骰時避免評估按鈕蓋住擲骰鈕。匯入後清除上一手暫留的出牌提示。
- 本次授權提交 v014 至 main 並發布至 https://peterkuo.github.io/taiwan-mahjong/ ，封存 v013。自訂 Actions 維持暫停。離線版已重建。Chrome 觸控模擬使用 node tools/test-e2e-edge.mjs --rivers（網頁 1280×720、1280×800、390×844、360×640、320×568、844×390、568×320，單檔 320×568、844×390）。每家 11 和 17 張棄牌皆未溢出，短橫向 568×320 每家 17 張時約 10px 寬。未測實機及跨裝置 WebRTC。

## 2026-12-30 · v015 最新出牌置頂

- 出牌時收起前一次副露的放大提示及發光效果，保留已副露的牌組。放大出牌和牌河最新未被取走的牌均優先於副露提示，搶牌按鈕仍能操作。未改玩法及計分。
- 重建離線檔。驗收涵蓋 Chrome 模擬觸控，吃（兩種選組）和碰後立即點同張牌兩次，檢查牌面九點、舊提示、實際副露及按鈕。未測實體手機。本次授權提交 v015 至 main 並發布至 https://peterkuo.github.io/taiwan-mahjong/ ，封存 v014。自訂 Actions 維持暫停。

## 2026-12-31 · v016 結算顯示胡牌與來源

- 結算上方放大實際胡牌，區分自摸、放槍、搶槓及一炮多響。攤牌時把該張牌移到手牌末端加金框，紀錄同步補牌名與來源。七搶一顯示花牌來源，八仙過海標示最後一張花。
- 已重建離線單檔，靜態檢查、單元測試與 --wins 測試通過。Chrome 模擬網頁 1280×800、390×844、320×568 和離線版 390×844。使用合成結算牌譜驗證顯示，未測實體手機。一般瀏覽器回歸測試通過，未修改計分或牌例。本次授權提交 v016 至 main 並發布至 https://peterkuo.github.io/taiwan-mahjong/ ，封存 v015。自訂 Actions 維持暫停。
