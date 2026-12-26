# Taiwan 16-Tile Mahjong (`taiwan-mahjong`)

Flagship master template for the TaiOne Mahjong Web App family. Pure HTML/CSS/JS, zero external images or CDNs, virtual points only (no real-money gambling).

- **Live URL (after Pages publish)**: `https://peterkuo.github.io/taiwan-mahjong/`
- **Tile encoding**: `uid 0..143` (Characters `0..35`, Dots `36..71`, Bamboos `72..107`, Winds/Dragons `108..135`, 8 Flowers `136..143`); supports 144-tile (with flowers) and 136-tile (no flowers).
- **Rules**: Full Taiwan 16-tile Mahjong — winds/dealer/2N+1 streak, flower replacement from dead-wall tail, Iron 8-pair exhaustive draw (16 tiles left), Chi/Pong/Ming-Kong/An-Kong/Ka-Kong (Robbing the Kong), missed-win (`過水`) lock, 3-tai Concealed Self-Draw toggle, Pinghu vs Single Wait, Flowers/Flower Set/Eight Flowers, Flushes, Dragons/Winds, 3/4/5 Concealed Triplets, Tianhu/Dihu/Renhu, After-Kong/Last-Tile/Last-Discard, optional Ligu (7 pairs + triplet) & Migui (Ready declaration), Multiple Ron vs Cut-off.
- **Play modes**: Solo vs Lv.1–6 AI, Pass & Play (anti-peek curtain), Online P2P (257-bit SRA cryptographic wall with host-dealt shuffling, per-seat privacy masking, post-hand key verification, simultaneous claim arbitration, up to 8 read-only spectators), and 8 curated Discard/Wait/Defense puzzles (`#puzzle=<id>`).
- **Assist**: Real-time `◎ Eval` panel (exact shanten, ukeire draws, genbutsu/suji/kabe deal-in risk, push/fold advice) + 34-tile tracker matrix + Undo/Forward (`↶ Undo │ ↷ Forward`).
- **UI**: Pure embedded SVG tiles with corner numeric/letter index toggle (`1m`/`1p`/`1s`/`E`/`C`/`F1`), 4 eye-care felt themes, desktop dual-pane (`1280×800`), mobile 4-tab full-viewport (`390×844`) with 2-row hand & two-tap discard highlighting matching river tiles, 18 locales (incl. RTL Arabic), `#ioDialog` export/download/paste restore, QR share SVG, and standalone `offline.html`.

## Install as App
- **iPhone / iPad (Safari)**: Tap Share → Add to Home Screen → Add.
- **Android (Chrome)**: Open ⋮ menu → Install or Add to Home screen.

## Local Preview & Verification
```powershell
node tools/prepare-preview.mjs
node tools/preview.mjs
node --test tools/verify.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 16
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node tools/test-e2e-edge.mjs
```

MIT License © 2026 TaiOne.
