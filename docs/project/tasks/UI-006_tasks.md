# UI-006 タスクの複数行入力と削除

Status: Done

Priority: P1

Area: tasks

Phase: 個別要求

Epic: UI

Owner: Codex

## Goal

タスクの手順を複数行で記入し、不要な1件を削除できる。

## Spec Links

[画面](../../design/04_screen_specifications.md)・[IPC](../../design/08_api_contracts.md)・[受入](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（個別依頼）

## Design Source

LOCAL-001。変更前の src/ui.js:641 の単一行入力と状態選択、src/ui.js:673 の関連タスク、src/ui.js:939 の一覧を確認。既存のメモ削除の配色と確認操作に合わせる。

## Dependencies

None

## Scope

タスクの入力・表示・確認、削除 IPC、store、単体・画面試験。

## Out of Scope

スキーマ変更、既存タスク名の編集、収集処理。

## Acceptance Criteria

- [x] 両画面で改行を保持し、空白だけの登録を防ぐ。
- [x] 取消で保持し、確定で対象だけ削除する。古い版では削除しない。

## Verification

- [x] 匿名環境で npm test。
- [x] npm run build 後にタスク画面と IPC、狭幅、フォーカス、再起動を確認。

## Completion

2026-12-17 完了。両画面に複数行入力と確認付き削除を追加。削除時は表示時の版を照合する。

- 匿名環境で npm test 130件成功。npm run build と node scripts/tasks-e2e.cjs は成功。
- 合成プロジェクト・セッション各1件で、空白拒否、Enter 改行、⌘+Enter と追加ボタン、Escape 取消とフォーカス、対象限定削除、空状態、古い版の IPC 拒否、再起動後の保持を確認。通常幅の確認画面と幅480pxの一覧画像を確認し、アプリを終了した。
- QA 指摘なし。実データでは未検証。実装完了時点では未コミット。後続の依頼で UI-006〜UI-009 をまとめてコミット。

## Notes

スキーマ変更なし。依存する後続タスクなし。
