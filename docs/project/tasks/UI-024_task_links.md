# UI-024 タスクの所属と関連セッション

Status: Done

Priority: P1

Area: renderer

Phase: 個別要求

Epic: UI

Owner: Codex

## Goal

プロジェクト単位の登録と後からの関連付けを可能にする。

## Spec Links

[画面](../../design/04_screen_specifications.md)・[IPC](../../design/08_api_contracts.md)

## Test Result Links

not applicable（新規要求）

## Design Source

LOCAL-001。依頼者指定の3画面案（一覧、編集、一括選択）。変更前は src/ui.js:822 の共通入力欄と src/ui.js:665 のタイトル編集のみ。

## Dependencies

UI-007

## Scope

本体のタスク画面、関連タスク、保存処理、試験。

## Out of Scope

DB構造変更、複数セッションへの同時所属。

## Acceptance Criteria

- [x] 絞り込みと所属を引き継いだ登録、検索付き編集と解除ができる。
- [x] 詳細から複数選択でき、競合時は全件を保護する。

## Verification

- [x] 匿名環境で npm test
- [x] npm run build 後にタスク・並べ替え・関連付けの画面試験とIPC確認

## Completion

- 2026-12-24 完了。追加欄の所属引き継ぎ、絞り込み、検索付き編集、一括紐づけと競合検証を実装。
- 匿名環境で npm test 全154件成功、npm run build 成功。ビルド済みアプリで node scripts/task-links-e2e.cjs、node scripts/tasks-e2e.cjs、node scripts/task-order-e2e.cjs がすべて成功。テストアプリは終了。
- 合成した2プロジェクトの一覧・編集・一括選択の画像を確認。付け替え時の確認は応答を模擬して取消・承認を試験。絞り込み中の並べ替え、所属の継承、競合時の全件保護、狭幅、再起動を確認。
- QA指摘なし。実データとインストール済みアプリは未使用。ネイティブ確認ダイアログの外観は未確認。
- 利用者の依頼により main へ直接コミット。PR なし。依存する後続タスクなし。

## Notes

DBスキーマ変更なし。

並べ替え試験の再実行時に全項目合格後の終了待ちが1回あり、当該テスト用プロセスを強制終了。別の試行では描画更新時にドラッグ前のスクロール対象が差し替わったため、準備操作だけ再試行可能に変更。最終実行は全項目合格、正常終了。終了待ちの原因は未特定。
