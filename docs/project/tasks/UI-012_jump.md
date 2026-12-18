# UI-012 未読から詳細へ移動

Status: Done

Priority: P1

Area: desktop

Phase: 個別追加

Epic: UI

Owner: Codex

## Goal

メニューバーの未読から該当セッションへ直接移動する。

## Spec Links

[常駐表示](../../design/16_desktop.md)・[IPC](../../design/08_api_contracts.md)・[遷移](../../design/11_navigation_and_routes.md)

## Test Result Links

not applicable

## Design Source

着手前に LOCAL-006 の行とボタン（src/desktop.js:139）、LOCAL-001 の詳細と既読（src/ui.js:1146）を確認。未読行に移動を示す矢印を追加する。

## Dependencies

UI-011

## Scope

パネル、IPC、本体の選択と既読、試験、利用手順。

## Out of Scope

外部CLIの起動、DB変更。

## Acceptance Criteria

- [x] 本体の表示中・閉鎖時に未読から対象詳細を開き、その版まで既読にする。他の行と要確認を保持する。

## Verification

- [x] 匿名環境で npm test、ビルド、常駐・未読画面試験。

## Completion

2026-12-19 未読行から本体の詳細へ直接移動。匿名環境の npm test 139 件、npm run build、node scripts/desktop-e2e.cjs、node scripts/unread-e2e.cjs 成功。本体閉鎖時の再作成、検索中の移動、対象のみ既読、古い版の拒否、要確認保持、通常幅・480pxの画像を確認。実セッションのクリックと最小化時の復帰は未試験。QA指摘・後続依存・commit・PRなし。

## Notes

DB変更なし。
