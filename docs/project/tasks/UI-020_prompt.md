# UI-020 最後のプロンプト表示

Status: Done

Priority: P1

Area: sessions

Phase: 既存動作の保護と検証運用

Epic: UI

Owner: Codex

## Goal

新旧セッションで最後に依頼した内容を確認できる。

## Spec Links

[画面](../../design/04_screen_specifications.md)・[通信](../../design/08_api_contracts.md)・[範囲](../../design/10_domain_rules.md)

## Test Result Links

not applicable（新規依頼）

## Design Source

LOCAL-001。変更前の src/ui.js:842 の詳細見出しとメモ、src/app.css:4 の本文・補助色に合わせる。

## Dependencies

UI-019

## Scope

両連携の履歴参照、本体 IPC と詳細、試験と文書。

## Out of Scope

DB変更、常駐画面、Hook本文保存。

## Acceptance Criteria

- [x] 両社の履歴から最新の利用者入力を表示し、履歴なし・停止・切替時に誤表示しない。
- [x] 本文を永続化しない。

## Verification

- [x] 匿名環境で npm test
- [x] npm run build 後に詳細画面と IPC 結合試験

## Completion

2026-12-22。詳細選択時に両社のローカル履歴を読み、最新の利用者テキストを表示。長文展開・再取得・収集範囲の再確認を追加。

- npm test 146 件成功、失敗・スキップ 0。npm run build 成功。
- ビルド後の scripts/prompt-e2e.cjs、scripts/title-copy-e2e.cjs、scripts/grouping-e2e.cjs が成功。初回は要確認にない履歴を選択しタイムアウトしたため、試験で「すべて」に移動して再実行。匿名の画面画像で詳細と改行・折り返しを確認。
- 実 CLI の旧形式と実 SDK は匿名履歴で、Codex ページングは模擬応答で確認。実利用者の履歴は未参照。履歴反映の遅延、出力上限や未知の自動通知形式が残リスク。
- QA 指摘なし。後続依存なし。利用者の追加依頼で main に commit。PR なし。

## Notes

DB移行は対象外。
