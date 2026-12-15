# UI-003 セッションの未読通知

Status: Done

Priority: P1

Area: sessions

Phase: 個別要望

Epic: UI

Owner: Codex

## Goal

変更後にまだ開いていないセッションを見つける。

## Spec Links

[画面](../../design/04_screen_specifications.md)・[DB](../../design/07_database_schema.md)・[IPC](../../design/08_api_contracts.md)・[外観](../../design/13_assets_and_design_tokens.md)

## Test Result Links

not applicable（新規要望）

## Design Source

LOCAL-001。変更前の src/ui.js:70 の要確認件数、同:578 の状態行、src/app.css:11 の強調色を基準にする。

## Dependencies

None

## Scope

状態の更新・既読保存、IPC、一覧・絞り込みと検証。

## Out of Scope

OS 通知、要確認の仕様変更。

## Acceptance Criteria

- [x] 状態遷移で未読、同一状態や古い既読操作で新しい通知を失わない。
- [x] 行と件数で判別し、詳細を開くと既読になり、要確認は残る。

## Verification

- [x] 匿名環境の npm test、v6 移行と復元。
- [x] ビルド後の画面・IPC、通常幅と最小幅、空状態、キーボード、再起動。

## Completion

2026-12-15 完了。状態変更と既読の回数を v7 に保存し、未読一覧・行の印・件数・詳細の既読操作を追加した。

- 匿名の一時環境で npm test は110件成功、失敗・スキップ0。v6からの移行、v6・v7復元、遅延・重複、古い既読操作を確認した。
- npm run build 成功。node scripts/unread-e2e.cjs で合成セッション3件を使用し、クリック・Enter、自動選択、再通知、不正な既読要求の拒否、要確認の維持、再起動、空状態を確認。1280×800 と 480×550 の画像で重なりなし。
- node scripts/offline.cjs の初回で未読表示がタイトルの文字列に混入した。要素を分離して再ビルド後、同試験と node scripts/grouping-e2e.cjs、node scripts/running-e2e.cjs、node scripts/checklist-e2e.cjs が成功。全画面試験でアプリ終了。
- QA 指摘なし。依存する後続なし。利用者の依頼により main に直接コミットしてプッシュ。PR なし。

## Notes

実データとインストール済みアプリは変更していない。既読保存時のディスク障害は未検証。移行後の DB は旧版では開けない。
