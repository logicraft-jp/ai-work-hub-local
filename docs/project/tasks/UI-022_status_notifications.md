# UI-022 セッション状態のデスクトップ通知

Status: Done

Priority: P1

Area: sessions

Phase: 個別追加要件

Epic: UI

Owner: Codex

## Goal

起動中の AI セッションの状態変化を Mac の通知で把握する。

## Spec Links

[通知仕様](../../design/17_status_notifications.md)

## Test Result Links

not applicable（追加依頼）

## Design Source

macOS 標準通知。実装前に src/main.cjs の monitor と showSession、src/store.cjs の ingest と再送・逆順制御を確認した。アプリ内配置変更なし。

## Dependencies

None

## Scope

遷移記録、通知、クリック、単体・匿名ビルド試験、移行・復元。

## Out of Scope

実際の OS バナー表示、外部サービスへの通知。

## Acceptance Criteria

- [x] 2社の開始・承認待ち・完了・終了を通知し、短時間の変化も保持する。
- [x] 初期履歴・再送・逆順・停止した範囲を通知せず、本文・タイトル・パスを出さない。
- [x] クリックで対象を開き、通知の失敗で収集が止まらない。

## Verification

- [x] 匿名 npm test、ビルド、Notification を置換したビルド後の結合試験。
- [x] 旧スキーマ移行・バックアップ復元。

## Completion

2026-12-24。受理した観測に通知状態を保存し、起動後の変化だけを順に表示する。Mac 標準通知の本文は AI 名と状態だけで、音は鳴らさない。クリックで対象の詳細を開く。

匿名環境の npm test 151 件が成功。旧版移行 fixture を版10へ更新し、版9のバックアップ復元と移行も確認。npm run build と、Notification.show を置換した notifications-e2e が成功。初期抑制、2社の短時間遷移、クリック、停止を確認し、試験アプリを終了した。

実際の OS バナー表示、macOS の通知許可、集中モードでの表示は未検証。通知 API が失敗しても収集を継続する。

## Notes

WAL の作成・削除を監視すると接続の開閉が監視を再発火させるため、通知は独立した500ms周期で確認する。最初の結合試験ではこの監視ループで待機が発生し、WAL監視を外して解消した。クリックの試験セレクターを既存画面の .row.current .session に修正した。
