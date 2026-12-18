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
