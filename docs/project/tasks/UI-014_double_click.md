# UI-014 ダブルタップで未読に戻す

Status: Done

Priority: P1

Area: sessions

Phase: 個別追加

Epic: UI

Owner: Codex

## Goal

一覧で後から読むセッションをすぐ未読に戻せる。

## Spec Links

[画面](../../design/04_screen_specifications.md)・[IPC](../../design/08_api_contracts.md)

## Test Result Links

not applicable

## Design Source

LOCAL-001。変更前の src/ui.js:570,634,1217,1376 と src/app.css:520 を確認。右クリックと同じ未読表示を用い、狭い幅でも一覧を維持する。

## Dependencies

UI-005

## Scope

セッション行と次回メモの操作、画面試験、利用手順。

## Out of Scope

DB変更、要確認・AI状態の変更。

## Acceptance Criteria

- [x] ダブルタップで選択を保ち対象だけ未読にする。未読なら維持。単クリックと右クリックの動作を維持。

## Verification

- [x] 匿名環境で npm test、ビルド、通常幅・最小幅の未読画面試験。

## Completion

2026-12-19 ダブルタップの判定を350msとし、選択を保って未読に戻す操作を追加。匿名環境で npm test 139件、npm run build、scripts 配下の unread、desktop、grouping、checklist、tasks、task-order の各 E2E に成功。1280幅・480幅で一覧と次回メモ、再操作時の版維持を確認。初回の常駐画面の既読化タイムアウトは単独再試験で通過。メモ試験の詳細切替前の入力失敗を受けてメモ・タスク試験で表示を待ってから操作。旧版を退避し差し替え、署名・ソース一致・起動を確認。物理トラックパッド操作は未検証。後続依存・QA指摘・commit・PRなし。

## Notes

既存の markUnread を使う。
