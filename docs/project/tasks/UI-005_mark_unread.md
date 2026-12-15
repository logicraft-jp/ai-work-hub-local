# UI-005 右クリックで未読に戻す

Status: Done

Priority: P1

Area: sessions

Phase: 個別要望

Epic: UI

Owner: Codex

## Goal

開いたセッションを後で見直すため未読に戻せるようにする。

## Spec Links

[画面](../../design/04_screen_specifications.md)・[DB](../../design/07_database_schema.md)・[IPC](../../design/08_api_contracts.md)・[外観](../../design/13_assets_and_design_tokens.md)

## Test Result Links

not applicable（新規要望）

## Design Source

LOCAL-001。変更前の src/ui.js:530,594 のセッション行と src/app.css:11 の強調色、既存のボタン・ダイアログに合わせる。

## Dependencies

UI-004

## Scope

行のメニュー、未読保存、IPC、単体・画面試験。

## Out of Scope

DB の構造変更、要確認と AI 状態の変更。

## Acceptance Criteria

- [x] 右クリック後の左クリックで対象のみ未読にし、再起動後も保持。再度開くと既読。
- [x] 取消・未読行での操作は変更なし。古い既読操作から保護。

## Verification

- [x] 匿名環境で npm test、移行・復元、ビルド後の IPC と画面試験。通常幅と最小幅、取消、空状態、フォーカス、エラーを確認。

## Completion

2026-12-15 完了。右クリックの「未読に戻す」と保存処理を追加。既存のスキーマを維持。

- 匿名環境で npm test 全111件成功。移行、復元、重複操作、古い既読操作、要確認と他行の保持を確認。
- npm run build 成功。node scripts/unread-e2e.cjs で合成データの右クリックと左クリック、選択維持、フォーカス、Esc・外側クリックでの取消、無効項目、無効 ID の IPC 拒否、再起動保持と再度の既読化、空状態を確認。初回の取消試験は背面要素への直接クリックが遮られたため、実際のポインターで外側をクリックする試験に直して成功。1280×800 と 480×550 の画像でメニューの位置を確認。
- node scripts/offline.cjs、node scripts/checklist-e2e.cjs 成功。試験アプリを終了。QA 指摘・依存する後続なし。利用者の依頼で main に直接コミットしてプッシュ。PR なし。

## Notes

実データでの操作、ディスク障害は未検証。インストール済みアプリは旧版を退避して差し替え、署名・ソース一致と起動を確認。
