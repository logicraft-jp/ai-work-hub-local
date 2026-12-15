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
