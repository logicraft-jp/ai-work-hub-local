# FIX-002 Claude Code のバックグラウンド作業中は親の終了を保留する

Status: Done

Priority: P1

Area: store

Phase: 個別依頼による表示修正

Epic: DATA

Owner: Codex

## Goal

バックグラウンド作業を含む Stop で確認待ちを出さない。

## Spec Links

[状態](../../design/10_domain_rules.md)・[画面](../../design/04_screen_specifications.md)・[受入](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（利用者報告）

## Design Source

LOCAL-001。変更前は src/store.cjs:399 で親の Stop を常に終了とし、src/ui.js:370 で確認待ちを表示。既存の処理中バッジを維持する。

## Dependencies

FIX-001

## Scope

Claude Code の親 Stop 判定と単体・画面試験。

## Out of Scope

DB 形式、Hook 設定、画面デザイン変更。

## Acceptance Criteria

- [x] バックグラウンド作業中は結果を追加せず処理中を維持し、最終 Stop で確認待ちになる。
- [x] 再送・旧ターン・本文除外と通常の終了動作を保護する。

## Verification

- [x] 匿名環境で npm test
- [x] npm run build 後に node scripts/running-e2e.cjs

## Completion

2026-12-15。Claude の親 Stop に進行中の作業があれば中間通知として区別し、最終 Stop で結果を作る。匿名環境で npm test 108件成功。npm run build、node scripts/running-e2e.cjs、node scripts/grouping-e2e.cjs、node scripts/offline.cjs 成功。初回の狭幅試験で詳細から一覧に戻る操作が抜けていたため、Esc を追加して再実行した。通常幅・480pxで処理中表示と最終結果を確認し、試験アプリは終了。ビルド版と差し替え版の Hook に合成データで残り2件、1件、0件を順に送信し、結果は最後の1回だけ登録。QA 指摘は対象外。commit あり、PR なし。

## Notes

実セッションは未検証。background_tasks が届かないときは通常終了として扱う。最終 Stop が届かなければ処理中が残りうる。
