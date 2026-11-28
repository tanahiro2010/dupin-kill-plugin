# Kill Process for dupin

macOS の実行中プロセスと待受ポートを検索し、選んだプロセスを終了する dupin Extension です。検索しただけではプロセスを終了しません。

## 機能

- `kill` — CPU 使用率上位 500 件のプロセスを表示。表示中は 10 秒ごとに更新
- `kill <pid>` — PID が完全一致するプロセスを表示
- `kill <name>` — 全プロセスから名前を大文字・小文字を区別せず部分一致で検索
- `kill port <port>` — 指定ポートの TCP / UDP を使用するプロセスを表示
- `kill cpu` / `kill memory` — CPU 使用率 / RSS の順で表示

各行には PID、CPU 使用率、RSS、ユーザーを表示します。実行ファイルの場所を取得できた場合は詳細にも表示し、コピーできます。

## インストール

最新の [GitHub Release](https://github.com/tanahiro2010/dupin-killprocess-plugin/releases/latest) から `kill-process-extension-<version>.zip` をダウンロードして展開し、そのフォルダを dupin に登録します。ソースから取得する場合は次の手順でもインストールできます。

```sh
git clone https://github.com/tanahiro2010/dupin-killprocess-plugin.git
dupin ext install ./dupin-killprocess-plugin
```

dupin の Settings → Extensions で Extension フォルダと **Kill Process** を有効にしてください。キーワード `kill` が別のコマンドや alias に使われている場合は、競合を解消してから登録してください。

## プロセス終了の安全策

**Terminate Process** を選ぶと dupin の確認を経て SIGTERM を送ります。終了後も同じプロセスが動いている場合に限り、別画面に **Force Terminate Process** を表示します。SIGKILL はこの Action を選び、もう一度確認した場合だけ送信します。

終了直前に UID、実行パス、起動時刻を再確認します。自分が所有するプロセスだけを対象とし、PID 1、`launchd`、dupin 自身は終了対象から外します。権限昇格や `sudo` は使いません。

## 権限

Extension は macOS 標準の `ps`、`lsof`、`id`、`kill` を、固定した引数でシェルを介さず実行します。dupin はこれらのプログラムを使う前に個別の許可を求めることがあります。ポート検索は `lsof` が見られる範囲のソケットに限られます。

## ソース構成

- `src/main.ts` — dupin の検索、一覧、Action を結び付ける entrypoint
- `src/parser.ts` — キーワード後の入力を検索モードに変換
- `src/process/provider.ts` — `ps`、`lsof`、`id`、`kill` の実行
- `src/process/parser.ts` — `ps` と `lsof` の機械向け出力を解析
- `src/process/resolver.ts` — 並べ替え、PID・ポートの照合、保護対象の判定
- `src/process/controller.ts` — UID とプロセス同一性を確認して終了操作
- `src/formatter.ts`、`src/types.ts` — 表示行の生成と共有データ型

## 開発と確認

Extension API の型定義は同梱の `dupin.d.ts` を使います。dupin が利用できる環境で次を実行してください。

```sh
dupin ext check .
dupin ext test .
dupin ext render . fixtures/search.json /tmp/kill-process.png
```

`fixtures/` の `exec` 応答はテスト用データです。fixture の再生では実際のプロセスやポートにコマンドを実行しません。
