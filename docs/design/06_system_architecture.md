# システム構成

Electron main がウィンドウ、OS 操作、SQLite、連携診断、収集を担当する。renderer はローカル HTML を表示し、preload の hub API から main に要求する（`src/main.cjs:48`、`src/main.cjs:456`、`src/preload.cjs:1`）。

| 境界 | 実装 |
| --- | --- |
| ウィンドウと要求受付 | `src/main.cjs:48`、`src/main.cjs:460` |
| 永続化と業務操作 | `src/store.cjs:45` |
| Hook 受信 | `src/hook.cjs:3` |
| 過去履歴収集 | `src/collect.cjs:11` |
| 登録範囲と停止設定 | `src/discovery.cjs:4`、`src/discovery.cjs:24` |
| UI | `src/index.html:1`、`src/ui.js:625` |

画面は file URL から読み込む。renderer の外部ネットワークリクエストと権限要求を拒否する（`src/main.cjs:450`）。AI 連携は専用モジュールを介する。今回外部製品の現行 API 仕様は検証していない。
