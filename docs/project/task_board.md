# AI Work Hub Local 開発タスク

[運用手順](README.md) · [対象フェーズ](milestones.md) · [実行依頼文](codex_task_prompt_template.md)

| ID | Status | Priority | Epic | Area | Title | Dependencies | Task file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| SETUP-001 | Done | P0 | OPS | docs | 仕様と検証手順を開発台帳に結び付ける | None | [個票](tasks/SETUP-001_workflow.md) |
| QA-001 | Ready | P0 | DATA | collection | 収集範囲と本文除外のテスト対応を確認する | SETUP-001 | [個票](tasks/QA-001_collection.md) |
| QA-002 | Ready | P1 | DATA | store | イベント順序と復元のテスト対応を確認する | SETUP-001 | [個票](tasks/QA-002_store.md) |
| UI-001 | Done | P1 | UI | renderer | 一覧でプロジェクトを色分けする | None | [個票](tasks/UI-001_project_colors.md) |
| UI-002 | Done | P1 | UI | renderer | RGB・HEX でプロジェクト色を指定する | UI-001 | [個票](tasks/UI-002_custom_colors.md) |
| FIX-001 | Done | P1 | DATA | store | 子の応答待ち中に親を処理中と表示する | SETUP-001 | [個票](tasks/FIX-001_parent.md) |
| FIX-002 | Done | P1 | DATA | store | Claude Code のバックグラウンド作業中は親の終了を保留する | FIX-001 | [個票](tasks/FIX-002_background.md) |
| UI-003 | Done | P1 | UI | sessions | ステータス変更後の未読通知 | None | [個票](tasks/UI-003_unread.md) |
| UI-004 | Done | P1 | UI | renderer | 各セッション行の未読表示を強調する | UI-003 | [個票](tasks/UI-004_row_unread.md) |
| UI-005 | Done | P1 | UI | sessions | 右クリックで未読に戻す | UI-004 | [個票](tasks/UI-005_mark_unread.md) |
| FIX-003 | Done | P1 | DATA | store | Codex の SessionEnd で処理中を解除する | FIX-002 | [個票](tasks/FIX-003_session_end.md) |
| DATA-001 | Done | P1 | DATA | store | プロジェクトの連携解除 | None | [個票](tasks/DATA-001_unlink.md) |
| FIX-004 | Done | P1 | UI | sessions | 履歴未確認の Codex を保留する | FIX-003 | [個票](tasks/FIX-004_pending.md) |
| UI-006 | Done | P1 | UI | tasks | タスクの複数行入力と削除 | None | [個票](tasks/UI-006_tasks.md) |
| UI-007 | Done | P1 | UI | tasks | 登録済みタスクの内容を編集する | UI-006 | [個票](tasks/UI-007_edit_tasks.md) |
| UI-008 | Done | P1 | UI | tasks | タスクのドラッグ並べ替え | UI-007 | [個票](tasks/UI-008_task_order.md) |
| UI-009 | Done | P1 | UI | tasks | 完了にしたタスクを末尾へ移動 | UI-008 | [個票](tasks/UI-009_done_last.md) |
| UI-010 | Done | P1 | UI | desktop | メニューバー、戻る作業、前回からの変化 | None | [個票](tasks/UI-010_desktop.md) |
| UI-011 | Done | P1 | UI | desktop | メニューバーとパネルで未読を優先 | UI-010 | [個票](tasks/UI-011_unread.md) |
| UI-012 | Done | P1 | UI | desktop | メニューバーの未読行から本体詳細へ移動 | UI-011 | [個票](tasks/UI-012_jump.md) |
| UI-013 | Done | P1 | UI | desktop | 処理中だけを上部に集約 | UI-012 | [個票](tasks/UI-013_running.md) |
| UI-014 | Done | P1 | UI | sessions | ダブルタップで未読に戻す | UI-005 | [個票](tasks/UI-014_double_click.md) |
| UI-015 | Done | P1 | UI | desktop | ミニ表示をプロジェクト別に集約 | UI-013 | [個票](tasks/UI-015_mini_groups.md) |
| UI-016 | Done | P1 | UI | desktop | 戻る作業のプロジェクト切り替え | UI-015 | [個票](tasks/UI-016_panel.md) |
| UI-017 | Done | P1 | UI | desktop | ミニでの状態変更と未読5件表示 | UI-016 | [個票](tasks/UI-017_mini_status.md) |
| UI-018 | Done | P1 | UI | renderer | 3画面でタイトルをコピー | UI-017 | [個票](tasks/UI-018_copy_title.md) |
| UI-019 | Done | P1 | UI | desktop | メニューとミニからセッション名をコピー | UI-018 | [個票](tasks/UI-019_session_copy.md) |
| UI-020 | Done | P1 | UI | sessions | 最後のプロンプト表示 | UI-019 | [個票](tasks/UI-020_prompt.md) |
| UI-021 | Done | P1 | UI | sessions | デスクトップで会話を開く | UI-020 | [個票](tasks/UI-021_open_desktop.md) |
| UI-022 | Done | P1 | UI | sessions | セッション状態のデスクトップ通知 | None | [個票](tasks/UI-022_status_notifications.md) |
| UI-023 | Done | P1 | UI | desktop | Macの通知許可を案内する | UI-022 | [個票](tasks/UI-023_notification_permission.md) |
| UI-024 | Done | P1 | UI | renderer | タスクの所属と関連セッション | UI-007 | [個票](tasks/UI-024_task_links.md) |
| UI-025 | Done | P1 | UI | desktop | ミニの作業から本体の関連セッション詳細を開く | UI-012, UI-019, UI-024 | [個票](tasks/UI-025_mini_detail.md) |
| FIX-005 | Done | P1 | DATA | store | Claude の SessionEnd で処理中を解除する | FIX-003 | [個票](tasks/FIX-005_claude_end.md) |
