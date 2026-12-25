# Taiwan 16-Tile Mahjong (`taiwan-mahjong`) 專案規範

本專案為**麻將類遊戲家族首款完整功能母版**，遵循：
- [webapp-kit 共用規範](../webapp-kit/AGENTS.md)
- [麻將類遊戲共通規範](../webapp-kit/docs/MAHJONG-GAME-SPEC.md)
- [麻將類共享知識庫](../webapp-kit/docs/KNOWLEDGE-MAHJONG.md)

## 專案定位與專屬設定
- 專案路徑：`C:\projects\webApp\taiwan-mahjong`（獨立 Git 儲存庫，預設分支 `main`）
- 公開網址：`https://peterkuo.github.io/taiwan-mahjong/`
- 定位：純休閒免費娛樂（零真錢、零儲值、零賭博導流），純虛擬底台點數計分。
- 視覺與裝置：桌機 `1280×800` 單頁雙欄；手機 `390×844` 滿版牌桌搭底部 4 輕分頁（`牌桌 / 記牌 / 紀錄 / 評估`），16～17 張手牌自動雙排大張好點、兩段式點選防誤觸（高亮四家牌河同牌），0px 水平溢出；100% 純內嵌 SVG 麻將牌面（附角落數字／英文索引開關），零外部圖片/CDN。
- 共享模組（供後續 `riichi-mahjong`、`sichuan-mahjong`、`hongkong-mahjong`、`mcr-mahjong` 複用）：
  - `mahjong-tiles.js`（標準 144 張 `uid: 0..143` 編碼＋純 SVG 立體牌面／八花／索引切換）
  - `mental-poker.js`（257-bit SRA 可交換加密，支援 108/136/144 張頭端摸牌／尾端補花補槓／公開翻牌／搶牌承諾雜湊）
  - `p2p-net.js`（零 CDN 原生 WebRTC / PeerJS Cloud WebSocket 信令 ＋ 同瀏覽器 `BroadcastChannel`，重放與亂序防護；排除於 `offline.html`）
  - `qr.js`（純 JS ISO/IEC 18004 QR 編碼器）
- 專案例外：`offline.html` 保留 R042 `moreAppsLink`（`https://peterkuo.github.io/webApps/`）與意見許願箱連結（`https://peterkuo.github.io/webApps/feedback/?app=taiwan-mahjong...`），僅於使用者主動點擊另開分頁時連線；`p2p-net.js` 僅於連網版載入。

## 常用指令
```powershell
# 建置離線單檔與預覽
node tools/prepare-preview.mjs
node tools/preview.mjs

# 靜態檢查與全部 6 道品質驗收
node ..\webapp-kit\tools\stability-lint.mjs taiwan-mahjong
node --test tools/verify.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 16
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node tools/test-e2e-edge.mjs

# 發布（確認授權後）
node ../webapp-kit/tools/publish-app.mjs taiwan-mahjong --publish
```
