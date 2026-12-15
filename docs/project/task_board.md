# AI Work Hub Local 開発タスク

[運用手順](README.md) · [対象フェーズ](milestones.md) · [実行依頼文](codex_task_prompt_template.md)

| ID | Status | Priority | Epic | Area | Title | Dependencies | Task file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| SETUP-001 | Done | P0 | OPS | docs | 仕様と検証手順を開発台帳に結び付ける | None | [個票](tasks/SETUP-001_workflow.md) |
| QA-001 | Ready | P0 | DATA | collection | 収集範囲と本文除外のテスト対応を確認する | SETUP-001 | [個票](tasks/QA-001_collection.md) |
| QA-002 | Ready | P1 | DATA | store | イベント順序と復元のテスト対応を確認する | SETUP-001 | [個票](tasks/QA-002_store.md) |
