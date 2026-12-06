# 要求内容

## 概要

フェーズ2(PRD F6・F7)の土台として、WebSocket の中継サーバー(`src/server/`)と、クライアントとサーバーで共有する通信の定義(`Coop.Protocol` の一部)を実装する。ブラウザ側(部屋の作成・参加の画面、ホスト・ゲストのセッション)は次の段階で行う。

## 背景

- フェーズ1(F1〜F5)が完了し、ローカルの協力プレイは揃った
- オンライン協力プレイはホスト方式で、ホストとゲストの通信は中継サーバーを経由する(PRD F6、`docs/architecture.md`)
- 中継サーバーはブラウザに依存せず Node.js だけでテストできるため、既存のゲームを壊さずに先に作れる

## 実装対象の機能

### 1. `Coop.Protocol`(`src/client/js/coop/protocol.js`)の、中継に必要な部分
- `PROTOCOL_VERSION`、ピア番号(ホスト 0、全ゲスト宛 0xFF)、バイナリの種別(SNAPSHOT 0x01 / INPUT 0x02)と INPUT の長さ
- エラーコード(`ERROR`)と表示文言
- 部屋コード(紛らわしい 0/O/1/I/L を除く31文字から6文字)の形式と正規化
- 表示名の正規化(制御文字・書式制御文字の除去、12書記素への切り詰め、空なら「Player N」)
- SNAPSHOT / INPUT のエンコード・デコード、サウンド・FX の番号表は F6 の段階で追加する

### 2. 中継サーバー(`src/server/`)
- 部屋の作成・参加・退出(ピア番号は空いている最小番号)、ホストの退出・切断で部屋を破棄して全ゲストに `room_closed`
- JSON の `relay`(ゲストの宛先は常にホスト)とバイナリの中継(先頭1バイトの宛先/送信元の書き換え、種別と長さの検査)
- エラー: `ROOM_NOT_FOUND` / `ROOM_FULL` / `ROOM_LIMIT` / `VERSION_MISMATCH` / `INVALID_MESSAGE` / `RATE_LIMITED`
- 濫用対策: Origin の検査(403)、接続数の上限(全体・IP ごと。503)、部屋数の上限(全体・IP ごと)、メッセージサイズ(ホスト 64KB・ゲスト 1KB)、送信レート(トークンバケット 毎秒120・最大240)、部屋コードの試行(IP ごとに失敗 20回/分)、部屋に入らない接続の10秒での切断
- 死活確認: サーバーからの ping(30秒、応答なしで切断)、クライアントの `ping {t}` に `pong {t}`
- 一度もゲームが始まらない部屋を `ROOM_IDLE_MINUTES` で閉じる(ホストの最初の SNAPSHOT で「始まった」とみなす)
- 接続元 IP の決定(`TRUSTED_PROXY_HOPS`)、`LATENCY_MS`(開発用の人工遅延。本番では無効)
- 運用: `/healthz`、ログ(部屋の作成・破棄、エラーコード。表示名・IP は出さない)、60秒ごとの監視指標、`STATS=1` の接続ごとの通信量、SIGTERM での終了
- `npm start` / `npm run relay` / `npm run relay:slow`、devcontainer の 8787 番ポート転送

## 受け入れ条件

- [ ] 統合テストで、部屋作成 → 参加 → JSON/バイナリ中継 → ゲスト退出 → ホストの退出・切断による部屋の破棄と `room_closed` が確認できる
- [ ] 満員・存在しない部屋・部屋数上限・バージョン違い・Origin 不許可・サイズ/レート超過・ゲストの宛先の強制・ゲストからの SNAPSHOT の拒否・部屋に入らない接続の切断・ping の応答なしでの切断・IP ごとの部屋数と接続数の上限(503)・`TRUSTED_PROXY_HOPS`・`ROOM_IDLE_MINUTES` を統合テストで確認できる
- [ ] 10部屋 × 4接続・20Hz で、中継遅延の p95 が 10ms 以内(`docs/architecture.md` の性能要件)
- [ ] `src/server/` と `protocol.js` の行カバレッジ 80% 以上

## スコープ外

- ブラウザ側の接続・ロビー・ホスト/ゲストのセッション(次の段階)、`relay-url.js`
- SNAPSHOT / INPUT のエンコード・デコード、`SOUND` / `FX` の番号表(F6)
- ホスティング先の決定とデプロイ(段階5)
- PRD F6・F7 の受け入れ条件はブラウザ側が揃うまでチェックしない

## 参照ドキュメント

- `docs/functional-design.md` - Room、RelayServer、API設計(中継サーバー)、エラーコード、表示名、セキュリティ考慮事項
- `docs/architecture.md` - 通信プロトコル詳細(バイナリフレーム・プロトコルのバージョン・死活確認)、デプロイ構成(環境変数)、運用、入力検証、テスト戦略
- `docs/repository-structure.md` - `src/server/` の構成、`protocol.js`
