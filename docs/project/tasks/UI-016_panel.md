# UI-016 戻る作業のプロジェクト切り替え

Status: Done

Priority: P1

Area: desktop

Phase: 個別追加

Epic: UI

Owner: Codex

## Goal

メニューバーでプロジェクトを比較し、作業の固定を変えずに切り替える。

## Spec Links

[常駐表示](../../design/16_desktop.md)・[IPC](../../design/08_api_contracts.md)

## Test Result Links

not applicable（新規依頼）

## Design Source

LOCAL-006。変更前の desktop.js は focus 1件と選択欄のみ。利用者が承認した比較図の単一・複数・切り替え後の3状態を参照。青い選択行、色印、件数、作業種別、プレビューを使用。

## Dependencies

UI-015

## Scope

desktop の表示、検索候補、試験と利用手順。

## Out of Scope

DB、Hook、本体とミニ表示の操作変更。

## Acceptance Criteria

- [x] 単一時は直接表示、複数時は行選択で順序と固定を維持して展開する。
- [x] 名前検索、空状態、固定・解除を確認する。

## Verification

- [x] npm test と npm run build
- [x] 匿名環境で panel、desktop、mini の画面試験と画像確認

## Completion

2026-12-19。プロジェクト別の切り替え、名前検索、固定と解除を実装。複数時は2件まで表示し、残りは展開できる。npm test 142件成功。ビルド後に panel、desktop、mini の各 E2E 成功。匿名画面で検索、選択、14件の折りたたみとスクロールを確認。署名検証と再起動成功。実データでの操作は未実施。既存 QA 指摘・後続依存なし。依頼により main に直接コミット、PR なし。

## Notes

DB 移行は対象外。
