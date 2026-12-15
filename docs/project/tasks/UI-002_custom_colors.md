# UI-002 RGB・HEX でプロジェクト色を指定する

Status: Done

Priority: P1

Area: renderer

Phase: 個別改善

Epic: UI

Owner: Codex

## Goal
カラーピッカー、RGB、HEX でプロジェクトの色を選べるようにする。

## Spec Links
[画面仕様](../../design/04_screen_specifications.md)・[外観](../../design/13_assets_and_design_tokens.md)

## Test Result Links
not applicable（新規要望）

## Design Source
LOCAL-001・003・005。変更前の src/ui.js:78,122 の8色選択と src/app.css:1148 の丸印を踏襲。既存のメモダイアログと同じ配色、余白で編集する。

## Dependencies
UI-001

## Scope
renderer、表示設定、画面試験、使い方。

## Out of Scope
DB・IPC・収集設定の変更。

## Acceptance Criteria
- [x] 色見本・RGB・HEX の連動、プレビュー、入力拒否、取消、保存と再起動、既存色との互換を確認する。

## Verification
- [x] 匿名環境で npm test、npm run build、色と一覧と次回メモの E2E、通常幅と最小幅の画像確認。

## Completion
2026-12-15 完了。カスタム色の編集とプレビュー、保存を追加。
- 匿名環境で npm test（103件成功）、npm run build、node scripts/{project-colors,grouping,checklist,setup}-e2e.cjs を個別実行し、すべて終了コード 0。試験アプリは終了済み。
- 合成2件で入力連動、不正値拒否、取消・Esc、保存と再起動、プリセット復帰、DB不変を確認。1280×800 と 480×550 の画像で重なりなし。関数単体で旧8色、白黒、無効値の復旧を確認。
- カラーピッカーは input[type=color] への入力で試験。macOS 標準パネル内の手動操作は未確認。インストール済みアプリを更新して起動を確認。UI-001 と合わせて main にコミット。QA 指摘・後続依存・PR なし。

## Notes
空状態と未分類の表示は変更しない。
