# SETUP-001 仕様と検証手順を開発台帳に結び付ける

Status: Done

Priority: P0

Area: docs

Phase: 既存動作の保護と検証運用

Epic: OPS

Owner: Codex

## Goal

開発者が仕様から検証手順をたどり、Codex に次の1件を依頼できるようにする。

## Spec Links

- [対象仕様](../../design/00_spec_inventory.md)
- [受入テスト](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（外部 QA 指摘なし）

## Design Source

not applicable（文書のみ）

## Dependencies

None

## Scope

既存の開発ルールにキットを統合し、設計文書、運用手順、台帳と個票を作る。

## Out of Scope

アプリ、DB、テストコード、依存パッケージの変更。

## Acceptance Criteria

- [x] 既存の保護条件が残り、仕様・検証方法・実行依頼文を参照できる。
- [x] 台帳と個票が一致し、依存解放後に次の1件を選べる。

## Verification

- [x] [検証環境](../tooling.md)を確認し、匿名環境で npm test を実行する。
- [x] 文書リンク、状態、依存関係、次の候補を照合する。

ビルド・画面試験は not applicable（文書のみ）。

## Completion

- 完了日・変更内容：2026-12-15。開発ルール、設計仕様、台帳、個票と検証手順を整備。
- 検証結果：匿名環境で npm test 86件成功、失敗・スキップ0件。文書のリンクと台帳・個票の状態を照合。次の候補は QA-001。
- QA 指摘：not applicable
- 残リスク：既存試験が保護条件をどこまで確認するかは QA-001 と QA-002 で整理する。
- commit / PR：導入分を main に直接コミット。PR なし。

## Notes

キットの Web・モバイル向け手順は macOS デスクトップ向けに調整する。
