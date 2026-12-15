# QA-002 イベント順序と復元のテスト対応を確認する

Status: Ready

Priority: P1

Area: store

Phase: 既存動作の保護と検証運用

Epic: DATA

Owner: Codex

## Goal

イベントの再送・逆順とデータ復旧について、既存の試験で保証できる範囲を明らかにする。

## Spec Links

- [対象仕様](../../design/07_database_schema.md)
- [受入テスト](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（外部 QA 指摘なし）

## Design Source

not applicable（文書のみ）

## Dependencies

SETUP-001

## Scope

test/store.test.cjs と関連試験を読み、受入テスト文書の永続化に関する項目に対応表を追記する。

## Out of Scope

アプリ、DB、テストコード、依存パッケージの変更。

## Acceptance Criteria

- [ ] 重複通知、古い終了通知、旧版移行、バックアップ復元の各条件を扱う。
- [ ] 各条件にテスト名・参照位置・確認できた状態を残し、未検証の移行経路を区別する。

## Verification

- [ ] [検証環境](../tooling.md)を確認し、匿名環境で npm test を実行する。
- [ ] 移行元バージョンと復元後の確認項目をテストコードおよび実行結果と照合する。

ビルド・画面試験は not applicable（文書のみ）。

## Completion

- 完了日・変更内容：未完了
- 検証結果：未実行
- QA 指摘：not applicable
- 残リスク：未確認
- commit / PR：なし

## Notes

SETUP-001 の完了後に着手可能。
