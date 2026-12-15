---
name: ai-work-hub
description: AI Work Hub Local に現在の作業フォルダを登録する、Codex・Claude Code のセッションが届かない原因を確認する、連携を修復する、収集を停止・再開する依頼に使う。通常の開発作業やセッション開始だけでは実行しない。
---

# AI Work Hub 連携

依頼されたプロジェクトの作業ディレクトリで、まず次のコマンドを実行する。利用者にターミナル操作を求める必要はない。

```sh
bundle="$HOME/Applications/AI Work Hub Local.app/Contents"
ELECTRON_RUN_AS_NODE=1 "$bundle/MacOS/AI Work Hub Local" "$bundle/Resources/app/src/hub-cli.cjs" status
```

実行ファイルが見つからなければ、AI Work Hub Local のインストール先とバージョンを確認する。初回設定前ならアプリの「フォルダを選択」または「未登録プロジェクトを検索」を案内する。

登録・停止や変更を利用者が明示した場合だけ、同じコマンドの末尾の `status` を以下の操作に置き換える。実行後にもう一度 `status` を確認し、結果と残る操作を伝える。

- `register` は最寄りの Git 作業ツリー、Git 管理外なら現在地を登録する。対象を特定できないときは確認する。新規登録時は Codex・Claude Code の過去のセッション情報も自動取得する。返された `history` の取り込み件数と `failed` を確認する。取得に失敗しても登録は完了しているため、Hub の「連携状況」から対象プロジェクトの「履歴を取得」で再試行する。既存の登録には「履歴を取得」または「全プロジェクトの履歴を取得」を案内する。
- `pause` と `resume` は登録ルートで実行する。配下だけを停止したい依頼で、親全体を停止しない。
- `repair codex` または `repair claude` は不足した共通設定だけを補う。競合・破損時は「連携状況」の詳細を案内する。信頼や許可を代行しない。

設定・信頼と実受信を区別する。未信頼の Codex は「設定 → Hooks」で AI Work Hub Local の4件を確認してもらう。Claude Code は登録先で対話を開始し、必要ならフォルダの信頼を確認してもらう。会話本文、認証情報、他のプロジェクトの情報は調査に使わない。
