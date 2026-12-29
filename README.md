# MAJAN LEAGUE 日程調整・戦績

仲間内の麻雀リーグのための Web サイトです。開催日の出欠を集め、半荘ごとのポイントを記録して、シーズンの順位を表示します。利用者はログイン不要です。

**公開ページ：** https://watanabe-pm.github.io/mahjong/

![MAJAN LEAGUE](images/bg.png)

## 主な機能

- **日程調整**：候補日ごとに ○△× で回答でき、いちばん集まりやすい日を BEST と表示します
- **戦績の記録**：4 人の最終ポイントを半荘ごとに記録します。3 人分を入れると、残り 1 人は自動で計算します（書き込みには合言葉が必要）
- **ランキング**：今シーズンの累計ポイントから順位を表示します
- **対局履歴**：開催日ごとに、その日の順位表と半荘ごとの結果を表示します
- **過去のシーズン**：成績ページでシーズンを切り替えると、そのシーズンの順位と対局履歴を表示します
- **ルール**：リーグのルールとポイントの計算方法を掲載します

## 使用技術

- 画面：HTML / CSS / JavaScript（フレームワークとビルドは不要）
- 公開：GitHub Pages
- サーバー：Google Apps Script（GAS）
- データの保存先：Google スプレッドシート

```
[ブラウザ] 各 .html / js/ / css/（GitHub Pages）
     │  fetch（GET：一覧 / POST：保存・編集・削除）
     ▼
[Google Apps Script] gas/Code.gs（ウェブアプリ）
     │
     ▼
[Google スプレッドシート] answers / games / config / log シート
```

## ファイル構成

| ファイル | 役割 |
| --- | --- |
| `index.html` / `js/home.js` | ホーム（開催予定・ランキング） |
| `schedule.html` / `js/schedule.js` | 日程調整 |
| `results.html` / `js/results.js` | 成績（タブと通信） |
| `js/results-history.js` | 成績：シーズンの切り替え・順位表・対局履歴 |
| `js/results-record.js` | 成績：ポイントの記録・名前の追加と編集 |
| `rules.html` | ルール |
| `js/common.js` | 設定（`GAS_URL`・候補日）と共通処理 |
| `js/scoring.js` | 順位・集計 |
| `css/style.css` / `images/` | 見た目・ヘッダー画像 |
| `gas/Code.gs` | データの読み書き（Apps Script に貼り付けて使う） |
| `tests/` | テスト |
| `docs/` | 構築手順・運用・仕様メモ |

## 開発

テストには Node.js（18 以降）が必要です。追加パッケージのインストールは要りません。

```sh
node --test
```

手元で画面を開いた場合も、`js/common.js` の `GAS_URL` に設定した本番のデータを読み書きします。書き込みを試すときは、テスト用のスプレッドシートと GAS を用意して、`GAS_URL` を差し替えてください。

## セットアップ

新しく構築するときの流れです。詳しくは [構築手順](docs/setup.md) を見てください。

1. スプレッドシートを作り、Apps Script に `gas/Code.gs` を貼り付けて `setup` を実行する
2. スクリプト プロパティ `GAMES_PASSCODE` に戦績の合言葉を設定する
3. ウェブアプリとしてデプロイし、URL を `js/common.js` の `GAS_URL` に設定する
4. GitHub Pages で公開する

## ドキュメント

- [構築手順](docs/setup.md)
- [運用](docs/operation.md)
- [仕様メモ](docs/spec.md)
