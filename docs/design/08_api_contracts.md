# 通信と操作契約

Web HTTP API は対象外。renderer と main の契約は Electron IPC。

- renderer は hub.call(op, args) を呼ぶ。args 省略時は空オブジェクト（`src/preload.cjs:2`）。
- channel は jp.logicraft.aiworkhub.local:request。正常応答は `{ ok: true, value }`、操作エラーは `{ ok: false }`（`src/main.cjs:460`）。
- 要求元の webContents、mainFrame、entry URL を検査し、許可されない要求元は拒否（`src/main.cjs:461`）。
- 変更通知は jp.logicraft.aiworkhub.local:changed。hub.onChange で購読（`src/preload.cjs:5`、`src/main.cjs:75`）。
- UI は ok が false の場合に操作エラーとして扱う（`src/ui.js:67`）。

操作名と引数の正本は src/main.cjs の request と src/store.cjs の action / mutate。契約変更時は main、preload、UI、関連テストの整合を確認する。Hook は provider と標準入力 JSON を使い、入力上限と登録範囲を確認する（`src/hook.cjs:3`）。
