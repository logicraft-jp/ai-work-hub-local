# DATA-001 プロジェクトの連携解除

Status: Done

Priority: P1

Area: store

Phase: 個別要望

Epic: DATA

Owner: Codex

## Goal
フォルダに触れずアプリの登録と関連データを消す。

## Spec Links
[画面](../../design/04_screen_specifications.md)・[DB](../../design/07_database_schema.md)・[IPC](../../design/08_api_contracts.md)

## Test Result Links
not applicable（新規要望）

## Design Source
LOCAL-005。変更前の src/ui.js:843 の色・履歴取得・停止の行に追加する。

## Dependencies
None

## Scope
プロジェクト管理、確認、DB 削除、再収集防止、テスト。

## Out of Scope
バックアップや AI 履歴、対象フォルダの変更。

## Acceptance Criteria
- [x] 取消で保持し、確定で対象だけを削除する。フォルダは不変。
- [x] 親経由の再収集を防ぎ、他の登録を維持する。

## Verification
- [x] 匿名 npm test、移行・復元
- [x] ビルド後の画面・IPC、狭幅、空状態、フォーカス、エラー

## Completion
- 2026-12-15。LOCAL-005 に確認付きの連携解除を追加。DB v8 で登録と関連データを一括削除し、パスのハッシュで再収集を防止。
- 匿名 npm test 119 件成功、失敗・スキップ 0 件。旧版移行・復元、削除失敗時のロールバック、親子・再登録、Hook と履歴取得を確認。
- npm run build 成功。node scripts/unlink-e2e.cjs、node scripts/project-colors-e2e.cjs、node scripts/offline.cjs 成功。通常幅と最小幅で配置を確認。
- QA 指摘なし。実データは未使用。ネイティブ確認画面は応答を模擬し、文言・既定値を検証。既存のバックアップから復元すれば解除前のデータも戻る。
- 後続依存なし。追加依頼により main へコミット・プッシュ。PR なし。

## Notes
個別要望に基づく追加。
