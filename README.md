# AI Work Hub Local

Codex と Claude Code のセッションをプロジェクト別に整理する macOS アプリです。返答の確認、次回の指示、関連タスクを1つの画面で管理できます。

## できること

- 処理中の AI と件数を表示し、クリックで対象セッションを絞り込みます。
- 登録したフォルダの過去のセッションを取り込み、新しい作業を Hook で反映します。
- 次回メモに複数行の指示を保存し、本文をコピーできます。チェックした項目は完了履歴から戻せます。
- 初回設定で連携状況を診断し、未登録のプロジェクトを検索できます。

## 対応環境

v0.9.0 はソースコードからビルドする開発版です。Apple Silicon 搭載 Mac、Node.js 26、npm、Xcode Command Line Tools で検証しています。ビルドしたアプリはローカル用の簡易署名です。Apple の公証を受けた配布版はまだありません。

Codex 連携は ChatGPT.app 内の Codex CLI を参照します。Claude Code 連携には Claude Code が必要です。インストール場所やバージョンによっては検出できない場合があります。

## ビルドと起動

初回は npm パッケージと Electron のダウンロードにネット接続が必要です。

```sh
git clone https://github.com/logicraft-jp/ai-work-hub-local.git
cd ai-work-hub-local
npm ci
npx electron --version
npm test
npm run build
open dist
```

Finder で `AI Work Hub Local.app` をユーザーの `~/Applications` フォルダに移し、そこから起動してください。すでに同名のアプリがある場合は、終了してバックアップを作成してから更新します。連携設定はアプリのパスを参照します。

## 初回設定とデータ

1. 「フォルダを選択」でプロジェクトを登録します。過去のセッション情報も取得します。「未登録プロジェクトを検索」では対象の AI や期間を選べます。
2. 「連携状況」で使う AI を確認し、追加内容を確認して Hook を設定します。Codex が信頼の確認を求めた場合は、設定画面で対象のコマンドを確認してください。
3. 登録したフォルダで作業し、受信状況を確認します。処理中の表示は最後に届いた通知に基づくため、終了通知が届かない場合は表示が残ることがあります。

アプリはセッション識別子、タイトル、フォルダ、状態、メモやタスクを Mac 内の SQLite に保存します。会話本文は収集対象外です。保存先は `~/Library/Application Support/jp.logicraft.aiworkhub.local/` です。連携の設定先は `~/.codex/hooks.json` と `~/.claude/settings.json` です。Issue に設定ファイル、実際の作業履歴や認証情報を貼らないでください。

## 開発と検証

ビルド後に以下のテストを実行できます。テスト用の作業フォルダと DB を使用します。

```sh
node scripts/offline.cjs
node scripts/running-e2e.cjs
node scripts/checklist-e2e.cjs
```

開発の基準ブランチは `main` です。`src/` にアプリ、`test/` に単体テスト、`scripts/` にビルドと動作確認用のスクリプトがあります。

### Codex で開発タスクを進める

[開発タスク台帳](docs/project/task_board.md) を確認し、Codex に「次の Ready タスクを1件実行して」と依頼します。[運用手順](docs/project/README.md) にタスクの追加方法と完了条件があります。
