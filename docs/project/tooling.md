# 開発・検証ツール

2026-12-15 にリポジトリを確認した。以下は現在の実装とローカル実行結果であり、各依存パッケージの最新版を示すものではない。

## 確認した構成

| 項目 | 内容 | 根拠 |
| --- | --- | --- |
| 対象 | macOS ローカル用 Electron アプリ、Apple Silicon | `README.md:14` |
| 言語 | JavaScript CommonJS、HTML/CSS、ビルド用 Bash/Swift | `package.json:6`、`scripts/build.sh:23` |
| package manager | npm、`package-lock.json` あり | `README.md:25` |
| 実行環境 | README の検証対象は Node.js 26。導入時の実行環境は Node.js 26.9.0、npm 11.19.1 | `README.md:14` |
| 依存 | Electron 45.7.0、Playwright Test 1.66.0、Prettier 3.10.3 | `package.json:12` |
| Web/mobile | 公開 Web サーバーと mobile アプリは対象外 | `README.md:3` |

## コマンド

| 目的 | コマンド | 状態 | 条件・備考 |
| --- | --- | --- | --- |
| 依存導入 | `npm ci` | available | 初回はネット接続が必要。既存の lockfile を使用する |
| 開発起動 | `npm start` | available | Electron。匿名環境変数を設定して起動する。公開 URL はない |
| 単体テスト | `npm test` | available | `node --test test/*.test.cjs`。下記の匿名環境で実行する |
| ビルド | `npm run build` | available | macOS、Xcode Command Line Tools、Swift、iconutil、codesign が必要。`dist/` に簡易署名したアプリを出力する |
| desktop smoke | `node scripts/offline.cjs` | available | ビルド済みアプリが必要。詳細は `desktop_e2e.md` |
| デスクトップで開く | `node scripts/open-desktop-e2e.cjs` | 本体・メニュー・ミニの起動先、既読・固定維持、失敗表示。外部起動はモックに置換。 |
| タイトルのコピー | `node scripts/title-copy-e2e.cjs` | 本体・ミニ・メニューの全文コピー、表示、既読・固定維持、IPC 拒否と失敗表示。書き込み先はテスト用に置換 |
| 戻る作業 | `node scripts/panel-e2e.cjs` | available | 単一・複数、検索、空状態、固定、スクロール |
| 常駐表示 | `node scripts/desktop-e2e.cjs` | available | ビルド後に匿名の DB で常駐画面と IPC を確認 |
| セッション一覧 E2E | `node scripts/grouping-e2e.cjs` | available | 匿名の一時 DB で確認 |
| プロジェクト色 E2E | `node scripts/project-colors-e2e.cjs` | available | 匿名の2プロジェクトで確認 |
| 連携解除 E2E | `node scripts/unlink-e2e.cjs` | available | 匿名の2プロジェクトで確認 |
| 未読 E2E | `node scripts/unread-e2e.cjs` | available | 匿名 DB の状態変更、詳細閲覧と再起動 |
| 処理中表示 E2E | `node scripts/running-e2e.cjs` | available | 同上 |
| タスクの所属 | `node scripts/task-links-e2e.cjs` | プロジェクト指定、絞り込みと並べ替え、検索・付け替え・解除、一括紐づけ、IPC競合、再起動。任意で `TASK_SHOTS` に画像出力先を指定 |
| タスク並べ替え | `node scripts/task-order-e2e.cjs` | available | ドラッグ、取消、上下キー、関連タスク、完了時の末尾移動、競合、狭幅、再起動 |
| タスク E2E | `node scripts/tasks-e2e.cjs` | available | 匿名 DB で複数行入力・編集・削除を確認 |
| 次回メモ E2E | `node scripts/checklist-e2e.cjs` | available | 同上 |
| 静的解析 | 未設定 | not configured | package scripts に lint コマンドなし |
| 型検査 | 未設定 | not configured | package scripts に typecheck コマンドなし |
| Web smoke | 対象外 | not applicable | Electron の画面試験で確認する |
| mobile E2E | 対象外 | not applicable | mobile アプリなし |

根拠は `package.json:7`、`scripts/build.sh:6`、`README.md:20`、`README.md:56`。未設定のツールは機能タスクで自動導入せず、必要になったときに設定タスクとして扱う。

## 匿名テスト環境

リポジトリのルートで実行する。DB、AI 設定、セッションは一時領域と合成データだけを使う。

```sh
verification_root=$(mktemp -d /private/tmp/awh-verification.XXXXXX)
mkdir -p "$verification_root/data" "$verification_root/codex-home" "$verification_root/claude-config"
export AWH_LOCAL_DIR="$verification_root/data"
export AWH_LOCAL_NO_SCAN=1
export AWH_CODEX_HOME="$verification_root/codex-home"
export AWH_CLAUDE_CONFIG_DIR="$verification_root/claude-config"
npm test
```

`AWH_LOCAL_DIR` は DB とウィンドウ状態の保存先を変更し、`AWH_LOCAL_NO_SCAN=1` は自動収集を停止する。AI 設定の参照先も明示する。根拠は `src/paths.cjs:3`、`src/main.cjs:23`、`src/main.cjs:81`、`src/setup.cjs:10`、`src/collect.cjs:293`。

一部のテストはホーム配下の `Library/Caches` に匿名の一時フォルダを作り、終了時に削除する。実際のプロジェクトやセッションを fixture に使わない。根拠は `test/invite.test.cjs:10`。

## 導入時の検証記録

2026-12-15 に上記の一時環境設定で `npm test` を実行し、86 件成功、失敗・スキップともに 0 件、終了コード 0 を確認した。今回のドキュメント導入ではアプリのビルドと画面試験は実施していない。コマンドの `available` は実装済みを表し、今回の実行済みを意味しない。
