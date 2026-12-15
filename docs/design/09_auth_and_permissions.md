# 権限と収集境界

クラウドアカウント認証・ロール管理はこのローカルアプリの対象外。利用者の OS 権限と登録した収集範囲で動作する。

- renderer は sandbox と contextIsolation を有効にし、nodeIntegration を無効にする（`src/main.cjs:55`）。
- 新規ウィンドウ、画面遷移、権限要求、renderer の外部通信を拒否（`src/main.cjs:62`、`src/main.cjs:450`）。
- DB ディレクトリは 0700、DB ファイルは 0600。シンボリックリンク DB を拒否（`src/store.cjs:45`）。
- 登録モード、実パス、最長一致の所属、停止中プロジェクトを確認して収集を判定（`src/discovery.cjs:24`）。
- Hook 設定追加は利用者が内容を確認して行う（`README.md:36`）。

認証情報、実 DB、実セッション、個人の作業パスを文書・fixture に含めない（`AGENTS.md:4`）。収集・連携変更では登録外、停止中、親子パス、シンボリックリンクを検証する。
