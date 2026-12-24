# セッション状態のデスクトップ通知

UI-022 の個別依頼。AI Work Hub 起動中に受理した Codex・Claude Code の処理中、承認待ち、応答完了、終了を Mac の通知で知らせる。

- 通知本文は AI 名と状態だけ。会話本文、タイトル、作業パスは表示しない。通知音は鳴らさない。
- 新規の入力開始も通知する。起動前のイベント、SessionStart、履歴取得、同じ状態の再送、古いイベントは通知しない。
- 受理時の遷移を observations に記録し、短時間の開始・完了も順に通知する。通常の状態変更と、有効な SessionEnd を対象にする。
- 起動時の末尾を基準にし、復元時も基準を再設定する。停止・除外・解除した収集範囲の通知は出さない。
- 通知をクリックすると本体の対象セッションを開く。既読化は既存の詳細表示規則に従う。
- 通知の表示許可と集中モードは macOS に従う。通知失敗は収集を止めない。

画面の基準は macOS 標準通知。アプリ内の画面配置変更はない。Electron 公式 Notification API の title、body、silent、click、failed を使用する。https://www.electronjs.org/docs/latest/api/notification

## UI-023 通知の許可案内

本体ヘッダー直下に、通知拒否時は設定への案内、未決定時は許可を求めるボタンを表示する。起動時とフォーカス復帰時に再確認し、許可済み・取得不能時は非表示。閉じると同じ画面では再表示しない。設定変更と初回の許可要求は本人の操作に委ねる。開けない場合は手順を示す。
本体専用 IPC は notificationStatus と requestNotifications が denied / undetermined / granted / unknown を返し、openNotificationSettings は固定の通知設定を開き成否を真偽値で返す。外部入力でURLを指定できない。
