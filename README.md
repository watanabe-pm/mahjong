# MAJAN LEAGUE 日程調整・戦績

仲間内の麻雀リーグのための Web サイトです。開催日の出欠を集め、半荘ごとのポイントを記録して、シーズンの順位を表示します。利用者はログイン不要です。

**公開ページ：** https://watanabe-pm.github.io/mahjong/

![MAJAN LEAGUE SEASON 2026](images/bg.png)

## 主な機能

- **日程調整**：候補日ごとに ○△× で回答でき、いちばん集まりやすい日を BEST と表示します
- **戦績の記録**：4 人の最終ポイントを半荘ごとに記録します。3 人分を入れると、残り 1 人は自動で計算します（書き込みには合言葉が必要）
- **ランキング**：今シーズンの累計ポイントから順位を表示します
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
| `results.html` / `js/results.js` | 対局履歴・ポイントの記録 |
| `rules.html` | ルール |
| `js/common.js` | 設定（`GAS_URL`・候補日）と共通処理 |
| `js/scoring.js` | 順位・集計 |
| `css/style.css` / `images/` | 見た目・ヘッダー画像 |
| `gas/Code.gs` | データの読み書き（Apps Script に貼り付けて使う） |
| `tests/` | テスト |
| `docs/` | 構築手順と仕様メモ |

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

## 運用

### 戦績・ホームの設定を変える

スプレッドシートの `config` シートの値を書き換えます。再デプロイは不要です。

| キー | 用途 |
| --- | --- |
| `season` | 集計するシーズン |
| `season_name` | ホームのランキングの見出し |
| `schedule_open` | `TRUE` ならホームに日程調整カードを出す |
| `schedule_title` | 日程調整カードのタイトル |
| `next_date` | 決まった開催日（例：2026-12-28）。`schedule_open` が `FALSE` のときだけホームに表示される |

開催日が決まったら、`next_date` に日付を入れて、`schedule_open` を `FALSE` にします。

### 候補日を変える

1. `gas/Code.gs` の `DATE_KEYS` と `js/common.js` の `DATES` を、同じキー・同じ並びに揃える
2. [GAS を再デプロイする](#gas-を再デプロイする)
3. `js/common.js` の変更を GitHub に反映する

回答がある状態で変えると、保存済みの列とずれます。回答が入る前に決めてください。

### 日程調整に合言葉を付ける

初期状態では、日程調整はページを開ける人なら誰でも書き込めます。制限したいときは次のようにします。戦績の合言葉（`GAMES_PASSCODE`）とは別のものです。

1. `gas/Code.gs` の `PASSCODE` に合言葉を入れる（例：`const PASSCODE = 'pon';`）
2. [GAS を再デプロイする](#gas-を再デプロイする)
3. `js/common.js` の `NEED_PASSCODE` を `true` にして、GitHub に反映する
4. 参加者に合言葉を伝える

合言葉が必要なのは回答・編集・削除だけで、表は誰でも見られます。リポジトリが公開の場合、合言葉を入れた `Code.gs` はコミットせず、Apps Script 側だけを書き換えてください。

### ルールを変える

`rules.html` の説明を直します。ポイントは卓で計算したものを入力するので、プログラムの変更は不要です。

### GAS を再デプロイする

`gas/Code.gs` を変えたら、Apps Script にも同じ内容を貼り付けて保存し、次の操作で公開中のウェブアプリに反映します。保存しただけでは反映されません。

**デプロイ → デプロイを管理 → 鉛筆アイコン → バージョン：新バージョン → デプロイ**

「新しいデプロイ」を選ぶと URL が変わるので注意してください。

## ドキュメント

- [構築手順](docs/setup.md)
- [仕様メモ](docs/spec.md)
