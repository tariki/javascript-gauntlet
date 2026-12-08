# 要求内容: 時々失敗するテストを直す

## 概要

`npm test` が時々失敗する。原因を調べて、テストが安定して通るようにする。

## 対象

- 中継サーバーの負荷テスト(`tests/integration/relay.test.js`): 中継遅延の p95 が 10ms を時々超える(例: 11.91ms)
- 調査中に見つかったもの: `tests/integration/gauntlet-online.test.js` の `lobby()` が時々 `timeout` になる

## 受け入れ条件

- [x] 負荷テストが、`docs/architecture.md` の性能要件どおりサーバー内の処理時間(受信から送信まで)を測る
- [x] `npm test` を続けて6回実行して、すべて成功する
- [x] ゲームと中継サーバーの動作は変えない(テストだけの変更)
