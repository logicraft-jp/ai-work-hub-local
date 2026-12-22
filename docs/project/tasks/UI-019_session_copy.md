# UI-019 メニューとミニからセッション名をコピー

Status: Done

Priority: P1

Area: desktop

Phase: 個別追加要件

Epic: UI

Owner: Codex

## Goal

元のアプリでセッションを検索するために、本体と同じセッション名を取得する。

## Spec Links

[常駐表示](../../design/16_desktop.md)・[操作契約](../../design/08_api_contracts.md)・[画面](../../design/04_screen_specifications.md)

## Test Result Links

not applicable（追加依頼）

## Design Source

A案の位置・表示方法を維持。変更前に LOCAL-006・007 の作業名コピー（src/desktop.js:125,211,226）と LOCAL-001 の表示名規則（src/session-label.js:3）を照合。

## Dependencies

UI-018

## Scope

常駐画面の候補、コピー操作、IPC 検証、テストと説明。

## Out of Scope

本体のタスク・メモ操作、収集、DB、外部アプリの検索操作。

## Acceptance Criteria

- [x] 関連タスク・次回メモとセッション行のコピーが本体のセッション見出しと一致する。
- [x] 単独タスクのコピーボタンを隠し、作業表示、既読・固定、収集停止の扱いを維持する。

## Verification

- [x] 匿名環境で npm test、npm run build、title-copy・desktop・mini・panel E2E。

## Completion

2026-12-22。関連作業のコピーに本体と共通のセッション名を使い、単独タスクでは非表示にした。匿名環境で npm test 143件、npm run build、署名検証、title-copy・desktop・mini・panel の各 E2E が成功。panel は初回に追加後の件数が2件から14件に変わらずタイムアウトし、同じビルドで再実行して成功。原因は未特定。画面画像で単独タスクの非表示対象がボタンだけであることを確認。別途 macOS の pbpaste で3画面8か所を照合しクリップボードを復元。旧版を退避して差し替え、起動・署名・ソース一致を確認。関連 QA 指摘・後続依存なし。依頼により main へ直接コミット、PR なし。

## Notes

元アプリでの実セッション検索は未検証。本体で編集した表示名や無題時の代替名は元アプリの名前と異なる場合がある。DB 移行・復元は変更なしのため対象外。
