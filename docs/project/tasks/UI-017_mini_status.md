# UI-017 ミニでの状態変更と未読5件表示

Status: Done

Priority: P1

Area: desktop

Phase: 個別追加

Epic: UI

Owner: Codex

## Goal

ミニからタスクを進め、メニューで未読を約5件確認できるようにする。

## Spec Links

[常駐表示](../../design/16_desktop.md)・[IPC](../../design/08_api_contracts.md)

## Test Result Links

not applicable（新規依頼）

## Design Source

変更前の LOCAL-007 は src/desktop.js:110 の状態ラベルのみ。本体 src/ui.js:848 の選択肢を使う。LOCAL-006 は src/desktop-controller.cjs:90 の高さ540pxと src/desktop.css:499 の一覧下限を見直す。

## Dependencies

UI-016

## Scope

常駐画面、専用 IPC、匿名画面試験と仕様。

## Out of Scope

DB 構造、収集、本体の操作変更。

## Acceptance Criteria

- [x] ミニで未着手・進行中・完了を変更でき、競合や対象外は拒否する。
- [x] 通常時に未読5件を表示し、超過時のスクロールと戻る作業・下部操作を維持する。

## Verification

- [x] 匿名環境で npm test と npm run build
- [x] ビルド後に mini、panel、desktop E2E と画面確認

## Completion

2026-12-22。ミニの状態選択とメニューの未読欄拡張を実装。匿名環境で npm test 142件成功、npm run build と署名検証成功。node scripts/mini-e2e.cjs、node scripts/panel-e2e.cjs、node scripts/desktop-e2e.cjs が成功し、各アプリを終了。3プロジェクトの状態変更、競合拒否、完了時の末尾移動・固定解除、再起動を確認。次回メモ付き未読8件の初回試験で5件目下端が1px切れたため下限を調整し、再試験と画像で5件全体の表示・末尾へのスクロールを確認。既存 QA 指摘・後続依存なし。小さい画面や処理中一覧の展開時は表示件数が減る。画面試験は実データ未使用。追加依頼により旧版を退避してアプリを差し替え、署名・起動・ソースの一致を確認。main に直接コミット、PR なし。

## Notes

DB 移行・復元は対象外。
