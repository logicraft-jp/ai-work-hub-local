# アセットと外観

現行外観の正本は src/app.css、構造は src/index.html。外部デザイン資料は未確認。

| 項目 | 現行値と根拠 |
| --- | --- |
| 基本文字 | 14px / 1.6、Hiragino Sans と sans-serif。`src/app.css:4` |
| 文字色 | #20263a。`src/app.css:8` |
| 線・補助文字 | --line #e2e6ef、--muted #656e84。`src/app.css:9` |
| 強調色 | --accent #4453b3、--tint #ebefff。`src/app.css:11` |
| メイン構成 | サイドバー・一覧・詳細の grid。`src/app.css:45` |
| ウィンドウ | 初期1280×800、最小480×550。`src/main.cjs:48` |

UI アイコンは lucide-static を参照する（`src/ui.js:10`）。アプリアイコンはビルド時に生成する（`scripts/build.sh:22`）。UI 変更は通常幅と最小幅で文字の重なり、操作要素、dialog、状態表示を画像または実画面で確認する。
