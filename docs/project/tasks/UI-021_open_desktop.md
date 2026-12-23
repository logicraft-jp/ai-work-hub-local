# UI-021 デスクトップで会話を開く

Status: Done

Priority: P1

Area: sessions

Phase: 個別追加要件

Epic: UI

Owner: Codex

## Goal

選択したローカル会話を Codex または Claude で開く。

## Spec Links

[画面](../../design/04_screen_specifications.md)・[常駐](../../design/16_desktop.md)・[IPC](../../design/08_api_contracts.md)

## Test Result Links

not applicable（追加依頼）

## Design Source

承認済みの詳細と3画面の配置案。変更前 LOCAL-001 src/ui.js:615,910、LOCAL-006・007 src/desktop.js:125,363、src/title-copy.css:1 のコピー位置と色を参照。

## Dependencies

UI-020

## Scope

詳細・セッション行・常駐画面の起動操作、IPC、試験、説明。

## Out of Scope

DB・収集方式の変更、外部アプリ内での送信。

## Acceptance Criteria

- [x] 詳細のデスクトップと CLI、一覧・常駐のアイコンを使い分け、単独タスクには表示しない。
- [x] 2社の URL を検証して開き、無効な要求を拒否。選択・既読・固定・コピーを維持。

## Verification

- [x] 匿名環境の npm test、npm run build、起動・コピー・常駐・ミニ・パネル・一覧の E2E と画面照合。

## Completion

2026-12-23。詳細の起動先を分け、セッション行と常駐画面にモニターを追加。匿名環境で npm test 148件、npm run build と署名検証、open-desktop・title-copy・desktop・mini・panel・grouping・unread・running の各 E2E が成功。本体・ミニ・パネルの画像で配置を照合。旧版を退避して差し替え、起動、署名、ソース一致、連携設定のパスと導入先での匿名 open-desktop E2E を確認。関連 QA 指摘と後続依存なし。依頼により main にコミット、PR なし。

## Notes

起動試験は初期表示の要確認に合成履歴がなかったため「すべて」を選択するよう修正。desktop は処理中件数と既読ボタン、panel はグループ件数の更新待ちでタイムアウトし、同一ビルドでそれぞれ3回目、2回目に成功。原因未特定。外部起動は shell.openExternal を置換して URL と失敗表示を確認。実際の外部アプリでの表示や処理中の引き継ぎは今回の試験対象外。DB 変更なしのため移行と復元は対象外。
