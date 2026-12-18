# UI-011 常駐表示の未読優先

Status: Done

Priority: P1

Area: desktop

Phase: 個別追加

Epic: UI

Owner: Codex

## Goal

メニューバーから未読を確認して既読にする。

## Spec Links

[常駐表示](../../design/16_desktop.md)・[IPC](../../design/08_api_contracts.md)

## Test Result Links

not applicable

## Design Source

着手前に LOCAL-006 の未確認の返答欄（src/desktop.js:134）と LOCAL-001 の未読判定（src/store.cjs:318）を確認。既存の見出しと行内操作を利用。

## Dependencies

UI-010

## Scope

常駐表示の集計、パネル、IPC、テスト、利用手順。

## Out of Scope

本体の要確認とDB、ミニ表示。

## Acceptance Criteria

- [x] 未読を重複なく優先表示し、既読で要確認や新しい変更を消さない。

## Verification

- [x] 匿名環境で npm test、ビルド、常駐・未読画面試験。

## Completion

2026-12-19 未読優先とアイコンの青色切替を実装。匿名環境の npm test 139件、npm run build、node scripts/desktop-e2e.cjs、node scripts/unread-e2e.cjs 成功。Tray に渡す青色画素とテンプレート復帰、手動未読・既読、要確認維持、古い版の拒否、パネル画像を確認。実際の壁紙上の発色は未確認。後続依存・QA指摘・commit・PR なし。

## Notes

DB変更なし。

- 追加要件として未読時に青、0件で標準のアイコンに切り替える。
