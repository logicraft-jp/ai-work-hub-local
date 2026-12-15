# FIX-003 Codex の SessionEnd で処理中を解除する

Status: Done

Priority: P1

Area: store

Phase: 個別依頼による表示修正

Epic: DATA

Owner: Codex

## Goal

中断された Codex の処理中表示を解消する。

## Spec Links

[状態](../../design/10_domain_rules.md)・[画面](../../design/04_screen_specifications.md)・[受入](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（利用者報告）

## Design Source

LOCAL-001。src/ui.js:367 の件数判定を維持。変更前の src/store.cjs:429 では SessionEnd が終了判定から漏れていた。

## Dependencies

FIX-002

## Scope

Codex の通知処理と既存状態の補正、回帰試験。

## Out of Scope

Claude の判定と画面デザイン。

## Acceptance Criteria

- [x] 新規・既存の終了済み処理を解除し、結果を追加しない。再送と逆順を保護する。

## Verification

- [x] npm test、ビルド、匿名環境の処理中表示試験、旧データと復元の確認。

## Completion

2026-12-15。SessionEnd 受信時、起動時、復元時に処理中を解除。結果と未読の追加なし。
匿名環境で npm test 119 件成功（Node.js 24.18.0、失敗・スキップ 0）、npm run build、node scripts/running-e2e.cjs、Prettier 成功。旧状態の補正とバックアップ復元を含む。QA 指摘は対象外。修正と同一コミット、PR なし。

## Notes

発生時刻とターン ID がない通知は受信順に従う。
