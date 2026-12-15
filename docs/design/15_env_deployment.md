# 環境とビルド・配布

対応環境の正本は `README.md:12`。確認済みの開発環境は Apple Silicon Mac、Node.js 26、npm、Xcode Command Line Tools。依存バージョンは lockfile に従う。

既定データは利用者の Application Support 配下に保存する。AWH_LOCAL_DIR で切り替え可能（`src/paths.cjs:1`）。画面試験は匿名の一時ディレクトリを使い、AWH_LOCAL_NO_SCAN=1、AWH_CODEX_HOME、AWH_CLAUDE_CONFIG_DIR で収集と AI 設定を分離する（`scripts/checklist-e2e.cjs:7`）。個人の実パスを公開文書に記録しない。

npm ci、npm test、npm run build が基本手順（`README.md:22`）。build は Electron.app を複製し、ソース・本番依存を配置し、アイコン生成と簡易署名を行う（`scripts/build.sh:8`）。成果物は dist/AI Work Hub Local.app。

現行版は簡易署名の開発版で、Apple 公証付き配布版は未提供（`README.md:14`）。アプリ更新は終了・バックアップ後に行い、アプリのパスを参照する連携設定を確認する（`README.md:32`）。クラウド deploy、staging、seed アカウントは対象外。移行・復元検証は 07_database_schema.md に従う。
