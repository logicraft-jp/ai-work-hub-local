# 受け入れ検証

## 完了判定

- タスクの Acceptance Criteria と必須 Verification を満たし、コマンド、終了結果、未実行理由、残リスクを Completion に記録する。
- npm test を実行する。UI・main・preload・連携・パッケージングの変更は影響に応じて npm run build 後の画面試験を行う（`AGENTS.md:6`）。
- 必須検証を実行できない場合は Done にせず、原因に応じて QA または Blocked とする。
- 匿名の一時環境を使用し、実 DB、実セッション、認証情報は使わない（`AGENTS.md:4`）。

## 回帰検証

| 対象 | 検証と期待結果 |
| --- | --- |
| 範囲・本文除外 | collect / import / store の単体テスト。登録外・停止中を収集せず、本文・認証情報を保存しない |
| イベント順序 | store の単体テスト。重複・遅延で新しい状態を壊さず、親子を区別する |
| メモ | next-memo / store と node scripts/checklist-e2e.cjs。複数行、保存、完了、復元、競合時の入力保護 |
| セッション一覧 | `node scripts/grouping-e2e.cjs`。重複防止、親子の展開と検索、無題の表示、コマンド実行の表示設定 |
| 処理中表示 | node scripts/running-e2e.cjs。AI 別件数と絞り込みが整合し、Codex と Claude Code の SessionEnd で処理中が解除される |
| 基本画面・オフライン | node scripts/offline.cjs。匿名 fixture で表示と保存を確認 |
| DB 変更 | 空 DB、対応旧版移行、未知版拒否、移行前バックアップ、復元と復元前コピー |
| UI 変更 | 通常幅・最小幅、空状態、エラー、保存中、dialog とフォーカス |

単体テストの根拠は `test/collect.test.cjs:12`、`test/store.test.cjs:56`、`test/store.test.cjs:75`、`test/store.test.cjs:263`、`test/store.test.cjs:342`。画面試験の入口は `README.md:56`。checklist と running は一時 DB と収集停止の環境を用意する（`scripts/checklist-e2e.cjs:7`、`scripts/running-e2e.cjs:7`）。

Web サーバー・クラウド API・モバイル E2E は not applicable。macOS 画面試験を使う。静的解析専用コマンドは not configured。実行環境とコマンドは docs/project/tooling.md を参照する。既存スクリプトの存在と今回の合格結果は区別する。
