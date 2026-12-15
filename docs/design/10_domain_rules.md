# ドメインルール

| ルール | 実装・テスト根拠 |
| --- | --- |
| 会話本文を収集せず、明示メタデータを保存 | `README.md:40`、`test/store.test.cjs:56`、`test/collect.test.cjs:12` |
| 登録範囲外と停止中は対象外 | `src/discovery.cjs:24` |
| 収集元プロジェクト、AI、完全な native ID で識別。手動の所属変更と収集元は独立 | `src/store.cjs:188` |
| 再送・遅延イベントで新しい実行・確認状態を壊さない | `src/store.cjs:300`、`test/store.test.cjs:75` |
| 親セッションと子セッションを混同しない | `test/store.test.cjs:139` |
| メモと所属変更の revision・冪等性を保護 | `test/store.test.cjs:166`、`test/store.test.cjs:208` |
| 部分的な収集失敗で既存データを消さない | `test/store.test.cjs:242` |
| 履歴登録は範囲・親子関係を検査し、失敗時は一括 rollback | `test/import.test.cjs:97`、`test/import.test.cjs:161` |

処理中は最後に観測した通知による表示。終了通知が届かないと残る場合がある（`README.md:38`）。開発タスクの状態遷移は docs/project/ の運用を参照する。

## 親スレッドの応答待ち

親の処理中は子の開始・終了で親を完了扱いにしない。サブスレッドの応答待ちを含め、実行中は過去の未確認結果を保持したまま「確認待ち」と要確認への掲載を保留する。親自身の終了時に未確認結果を表示する。承認要求は「承認待ち」として扱う。

### Claude Code のバックグラウンド作業

[Stop 入力仕様](https://code.claude.com/docs/en/hooks#stop-input) の background_tasks が進行中の作業を含む親の Stop は中間通知とする。親を処理中に保ち、未確認結果を追加しない。最後の作業がなくなった親の Stop で結果を登録する。空配列・項目なしの通常終了は従来どおり。予定だけの session_crons は含めない。作業の説明、コマンド、識別子は保存しない。再送で終了したターンを処理中に戻さない。

Codex 親セッションで Stop がなくても SessionEnd で処理中を解除する。結果・未読は追加しない。起動時にも保存済み通知から同じ補正を行う。別ターン・古い時刻・再送で新しい処理を解除しない。ターン ID と発生時刻がない場合は受信順を使う。
