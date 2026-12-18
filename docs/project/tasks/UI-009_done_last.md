# UI-009 完了にしたタスクを末尾へ移動

Status: Done

Priority: P1

Area: tasks

Phase: 個別要求

Epic: UI

Owner: Codex

## Goal

完了時に自動で末尾に移し、他の行の相対順を保つ。

## Spec Links

[画面](../../design/04_screen_specifications.md)・[IPC](../../design/08_api_contracts.md)・[DB](../../design/07_database_schema.md)・[受入](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（個別依頼）

## Design Source

LOCAL-001。変更前の src/ui.js:826 の taskList 共通行と src/store.cjs:1445 の順序保持を確認。既存の進捗選択と完了表示をそのまま使う。

## Dependencies

UI-008

## Scope

進捗保存時の順序更新、単体・画面試験。

## Out of Scope

所属変更、収集処理。

## Acceptance Criteria

- [x] 一覧・関連タスクで完了にした1件だけが末尾へ移動し、再起動後も保持する。
- [x] 手動順序を編集や未完了への変更で崩さず、競合では変更しない。

## Verification

- [x] 匿名環境の npm test。
- [x] npm run build 後に node scripts/task-order-e2e.cjs と node scripts/tasks-e2e.cjs を実行。

## Completion

2026-12-18 完了。完了への変更と同時に対象の表示順を末尾に更新。

- 匿名環境の npm test は132件成功。編集・再開時の手動順維持、競合拒否、旧版移行と復元も確認。
- npm run build、node scripts/task-order-e2e.cjs、node scripts/tasks-e2e.cjs が成功。合成タスク4件で関連タスクと一覧の末尾移動、再起動後の順序、ドラッグと編集・削除を確認。通常幅と480pxの画面画像も確認し、アプリを終了。
- QA 指摘なし。実データ未使用。実装完了時点では未コミット。後続の依頼で UI-006〜UI-009 をまとめてコミット。

## Notes

既存の完了行の一括移動なし。スキーマ変更・依存する後続なし。
