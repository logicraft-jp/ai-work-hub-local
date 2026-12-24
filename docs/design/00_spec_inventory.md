# 仕様インベントリ

更新日 2026-12-15。AI Work Hub Local の既存動作保護と検証運用整備を対象とする。

本ディレクトリを開発仕様の正本とする。今回の既存動作の記録は実装とテストを根拠とし、将来の要求は未確定。仕様変更時は対象文書とタスクを先に更新する。外部デザイン資料は未確認。

| 領域 | 文書 |
| --- | --- |
| 範囲・未決事項 | [01_phase_scope.md](01_phase_scope.md)、[00_open_questions.md](00_open_questions.md) |
| 画面・共通 UI | [04_screen_specifications.md](04_screen_specifications.md)、[05_component_definitions.md](05_component_definitions.md) |
| 構成・DB・通信 | [06_system_architecture.md](06_system_architecture.md)、[07_database_schema.md](07_database_schema.md)、[08_api_contracts.md](08_api_contracts.md) |
| 権限・業務ルール | [09_auth_and_permissions.md](09_auth_and_permissions.md)、[10_domain_rules.md](10_domain_rules.md) |
| 遷移・文言・外観 | [11_navigation_and_routes.md](11_navigation_and_routes.md)、[12_validation_error_copy.md](12_validation_error_copy.md)、[13_assets_and_design_tokens.md](13_assets_and_design_tokens.md) |
| 検証・配布 | [14_acceptance_tests.md](14_acceptance_tests.md)、[15_env_deployment.md](15_env_deployment.md) |

Electron の macOS アプリ、HTML/CSS/JavaScript renderer、CommonJS main、SQLite を使用する。依存関係は `package.json:1` と lockfile が正本。Web サーバー、モバイルアプリ、クラウドホスティングは対象外。

主要機能はプロジェクト登録、セッション一覧、処理中表示、メモ、次回指示と完了履歴、アプリ内タスク、連携診断、過去履歴取り込み（`README.md:5`、`src/store.cjs:29`）。日時は端末のローカル時刻で ja-JP 表示とする（`src/ui.js:22`）。

個別追加仕様 [常駐表示](16_desktop.md)（UI-010）

個別追加仕様 [セッション状態の通知](17_status_notifications.md)（UI-022）
