# DB スキーマと移行

SQLite の hub.sqlite を使用する。schema version は 10（`src/store.cjs:6`）。列と制約の正本は `src/store.cjs:26`。

| テーブル | 責務 |
| --- | --- |
| excluded_paths | v8 で追加。自動再収集を防ぐパスの SHA-256 ハッシュ |
| projects | プロジェクトと一意のパス |
| sessions | 収集元プロジェクト、AI、native ID の組み合わせで一意。所属、作業フォルダ、種別、親 ID、状態、revision、メモを保持 |
| observations / runs | 受信イベントと実行状態。v10 の notification_status は受理時の通知状態だけを記録し、会話本文を含まない |
| results / reviews | 結果と確認済み revision |
| note_versions / pending_next / completed_next | メモ版、次回指示、完了履歴 |
| tasks | アプリ内タスク。todo / doing / done |
| connections / moves / mutations | 連携状態、所属変更の取消、冪等性 |

アプリ内 tasks と開発用 docs/project/tasks/ は用途が異なる。

外部キー、WAL、同期書き込みと transaction を使用する（`src/store.cjs:59`、`src/store.cjs:148`）。未知の新しい schema は拒否する。旧版移行は事前バックアップ後に transaction 内で行う（`src/store.cjs:62`）。復元はバックアップ配下から検査し、復元前の回復用コピーを残す（`src/store.cjs:464`）。

v5 で収集元ごとの重複を統合し、v6 で種別と親 ID を追加する。移行処理は `src/store.cjs:94`、統合処理は `src/merge-sessions.cjs:5`、移行と復元の試験は `test/session-merge.test.cjs` と `test/identity.test.cjs` を参照。

DB 変更時は空 DB、対応する旧版 DB、移行失敗、バックアップ復元を匿名 fixture で検証する。既存の関連テストは `test/store.test.cjs:40`、`test/store.test.cjs:263`、`test/store.test.cjs:280`、`test/store.test.cjs:342`。

UI-003 で v7 に移行する。sessions.status_revision と read_status_revision は 0 から開始し、旧データや履歴取得のみでは未読にしない。初回の unknown からの遷移を含め、保存された status が変わった場合に前者を増やす。UI-005 では既読から手動で未読に戻す場合も前者を増やし、古い既読操作との競合を防ぐ。スキーマは v7 のまま。

## DATA-001 連携解除

対象の収集元セッション、メモ・履歴、イベント、タスク、接続、関連する操作記録と登録を同一トランザクションで削除する。他の収集元のセッションは元の所属に戻す。別登録の子は保護する。解除パスはハッシュだけを除外判定用に保持し、親経由の自動再収集を防ぐ。同じフォルダの明示的な再登録で除外を解除する。既存バックアップは変更しない。プロジェクト配下のファイル操作は禁止。
再送防止のため、対象を特定するデータを含まないリビジョン番号のみの操作結果は保持する。

UI-008 で v9 に移行し tasks.sort_order に表示順を保存する。移行時は従来の rowid 降順を保つ。バックアップからの復元で並び順も復元する。
