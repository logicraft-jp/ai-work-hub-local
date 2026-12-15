# FIX-004 履歴未確認の Codex を保留する

Status: Done

Priority: P1

Area: sessions

Phase: 既存動作の保護と検証運用

Epic: UI

Owner: Codex

## Goal
一時セッションが会話に混ざらないようにする。

## Spec Links
[一覧](../../design/04_screen_specifications.md)・[判定](../../design/10_domain_rules.md)

## Test Result Links
not applicable（利用者依頼）

## Design Source
LOCAL-001。変更前 src/ui.js:242 で全件採用、611 のコマンド実行表示と同じチェックボックスを使う。

## Dependencies
FIX-003

## Scope
一覧、件数、履歴反映、回帰テスト。

## Out of Scope
記録の削除、スキーマ変更。

## Acceptance Criteria
- [x] 新旧の未確認行を保留、任意表示、履歴取得で復帰。利用者の編集を保護する。

## Verification
- [x] 匿名環境で npm test、ビルド、一覧・処理中・未読の画面試験。

## Completion
2026-12-15。表示時に履歴未確認の行を除外し、無題の会話も履歴取得時に復帰。スキーマ・IPC 変更なし。
匿名環境で npm test 129 件成功、npm run build と署名確認、Prettier 成功。
node scripts/ 以下の pending-e2e.cjs、grouping-e2e.cjs、running-e2e.cjs、unread-e2e.cjs、offline.cjs、global-e2e.cjs の6本成功。合成フックと履歴の照合、任意表示、メモ保持、件数、再起動、連携停止を確認。画面キャプチャでチェックボックスと一覧を確認。試験アプリ終了済み。QA 指摘なし、修正と同一コミット、PR なし。

## Notes
履歴取得前の通常会話も一時保留する。
