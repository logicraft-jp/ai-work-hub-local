# UI-001 一覧でプロジェクトを色分けする

Status: Done

Priority: P1

Area: renderer

Phase: 個別改善

Epic: UI

Owner: Codex

## Goal
プロジェクトを一覧で見分けられるようにする。

## Spec Links
[画面仕様](../../design/04_screen_specifications.md)・[外観](../../design/13_assets_and_design_tokens.md)

## Test Result Links
not applicable（新規要望）

## Design Source
LOCAL-001・003・005。変更前は src/ui.js:132 の同じフォルダアイコン、:443 の補助文字、:693 の管理行。src/app.css:134,567 の既存レイアウトと状態色を維持する。

## Dependencies
None

## Scope
renderer の色表示と選択、ローカル保存、画面試験。

## Out of Scope
DB・IPC・収集設定の変更。

## Acceptance Criteria
- [x] 自動配色し、管理で変更した色が一覧とサイドバーで一致し再起動後も残る。

## Verification
- [x] 匿名環境で npm test、npm run build、一覧・次回メモ・色の E2E。通常幅・最小幅の外観とフォーカスを確認。

## Completion
2026-12-15 完了。8色の自動配色と変更、表示設定の保存を追加。
- 匿名環境で npm test（103件成功）、npm run build、node scripts/{project-colors,grouping,checklist,setup}-e2e.cjs を個別実行し、すべて終了コード 0。
- 合成2件で色変更、フォーカス、一覧との一致、再起動後の保持と DB 不変を確認。1280×800 と 480×550 の画像で設定欄の重なりなし。試験アプリ終了済み。
- 関数単体で24件の逐次追加で各色3件、保存失敗時の通知を確認。QA 指摘なし。実データでの色変更は未実施。UI-002 と合わせて main にコミット。PR なし。後続依存なし。

## Notes
未分類は従来どおり。空状態の操作は変更しない。
