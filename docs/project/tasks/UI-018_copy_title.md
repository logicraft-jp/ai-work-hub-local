# UI-018 3画面でタイトルをコピー

Status: Done

Priority: P1

Area: renderer

Phase: 個別追加要件

Epic: UI

Owner: Codex

## Goal

作業を切り替えずに表示中のタイトル全文をコピーできる。

## Spec Links

[通信](../../design/08_api_contracts.md)・[画面](../../design/04_screen_specifications.md)・[常駐表示](../../design/16_desktop.md)・[受入](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（新規依頼）

## Design Source

依頼者採用の A 案。変更前に LOCAL-001 の一覧・タスク・詳細（src/ui.js:634,857,866）、LOCAL-006 の未読・固定（src/desktop.js:205,326）、LOCAL-007 の状態選択（src/desktop.js:114）を確認。既存のメモ操作と同じ重なった四角を使用。

## Dependencies

UI-017

## Scope

本体と常駐画面の renderer、既存 IPC の copyTitle、スタイル、画面試験、利用手順。

## Out of Scope

DB、収集、既存の固定・既読ルールの変更。

## Acceptance Criteria

- [x] 本体一覧はホバー・フォーカス時、詳細と常駐画面は常時表示。
- [x] 省略前の全文をコピーし、成功・失敗を通知。行の既読・固定・状態を変えない。

## Verification

- [x] 匿名環境で npm test、npm run build。
- [x] ビルド後に3画面のコピーと既存操作を確認。

## Completion

2026-12-22。A 案を実装し、匿名環境で npm test 142件、npm run build と署名検証に成功。ビルド後の node scripts/配下の title-copy、mini、panel、desktop、task-order、tasks、unread、grouping、checklist の各 -e2e.cjs が成功。画面画像で詳細・ミニ・未読5件の配置を確認。初回の並べ替え試験は再描画時に要素が外れて停止したが、同一ビルドでの再実行と最終版で成功。

初期案では画面からの実書き込みに失敗したため、既存 IPC で対象を照合して Electron から書き込むよう変更。対象外拒否と失敗表示を試験し、別途 macOS の pbpaste で3画面7か所の全文一致を確認してクリップボードを復元。旧版を退避して差し替え、起動・署名・ソース一致を確認。既存 QA 指摘・後続依存なし。依頼により main へ直接コミット、PR なし。

## Notes

実データでのコピー試験は未実施。表示後に対象名が変更され候補から消えた場合はコピーに失敗する。DB 移行・復元は変更なしのため対象外。
