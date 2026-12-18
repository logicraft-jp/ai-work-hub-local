# UI-010 メニューバー、戻る作業、前回からの変化

Status: Done

Priority: P1

Area: desktop

Phase: 個別追加

Epic: UI

Owner: Codex

## Goal

一覧を開かず現在の状態、変化、再開する作業を把握する。

## Spec Links

[常駐表示](../../design/16_desktop.md)・[業務ルール](../../design/10_domain_rules.md)

## Test Result Links

not applicable

## Design Source

LOCAL-006・007。実装前に依頼時の操作見本、LOCAL-001、13_assets_and_design_tokens.md と src/ui.js:77 の状態名、既存の要確認判定を確認。従来はメイン画面のみ。

## Dependencies

None

## Scope

Electron main、専用画面とIPC、表示用集計、設定、テスト、利用手順。

## Out of Scope

通知、WidgetKit、Hook・DB構造の変更。

## Acceptance Criteria

- [x] メニューの状態優先度と前回からの変化、確認操作を区別する。
- [x] ミニ表示と固定の保持、対象消滅時の代替、収集範囲を保護する。

## Verification

- [x] 匿名環境で npm test、npm run build、常駐画面とIPCの結合試験。

## Completion

2026-12-19 常駐パネル、ミニ表示、差分集計を追加。匿名環境で npm test 138 件成功、npm run build と簡易署名の検証成功。node scripts/desktop-e2e.cjs で実 Tray の件名・クリックイベント、表示版競合、固定・折りたたみ・再起動、収集停止・再開、本体を閉じた状態とIPC拒否を確認。画面画像を確認した。既存の offline、running-e2e、unread-e2e、project-colors-e2e も成功。QA 指摘なし、後続依存なし。commit / PR なし。

## Notes

DB移行は対象外。メニューバーの実マウス操作、複数画面、実AI連携は未検証。承認は合成イベントで確認し、標準設定は変更していない。
