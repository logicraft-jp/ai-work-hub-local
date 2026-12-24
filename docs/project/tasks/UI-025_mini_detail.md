# UI-025 ミニの作業から本体の関連セッション詳細を開く

Status: Done

Priority: P1

Area: desktop

Phase: 個別追加

Epic: UI

Owner: Codex

## Goal

ミニの関連作業から AI Work Hub 本体の詳細を直接開く。

## Spec Links

[常駐表示](../../design/16_desktop.md)・[IPC](../../design/08_api_contracts.md)・[遷移](../../design/11_navigation_and_routes.md)

## Test Result Links

not applicable

## Design Source

着手前に LOCAL-007 の作業名・状態・独立した操作（src/desktop.js:115）、LOCAL-006 の未読行の矢印（src/desktop.js:338）、LOCAL-001 の詳細遷移（src/ui.js:240）を確認。作業名の領域をボタンにし、未読行と同じ右矢印を添える。

## Dependencies

UI-012, UI-019, UI-024

## Scope

ミニのタイトル、IPC、詳細の表示先、画面試験と利用手順。

## Out of Scope

外部アプリ起動の変更、DB 変更、パネルへの操作追加。

## Acceptance Criteria

- [x] 既読・未読を問わず関連タスクと次回メモから本体の「すべて」で対象の詳細を開く。本体を閉じていても開ける。検索を解除し詳細にフォーカスする。
- [x] 単独タスクに操作を出さず、無効な関連先への移動を拒否。外部起動・固定・状態変更と独立し、詳細表示後に対象の版だけ既読にする。

## Verification

- [x] 匿名環境で npm test、npm run build。
- [x] ビルド後の mini、desktop、open-desktop 画面試験と通常幅・最小幅の表示確認。

## Completion

2026-12-24 完了。関連タスク・次回メモのタイトルから、AI Work Hub 本体の「すべて」で詳細を開けるようにした。作業キーと関連先を照合し、再描画後も同じ詳細見出しにフォーカスを保つ。

- 匿名環境で npm test 全154件、npm run build 成功。ビルド後に node scripts/mini-e2e.cjs、node scripts/desktop-e2e.cjs、node scripts/open-desktop-e2e.cjs、node scripts/title-copy-e2e.cjs、node scripts/notifications-e2e.cjs 成功。試験アプリは終了。
- 合成した Codex のタスクと Claude Code の次回メモで別々の詳細を表示。クリック、Enter、通常幅と480pxでの表示、検索解除、対象だけ既読、固定・状態維持、本体再作成、付け替え後の古い要求の拒否を確認。外部起動はモックで呼び出しなしを確認。
- 旧版をバックアップし、インストール版を更新して再起動。署名検証、ビルド済みソースとの一致、起動完了を確認。実セッションのクリックと最小化からの復帰は未実施。
- 利用者の依頼により main へ直接コミット。QA 指摘・後続依存・PR なし。

## Notes

DB 変更なし。初回の再試験で再描画時のフォーカス消失を検出し、見出しの ID による復元を追加。最終版のミニ試験は2回連続成功。常駐試験は別の画面試験と同時実行した際に処理中件数の表示待ちで1回タイムアウトし、単独再実行で成功。タイムアウトの原因は未特定。
