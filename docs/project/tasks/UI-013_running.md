# UI-013 処理中だけを上部に集約

Status: Done

Priority: P1

Area: desktop

Phase: 個別追加

Epic: UI

Owner: Codex

## Goal

処理中の作業があるときに件数と内訳を確認する。

## Spec Links

[常駐表示](../../design/16_desktop.md)・[IPC](../../design/08_api_contracts.md)

## Test Result Links

not applicable

## Design Source

着手前に LOCAL-006 の集計欄（src/desktop.js:109）と合意済み見本の3件・1件・0件の表示を確認。上部の1行と開閉できる一覧に置き換える。

## Dependencies

UI-012

## Scope

常駐パネル、集計、廃止するIPC、表示設定、テスト、利用手順。

## Out of Scope

本体・ミニの変更、DB変更。

## Acceptance Criteria

- [x] 処理中のみ上部に表示、AI別内訳と展開、0件で非表示。未読と固定を維持。

## Verification

- [x] 匿名環境で npm test、ビルド、常駐・処理中試験。

## Completion

2026-12-19 処理中の1行表示と開閉を実装し差分集計を廃止。匿名環境で npm test 139件、npm run build、node scripts/desktop-e2e.cjs、node scripts/running-e2e.cjs、node scripts/unread-e2e.cjs 成功。0件、1件、3件、展開と未読維持、完了後の非表示を確認。実AIの通知受信は未検証。後続依存・QA指摘・commit・PRなし。

## Notes

DB変更なし。
