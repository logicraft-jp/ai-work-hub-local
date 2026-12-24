# UI-023 Macの通知許可を案内する

Status: Done

Priority: P1

Area: desktop

Phase: 既存動作の保護と検証運用

Epic: UI

Owner: Codex

## Goal
通知が届かないときに本体から許可へ進める。

## Spec Links
[通知](../../design/17_status_notifications.md)

## Test Result Links
not applicable

## Design Source
本体 UI-023。変更前の src/index.html の header と warning、src/app.css の配色に合わせ、一覧の高さを保つ。

## Dependencies
UI-022

## Scope
本体、通知権限取得、設定への導線、ビルドと試験。

## Out of Scope
収集、DB、通知許可の自動変更。

## Acceptance Criteria
- [x] 拒否・未決定の案内、設定起動と失敗時の手順、復帰時の更新、閉じる操作を確認する。

## Verification
- [x] 匿名 npm test、ビルド、本体画面と IPC の結合試験。

## Completion
2026-12-24。通知許可を読み、本体から初回の許可要求と設定へ進む案内を追加。匿名 npm test 151件、npm run build、notification-guide-e2e、notifications-e2e 成功。QA 指摘なし。UI-023 の変更を main にコミット。PR なし。

## Notes
DB 変更なし。実機で拒否状態と専用設定画面へのリンクを確認。最初の試験では読み取り専用の関数を置換できず、テスト側でモジュールごと置換して再試験した。幅480pxの折り返しも修正し画像で確認。初回許可と許可後の復帰は模擬試験。実設定は変更していない。
