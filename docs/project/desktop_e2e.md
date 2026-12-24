# デスクトップ画面試験

Electron の UI、保存結果、収集結果の表示を変更するタスクでは、ビルド済みアプリで対象操作を確認する。公開 Web サーバーと mobile E2E は対象外。根拠は `README.md:3`、`README.md:56`。

## 実行方法

1. `tooling.md` の匿名環境変数を設定して `npm test` を実行する。
2. `npm run build` を実行する。
3. 変更に対応する下記の画面試験を実行する。
4. タスクの Verification と Completion に結果と未確認範囲を記録する。

| 対象 | コマンド | 主な確認 |
| --- | --- | --- |
| 状態通知 | `node scripts/notifications-e2e.cjs` | Notification.show を置換し、初期抑制、2社の短時間の遷移、クリック、停止を匿名データで確認。OS バナーは送信しない。 |
| デスクトップで開く | `node scripts/open-desktop-e2e.cjs` | 本体・メニュー・ミニの起動先、既読・固定維持、失敗表示。外部起動はモックに置換。 |
| タイトルのコピー | `node scripts/title-copy-e2e.cjs` | 本体・ミニ・メニューの全文コピー、表示、既読・固定維持、IPC 拒否と失敗表示。書き込み先はテスト用に置換 |
| ミニ表示 | `node scripts/mini-e2e.cjs` | プロジェクト別の件数、状態変更・競合・完了時の固定解除、個別・全体の開閉、固定、スクロール、サイズ指定、関連作業から本体詳細への移動・既読・誤った関連先の拒否 |
| 戻る作業 | `node scripts/panel-e2e.cjs` | 単一・複数、検索、空状態、固定、未読5件の同時表示とスクロール |
| 常駐表示 | `node scripts/desktop-e2e.cjs` | 処理中の集計と開閉、競合時の保護、固定、折りたたみ、再起動、収集停止・再開、IPC |
| Codex の履歴確認 | `node scripts/pending-e2e.cjs` | 既存・新規の保留、件数、任意表示、履歴取得後の復帰 |
| 基本操作、Hook、オフライン | `node scripts/offline.cjs` | 合成 Hook の保存と表示、ネットワークを遮断した画面操作 |
| セッション一覧 | `node scripts/grouping-e2e.cjs` | 親子の展開、無題の表示、コマンド実行の表示切替 |
| プロジェクト色 | `node scripts/project-colors-e2e.cjs` | 自動配色、カラーピッカー・RGB・HEX の連動、入力エラー、取消、フォーカス、一覧との一致、再起動後の保持、通常幅と最小幅の画像 |
| 連携解除 | `node scripts/unlink-e2e.cjs` | 取消、エラー、対象限定削除、フォルダ保持、狭幅、フォーカス、再起動と空状態 |
| 未読 | `node scripts/unread-e2e.cjs` | 未読件数、自動選択、詳細を開いた後の再通知、ダブルタップで未読に戻す操作と選択維持、右クリック操作と取消、要確認、再起動、通常幅と最小幅 |
| 処理中表示 | `node scripts/running-e2e.cjs` | 合成セッションとイベントによる状態表示 |
| タスクの所属 | `node scripts/task-links-e2e.cjs` | プロジェクト指定、絞り込みと並べ替え、検索・付け替え・解除、一括紐づけ、IPC競合、再起動。任意で `TASK_SHOTS` に画像出力先を指定 |
| タスク並べ替え | `node scripts/task-order-e2e.cjs` | ドラッグ、取消、上下キー、関連タスク、完了時の末尾移動、競合、狭幅、再起動 |
| タスク | `node scripts/tasks-e2e.cjs` | 複数行入力、編集、空白、関連タスク、削除と取消、競合、最小幅、再起動 |
| 次回メモ | `node scripts/checklist-e2e.cjs` | 複数行メモ、チェック項目、保存と表示 |
| 初回設定・Hook 設定 | `node scripts/setup-e2e.cjs` | 一時 Codex/Claude 設定での連携操作 |
| 未登録プロジェクト検索 | `node scripts/search-e2e.cjs` | 合成履歴による検索操作 |
| 過去履歴取り込み | `node scripts/backfill-e2e.cjs` | 合成履歴の取り込みと表示 |

各スクリプトは標準で `dist/AI Work Hub Local.app` を使う。別のビルドは `AWH_APP` に匿名のテスト用アプリのパスを指定する。根拠は `scripts/e2e.cjs:10`、`scripts/running-e2e.cjs:10`、`scripts/checklist-e2e.cjs:10`、`scripts/setup-e2e.cjs:20`。

## データと設定の保護

- 画面試験の DB、作業フォルダ、AI 設定には合成データを使う。標準の試験は `/private/tmp` の一時領域を作り、自動収集を停止する。根拠は `scripts/e2e.cjs:6`、`scripts/running-e2e.cjs:7`、`scripts/checklist-e2e.cjs:7`。
- 設定変更の試験は一時設定だけを対象とする。実際の Hook 設定を fixture としてコピーしない。根拠は `scripts/setup-e2e.cjs:7`。
- `scripts/probe-codex.cjs`、`scripts/probe-collect.cjs`、`scripts/codex-e2e.cjs` は実際の AI 実行環境との連携調査用。通常の合成データによる回帰試験とは分け、実行前に参照先、起動する AI、出力内容を確認する。`scripts/codex-e2e.cjs:15` はインストール済みアプリを参照する。
- スクリーンショットやログに個人の作業パス、実際のタイトル、認証情報を含めない。終了後は試験アプリを閉じ、試験が出力した一時領域だけを片付ける。

## 最低限の確認と完了判定

- 対象画面に到達し、変更した要素が表示される。
- 主要操作が完了し、保存後と再起動後の状態が期待どおりになる。
- 入力拒否、空状態、確認操作のキャンセルを変更した場合はその経路も確認する。
- 収集範囲、停止中のプロジェクト、本文除外、イベント再送と逆順に影響する変更は対応する単体テストを確認する。
- DB 変更では旧版からの移行とバックアップ復元を検証する。根拠は `AGENTS.md:5`。
- UI を変更した場合はスクリーンショットと実画面の見た目も確認する。外部のデザイン正本が未指定の場合は対象タスクで基準を明記する。

実行できなかった画面試験を成功扱いにしない。必須の画面試験が未実施なら `QA` または `Blocked` にして、理由と残る確認をタスクに記録する。実行したコマンド、匿名データの概要、確認した操作と結果、アプリの終了を Completion に残す。

## UI-020 最後のプロンプト

ビルド後に匿名環境で `node scripts/prompt-e2e.cjs` を実行する。ChatGPT.app 同梱の Codex CLI とアプリ同梱の Claude Agent SDK が必要。自動生成した一時履歴で両社の詳細、長文展開、通知後の更新、再読み込み、履歴なし、停止、IPC の引数拒否、DB に本文が残らないことを確認する。

### UI-023 通知の許可案内

ビルド後に `node scripts/notification-guide-e2e.cjs` を実行する。匿名環境で実際の許可状態を読み、以降は許可要求と設定起動を置き換えて拒否、未決定、許可、失敗、非表示、最小幅を確認する。必要に応じて AWH_GUIDE_PREVIEW に画像の出力先を指定する。
