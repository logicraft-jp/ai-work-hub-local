# FIX-005 Claude の SessionEnd で処理中を解除する

Status: Done

Priority: P1

Area: store

Phase: 個別依頼による表示修正

Epic: DATA

Owner: Codex

## Goal

中断された Claude の処理中表示を解消する。

## Spec Links

[状態](../../design/10_domain_rules.md)・[画面](../../design/04_screen_specifications.md)・[受入](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（利用者報告）

## Design Source

LOCAL-001。src/ui.js:401 の表示条件は維持。src/store.cjs:573 の終了処理対象を拡張する。

## Dependencies

FIX-003

## Scope

Claude の通知処理と既存状態の補正、回帰試験。

## Out of Scope

Codex の仕様変更と画面デザイン。

## Acceptance Criteria

- [x] 新規・既存の終了済み処理を解除し、結果を追加しない。再送と逆順を保護する。

## Verification

- [x] npm test、ビルド、匿名環境の処理中表示試験、旧データと復元の確認。

## Completion

2026-12-24。Claude Code の親の終了を受信時、起動時、復元時に反映。時刻・ターン ID のない再依頼も区別する。識別情報のない遅延通知は受信順で判定する。

npm test 160件、ビルド、署名検証、running-e2e、desktop-e2e 合格。旧状態の起動・復元、結果とメモの保持を確認。QA 指摘なし。依頼により main に直接コミット、PR なし。
