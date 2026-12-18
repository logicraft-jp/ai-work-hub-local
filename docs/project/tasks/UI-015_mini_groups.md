# UI-015 ミニ表示をプロジェクト別に集約

Status: Done

Priority: P1

Area: desktop

Phase: 個別追加

Epic: UI

Owner: Codex

## Goal

本体の選択に関係なくプロジェクトごとの作業を確認する。

## Spec Links

[常駐表示](../../design/16_desktop.md)・[IPC](../../design/08_api_contracts.md)

## Test Result Links

not applicable

## Design Source

LOCAL-007。着手前に承認済みの3プロジェクト6件の見本、src/desktop.js:113 と src/desktop-controller.cjs:89 の単一表示と固定サイズを確認。色印と作業種別、グループ別の開閉を採用。

## Dependencies

UI-013

## Scope

候補の集約、ミニ表示、サイズ調整、自動選択、検証と手順。

## Out of Scope

DB・収集の変更。

## Acceptance Criteria

- [x] 未着手を含む優先順、固定と他グループの両立、件数と個別開閉、全体折りたたみ、0件表示。

## Verification

- [x] 匿名環境で npm test、ビルド、常駐とミニ画面試験、画像確認。

## Completion

2026-12-19 プロジェクト別表示と高さ調整を実装。匿名環境で npm test 141件、npm run build、node scripts/mini-e2e.cjs、node scripts/desktop-e2e.cjs 成功。3組6件の初期表示、全展開、全体折りたたみ、固定の画像を確認。24件のスクロール、無効な高さの拒否、収集停止・再開と再起動を検証。従来の1件前提の画面試験を空表示と先頭作業に分けて再試験。旧版を退避しインストール、署名・ソース一致・起動を確認。実データの表示内容と複数モニター間の移動は未確認。QA指摘・後続依存・commit・PRなし。

## Notes

DB変更なし。
