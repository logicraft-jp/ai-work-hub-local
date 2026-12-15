# FIX-001 子の応答待ち中に親を処理中と表示する

Status: Done

Priority: P1

Area: store

Phase: 個別依頼による表示修正

Epic: DATA

Owner: Codex

## Goal

子の応答を待つ親に過去の確認待ちを出さない。

## Spec Links

[状態](../../design/10_domain_rules.md)・[画面](../../design/04_screen_specifications.md)・[受入](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（利用者報告）

## Design Source

LOCAL-001。変更前は src/ui.js:59,164-165,396 で処理中にも未確認結果を表示し、要確認に含めていた。既存の処理中バッジを使用する。

## Dependencies

SETUP-001

## Scope

状態判定と単体・処理中表示試験。

## Out of Scope

DB 形式、収集範囲、外観の変更。

## Acceptance Criteria

- [x] 子の開始・終了、旧ターンの遅延終了でも実行中の親に確認待ちを出さない。
- [x] 親終了時の確認待ち、承認待ち、未確認履歴を維持する。

## Verification

- [x] 匿名環境で npm test
- [x] npm run build 後に node scripts/running-e2e.cjs

## Completion

2026-12-15。実行中の snapshot で過去の未確認結果の表示を保留。確認履歴は変更しない。
匿名環境の npm test は87件成功、失敗・スキップなし。npm run build と node scripts/running-e2e.cjs は終了コード0。合成した親子通知で一覧、詳細、要確認への掲載、終了後の復帰を確認。通常幅と480pxの画像を確認し、アプリは終了した。QA 指摘は対象外。
main の親子表示・色設定を統合後、匿名環境で npm test は104件成功。npm run build、node scripts/running-e2e.cjs、node scripts/grouping-e2e.cjs も成功。commit あり、PR なし。

## Notes

DB 移行・IPC 変更は対象外。実セッションの通知順序は未確認。親自身の Stop が先に届く場合は終了扱いになる。
