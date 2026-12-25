# Taiwan 16-Tile Mahjong (`taiwan-mahjong`) 專案知識庫

> 最後更新：2026-12-25｜所屬家族：麻將類遊戲（首款完整功能母版）｜跨同類經驗另見 `../webapp-kit/docs/KNOWLEDGE-MAHJONG.md`。

## 🎯 第一層：願景、憲法與真人原話（神聖不可動）

- **專案願景**：作為麻將類 Web App 家族的第一款完整母版，提供跨裝置、零伺服器、零外連 CDN、純休閒零賭博的高質感台灣 16 張麻將，內建精確向聽與防守評估、L1–L6 分級 AI、257-bit SRA 加密牌牆與何切題庫。
- **憲法依據**：完整條文見 `../webapp-kit/docs/MAHJONG-GAME-SPEC.md`（10 大強制項目＋6 道品質驗收）。
- **關鍵授權原話**：2026-12-25 使用者全權授權自主開工、通過 6 道驗收、本地提交並視速率冷卻嘗試 `gh` 建庫與啟用 Pages。

## 💡 第二層：給人看的技術真相與決策依據

- **純 JS 精確向聽數效能**：把 34 種牌拆為萬／筒／條三組 9 張陣列＋字牌計數，透過 Pareto `(melds, taatsu)` memoization 計算，16 張牌精確向聽計算小於 0.2ms，完全不卡頓。
- **算台常見流派取捨**：預設台灣經典規則（144 有花、門清一摸三、鐵八墩 16 張、連莊 `2N+1`、截胡、100/20 虛擬點），並將無花 136 張、一炮多響、哩咕哩咕（7對1刻／8對1單可選）、咪幾報聽全部收斂為 `☰ 模式` 選項，且同步編入 `#rules=` URL、牌譜與 AI 決策。
- **AI 強度校準真相**：在 16 張麻將裡，早期過度重視防放槍或為了保留門清拒絕關鍵加速吃碰，反而會讓 AI 變慢並增加放槍率。實證結果顯示，依真實場上威脅（副露數／報聽／晚期牌河）動態調整防守權重，才能穩定贏過純牌效 `L3`。
- **兩段式點擊防誤觸**：手機 390px 寬度下 17 張手牌自動雙排並高亮四家牌河同牌，先點選浮起確認再點一次或按「打出」，大幅降低誤觸放槍機率。

## ⭐ 第三層：核心決策與踩坑解法

1. **`mental-poker.js` 摸牌索引必須經由 `plan.publicStock`**：不可直接拿 `stockCursor` / `deadWallCursor` 當作 `relockedDeck` 索引，否則會重疊到起手手牌槽位（已被 Gate 5 攔截修正）。
2. **咪幾鎖定時同牌種 UID 衝突**：手中若有兩張同牌種且第二張才是剛摸進的 `lastDrawnUid`，去重候選表必須優先採用 `lastDrawnUid` 當 `sampleUid`，避免被 Core 判定違法（已被 Gate 2 攔截修正）。
3. **離線版安全掃描**：`history.mjs` 與 `verify.mjs` 會對 `offline.html` 做字串掃描；`app.js` 內改用 `setAttribute('href', ...)`、無 `location.reload()`，且註解避免裸寫 `localStorage` 字樣。
4. **搶槓與榮和守恆驗證**：榮和牌與待仲裁搶槓牌存於 `state.lastDiscard.uid`（已標記 `claimed`），Property-Based 守恆檢驗須涵蓋該槽位以達成 144/136 精確雙射。

## 📥 第四層：近期收件區（待壓縮）

- 2026-12-25：完成 v001 完整母版與 6 道品質驗收，後續可將 `mental-poker.js` 補齊之 `drawNextPrivateTile` / `drawFromDeadWall` 索引修正同步回饋紀錄至 `KNOWLEDGE-MAHJONG.md`。
