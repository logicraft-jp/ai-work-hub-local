# ナビゲーション

ローカルの単一 HTML を読み込む。Web の URL route と認証ガードは対象外（`src/main.cjs:19`、`src/main.cjs:73`）。

UI は view、selected、detail、query、filter を使う。navigate は表示先と選択を設定し、検索をリセットして再描画する（`src/ui.js:676`）。一覧・詳細、設定、フォルダ表示は UI 内の状態で切り替える（`src/ui.js:590`、`src/ui.js:614`、`src/ui.js:625`）。

検索、次回メモ、完了履歴は dialog を使う（`src/index.html:28`、`src/index.html:91`、`src/index.html:112`）。遷移変更時は戻り先、選択対象、絞り込み、閉じ方、フォーカスを受入条件に記載する。

UI-012 メニューバーの未読行から本体の未読へ移り、検索とフィルターを解除する。狭幅の「一覧」で未読一覧に戻る。編集中のダイアログは閉じず、閉じられてから遷移。対象行を表示範囲に入れ、詳細にフォーカスする。
