# UI-008 タスクのドラッグ並べ替え

Status: Done

Priority: P1

Area: tasks

Phase: 個別要求

Epic: UI

Owner: Codex

## Goal

手動でタスクの順番を決め、再起動後も保持する。

## Spec Links

[画面](../../design/04_screen_specifications.md)・[IPC](../../design/08_api_contracts.md)・[DB](../../design/07_database_schema.md)・[受入](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（個別依頼）

## Design Source

LOCAL-001。変更前の src/ui.js:694 の共通行、src/app.css:357 の狭幅配置と src/store.cjs:325 の新着順を確認。既存のアイコンと強調色で操作位置を示す。

## Dependencies

UI-007

## Scope

一覧・関連タスクの並べ替え、IPC、DB 移行、試験。

## Out of Scope

所属変更、収集処理。

## Acceptance Criteria

- [x] 両画面でドラッグと上下キーで並べ替え、取消、再起動後の保持ができる。
- [x] 関連タスクの操作では他の行の位置を保ち、競合や不正な順序を拒否する。

## Verification

- [x] 匿名環境で npm test、旧版移行・バックアップ復元。
- [x] npm run build 後のタスク画面試験でドラッグ、狭幅、フォーカス、再起動を確認。

## Completion

2026-12-18 完了。並べ替えハンドル、挿入線、上下キー、順序の保存と v9 移行を追加。

- 匿名環境の npm test は131件成功。従来順の移行、v8・v9 バックアップ復元、不正な順序の拒否、追加時の先頭配置を確認。
- npm run build、node scripts/task-order-e2e.cjs、node scripts/tasks-e2e.cjs が成功。合成セッションの3件と独立1件でドラッグ、Escape、上下キー、フォーカス、対象外位置保持、競合拒否、再起動、既存の追加・編集・削除を確認。通常幅の挿入線と幅480pxの関連タスク画像を確認。試験アプリは終了した。
- QA 指摘なし。実データ未使用。実装完了時点では未コミット。後続の依頼で UI-006〜UI-009 をまとめてコミット。

## Notes

移行後の DB は旧アプリで開けない。更新手順を README に記載。依存する後続なし。
