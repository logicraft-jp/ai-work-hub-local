# UI-004 各セッション行の未読表示

Status: Done

Priority: P1

Area: renderer

Phase: 個別要望

Epic: UI

Owner: Codex

## Goal

未読のセッションを行ごとに見分けられるようにする。

## Spec Links

[画面](../../design/04_screen_specifications.md)・[外観](../../design/13_assets_and_design_tokens.md)

## Test Result Links

not applicable（新規要望）

## Design Source

LOCAL-001。変更前の src/ui.js:526,590 の行と src/app.css:1219 の強調色を使う。

## Dependencies

UI-003

## Scope

セッション行、次回メモ行、子の未読件数と画面試験。

## Out of Scope

既読操作・保存方法の変更。

## Acceptance Criteria

- [x] 未読行に青い丸を表示し、開いた行から消す。子の未読件数を表示する。

## Verification

- [x] 匿名環境で npm test とビルド後の未読・親子・次回メモ画面試験。通常幅・最小幅、キー操作、空状態を確認。

## Completion

2026-12-15 完了。各行の青い丸と子の未読件数を追加。匿名環境で npm test 110 件、npm run build、node scripts/unread-e2e.cjs、node scripts/grouping-e2e.cjs、node scripts/checklist-e2e.cjs が成功。合成データで通常一覧・次回メモ・子の展開、クリックと Enter、空状態、再起動を確認。1280×800 と 480×550 の画像で位置と見切れを確認し試験アプリを終了。QA 指摘・後続依存なし。実データでの操作試験は未実施。利用者の依頼で main に直接コミットしてプッシュ。PR なし。

## Notes

既存の既読保存エラー時は未読を維持する。
