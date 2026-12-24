# 通信と操作契約

Web HTTP API は対象外。renderer と main の契約は Electron IPC。

- renderer は hub.call(op, args) を呼ぶ。args 省略時は空オブジェクト（`src/preload.cjs:2`）。
- channel は jp.logicraft.aiworkhub.local:request。正常応答は `{ ok: true, value }`、操作エラーは `{ ok: false }`（`src/main.cjs:460`）。
- 要求元の webContents、mainFrame、entry URL を検査し、許可されない要求元は拒否（`src/main.cjs:461`）。
- 変更通知は jp.logicraft.aiworkhub.local:changed。hub.onChange で購読（`src/preload.cjs:5`、`src/main.cjs:75`）。
- UI は ok が false の場合に操作エラーとして扱う（`src/ui.js:67`）。

操作名と引数の正本は src/main.cjs の request と src/store.cjs の action / mutate。契約変更時は main、preload、UI、関連テストの整合を確認する。Hook は provider と標準入力 JSON を使い、入力上限と登録範囲を確認する（`src/hook.cjs:3`）。

UI-003 では sessions に statusRevision（状態変更または手動で未読に戻した回数）と unread（真偽値）を返す。markRead({id, statusRevision}) は表示した回数まで既読にする。新しい変更を消さず、不正入力は操作エラーとする。成功時は更新後の状態を再取得する。

UI-005 の markUnread({id}) は既読の対象だけ未読に戻し、{revision} を返す。既に未読なら同じ値を返す。不正な ID は操作エラー。画面は成功後に状態を再取得する。

## DATA-001

unlinkProject({id}) は登録 ID を検証し、メイン側の確認後に DB 操作 unlinkProject({id}) を実行する。成功時 {unlinked:true}、取消時 {unlinked:false}、不明 ID は PROJECT_NOT_FOUND。パス指定での削除は受け付けない。

UI-006 の deleteTask({id, expectedRevision}) は指定のタスクが存在し版が一致した場合のみ1件を削除し {id} を返す。存在しない ID、版の不一致や欠落は操作エラーとし変更しない。task の title は内部の改行を保持する。

UI-007 は既存の task({id, title, expectedRevision}) を使い、編集開始時の版で内容だけを更新する。削除済み・版不一致では更新しない。

UI-008 の reorderTasks({sessionId, expectedIds, ids}) は全体（sessionId は null）または指定セッションの現在順が expectedIds と一致し、ids がその並べ替えの場合のみ更新して {ok:true} を返す。対象外・不足・重複・順序競合は操作エラーとし部分更新しない。本文や進捗、版は変更しない。

UI-009 は task で done に遷移する時（done での新規登録を含む）に同一トランザクションで sort_order を最大値の次に設定する。版競合では状態・順序とも変更しない。

## UI-010 常駐表示

本体の desktopPanel でパネルを開閉する。専用画面は desktop.call(op, args) を使い、専用の webContents・mainFrame・URL を確認する。成功時は表示用データ、失敗時は Promise の拒否。変更時は desktop.onChange から再取得する。起点は `src/desktop-preload.cjs:1` と `src/desktop-controller.cjs:184`。

- 共通の state、pin({key})、mini({enabled})、show。key は未完了の候補または自動選択を表す null。
- パネルの markRead({id, statusRevision}) は現在の未読と表示版が一致するときだけ受け付け、要確認は維持する。close でパネルを隠し、quit で終了する。
- ミニ専用の fold({folded}) で1行表示を切り替える。ミニからの確認操作は拒否する。

UI-012 パネル専用 openSession({id,statusRevision}) は未読行と版を照合し、本体の hub.onSession へ対象だけ通知する。対象外・古い版は拒否する。

UI-015 では state.groups は {projectId, project, items} の配列。items は並べ替えた既存候補。ミニ専用 fold は展開時に内容の高さ height（正の整数）を指定可能。画面内の上限で制限する。

UI-016 で desktop の state に projectOptions（収集中の登録先の projectId と project の配列）を追加する。表示先の選択と検索はパネル内のみ。固定には既存の pin を使う。

UI-017 ミニ専用 taskStatus({key, revision, status}) は現在の未完了タスク候補と版が一致し、status が todo / doing / done のときだけ状態を更新し、最新の state を返す。タスク候補に revision と status を含める。対象外・競合・不正値は拒否して画面に知らせる。

## UI-018 タイトルのコピー

本体と常駐画面の既存チャネルで copyTitle({text}) を受ける。送信元検査後、本体はセッション表示名またはタスク名、パネルは表示対象のセッション名または作業名、ミニは作業名と完全一致する文字列のみ Electron のクリップボードへ書き込む。成功時は本体が {ok:true}、常駐画面は値なし。対象外や書き込み失敗は本体が {ok:false}、常駐画面は拒否。DB 更新・再描画は行わない。

## UI-019 常駐画面の copyTitle

常駐画面の作業候補に sessionTitle を追加。関連作業ではタスク名・メモ本文に代えて現在の候補の sessionTitle と照合する。セッション行は本体と共通の表示名を使用。停止中の収集元は候補に含めない。

## UI-020

本体専用 lastPrompt({id}) は内部セッション ID から収集元・範囲を照合し、取得前後とも許可された場合だけ最新の利用者テキスト（string）を返す。履歴なし・対象外・取得失敗は null。引数不正は操作エラー。状態通知や既読変更はしない。

## UI-021 デスクトップ起動

両画面の openDesktop は内部セッション id のみを受け付ける。常駐画面は現在の表示候補に限定。main で登録・収集元の停止状態、provider と namespace の一致、UUID を再確認し codex://threads/{UUID} または claude://resume?session={UUID} を開く。本文・フォルダは渡さない。失敗は既存の各 IPC の失敗形式で通知し、CLI を自動実行しない。

UI-024 本体の task は関連を変更する場合に projectId と sessionId を同時に指定し、関連先の現在の所属と照合する。linkTasks は {sessionId, projectId, tasks: [{id, expectedRevision}]} を受け、同一所属または未所属の未関連タスクだけを一括更新し {ok:true} を返す。空・重複・競合・所属不一致では全件変更せず操作エラーとする。

## UI-025 ミニから本体への移動

ミニ専用の openWorkSession({key,id}) は最新の作業候補のキーと関連先セッション ID の両方を照合する。未関連、付け替え、候補外、送信元違いは拒否する。成功時は本体へ {id,statusRevision,view:"all"} を送り、ミニへ現在の state を返す。版は main が移動要求時のセッションから取得する。パネル専用の openSession は変更しない。
