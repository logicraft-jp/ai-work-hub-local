# UI-007 登録済みタスクの内容を編集する

Status: Done

Priority: P1

Area: tasks

Phase: 個別要求

Epic: UI

Owner: Codex

## Goal

登録したタスクの内容を後から修正できる。

## Spec Links

[画面](../../design/04_screen_specifications.md)・[IPC](../../design/08_api_contracts.md)・[受入](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（個別依頼）

## Design Source

LOCAL-001。変更前の src/ui.js:650 の共通タスク行と src/index.html:103 のメモ編集欄を確認。既存のダイアログ、保存とキャンセルの配置を踏襲する。

## Dependencies

UI-006

## Scope

一覧・関連タスクの編集 UI と画面試験。

## Out of Scope

DB スキーマ、所属変更、収集処理。

## Acceptance Criteria

- [x] 両画面から複数行を編集でき、進捗と関連付けを保持する。
- [x] 取消・空白・競合で誤更新せず、エラー時の入力を保持する。

## Verification

- [x] 匿名環境で npm test。
- [x] npm run build 後の node scripts/tasks-e2e.cjs で保存、取消、エラー、最小幅、フォーカス、再起動を確認。

## Completion

2026-12-18 完了。タスク一覧と関連タスクから編集できるようにした。

- 匿名環境で npm test 130件成功。npm run build 後に node scripts/tasks-e2e.cjs が3回連続で成功。各回アプリを終了。
- 合成セッションと単独タスクで複数行の保存、状態・所属保持、空白拒否、競合時の入力保持、取消とフォーカス、再起動を確認。幅480pxの一覧・編集画像を確認。
- QA 指摘なし。実データでは未検証。実装完了時点では未コミット。後続の依頼で UI-006〜UI-009 をまとめてコミット。

## Notes

自動更新で変更された編集ボタンに取消後もフォーカスが戻るよう修正。既存 IPC を使用しスキーマ変更なし。依存する後続なし。
