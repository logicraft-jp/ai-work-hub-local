# QA-001 収集範囲と本文除外のテスト対応を確認する

Status: Ready

Priority: P0

Area: collection

Phase: 既存動作の保護と検証運用

Epic: DATA

Owner: Codex

## Goal

収集対象外の情報が取り込まれないことを、どの試験で確認できるか明らかにする。

## Spec Links

- [対象仕様](../../design/10_domain_rules.md)
- [受入テスト](../../design/14_acceptance_tests.md)

## Test Result Links

not applicable（外部 QA 指摘なし）

## Design Source

not applicable（文書のみ）

## Dependencies

SETUP-001

## Scope

test/collect.test.cjs、test/history-sync.test.cjs、test/store.test.cjs と関連試験を読み、受入テスト文書に対応表を追記する。

## Out of Scope

アプリ、DB、テストコード、依存パッケージの変更。

## Acceptance Criteria

- [ ] 登録範囲外、シンボリックリンク逸脱、停止中の子プロジェクト、会話本文の除外を各1行以上で扱う。
- [ ] 各条件にテスト名・参照位置・検証内容または未検証の理由を記録し、不足があれば Notes に残す。

## Verification

- [ ] [検証環境](../tooling.md)を確認し、匿名環境で npm test を実行する。
- [ ] 対応表の各行を実際のアサーションと照合し、試験結果と照らし合わせる。

ビルド・画面試験は not applicable（文書のみ）。

## Completion

- 完了日・変更内容：未完了
- 検証結果：未実行
- QA 指摘：not applicable
- 残リスク：未確認
- commit / PR：なし

## Notes

SETUP-001 の完了後に着手可能。
