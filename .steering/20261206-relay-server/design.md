# 設計書

## アーキテクチャ概要

```
ws クライアント ──WebSocket── relay.js(HTTP・upgrade・Origin・接続数・ping・タイマー)
                                   │ conn = { send, close, ip, peer, bucket, ... }(ソケットを包む)
                                   ▼
                           message-router.js(JSON の検証と処理、バイナリの検査と中継、LATENCY_MS)
                              │                     │
                   room-manager.js(部屋・ピア番号)  rate-limiter.js(トークンバケット、IP ごとの制限、接続元 IP)
                              │
                   protocol.js(src/client/js/coop/。ブラウザと共有) ← config.js
settings.js(環境変数 → 設定。createRelayServer(options) で上書き)
```

- `relay.js` 以外はソケットの実体に依存しない。`message-router` は「接続」(`send(obj | Buffer)` / `close()` を持つオブジェクト)を受け取り、テストでは偽の接続を渡す
- 時刻(`now`)・乱数(`randomInt`)・遅延実行(`schedule`)は引数で受け取る(テストで差し替える)

## コンポーネント設計

### 1. `protocol.js`(`Coop.Protocol`、UMD、`config.js` に依存)

```javascript
PROTOCOL_VERSION = 1
PEER = { HOST: 0, BROADCAST: 0xFF, MAX: config.MAX_PLAYERS }
MSG = { SNAPSHOT: 0x01, INPUT: 0x02 }, INPUT_LENGTH = 3
ERROR = { ROOM_NOT_FOUND, ROOM_FULL, ROOM_LIMIT, VERSION_MISMATCH, INVALID_MESSAGE, RATE_LIMITED }(値は名前と同じ文字列)
ERROR_TEXT = { [code]: 表示文言 }(機能設計書のエラー表)
ROOM_CODE = { ALPHABET: '23456789ABCDEFGHJKMNPQRSTUVWXYZ', LENGTH: 6, PATTERN: /^[2-9A-HJKMNP-Z]{6}$/ }
normalizeRoomCode(value) → 大文字にして形式に合えば文字列、合わなければ null
NAME_MAX_GRAPHEMES = 12
normalizeName(value, index) → 文字列以外は ''、Cc/Cf を除去、前後の空白を除去、12書記素に切り詰め、空なら defaultName(index)
defaultName(index) → 'Player ' + (index + 1)
```

### 2. `settings.js`

- `loadSettings(env, overrides)` → 凍結した設定。環境変数は文字列を整数にし、不正値は既定値。`ALLOWED_ORIGINS` はカンマ区切り。`NODE_ENV=production` なら `LATENCY_MS = 0`
- 環境変数(`docs/architecture.md` の表): `PORT` 8787 / `ALLOWED_ORIGINS` / `MAX_ROOMS` 10 / `MAX_CONNECTIONS` 50 / `MAX_CONNECTIONS_PER_IP` 8 / `MAX_ROOMS_PER_IP` 2 / `ROOM_IDLE_MINUTES` 30 / `TRUSTED_PROXY_HOPS` 0 / `LATENCY_MS` 0 / `STATS` 0
- 固定値(環境変数にしないが、テストのため `overrides` で上書きできる): `PING_INTERVAL_MS` 30000、`JOIN_TIMEOUT_MS` 10000、`RATE_PER_SECOND` 120、`RATE_BURST` 240、`JOIN_FAILURES_PER_MINUTE` 20、`MAX_PAYLOAD_HOST` 65536、`MAX_PAYLOAD_GUEST` 1024、`MONITOR_INTERVAL_MS` 60000、`STATS_INTERVAL_MS` 10000、`IDLE_CHECK_INTERVAL_MS` 10000

### 3. `rate-limiter.js`

- `class TokenBucket(ratePerSecond, burst, now)`: `take()` → 取れたら true(満杯から始める)
- `class IpLimits({ maxConnectionsPerIp, maxRoomsPerIp, joinFailuresPerMinute, now })`: `addConnection(ip)` → 上限なら false / `removeConnection(ip)`、`canCreateRoom(ip)` / `addRoom(ip)` / `removeRoom(ip)`、`recordJoinFailure(ip)` → 直近1分の失敗が上限を超えたら false
- `clientIp(remoteAddress, forwardedFor, hops)`: hops が 0 なら TCP の接続元。n なら `X-Forwarded-For` を右から n 番目。ヘッダが短い・不正なら TCP の接続元

### 4. `room-manager.js`(`RoomManager`)

- `constructor({ maxRooms, maxRoomsPerIp→IpLimits を共有, randomInt, now })`
- `create(conn, name, protocolVersion)` → `{ room }` / `{ error: ROOM_LIMIT }`。コードは `randomInt(31)` × 6、既存と重複したら引き直す。ホストはピア 0
- `join(conn, code, name, protocolVersion)` → `{ room, index }` / `{ error }`(存在しない・満員・バージョン違い)
- `leave(conn)` → `{ room, index, closed }`(ホストなら部屋を破棄)
- `idleRooms(idleMs)` → 一度も始まっていない部屋のうち期限切れのもの / `close(room)`
- `markStarted(room)`、`get(code)`、`size`
- Peer: `{ index, conn, name }`。`conn.peer = { room, index }` を設定・解除する

### 5. `message-router.js`(`MessageRouter`)

- `constructor({ settings, rooms, ipLimits, schedule, log })`
- `onMessage(conn, data, isBinary)`: トークンバケット → サイズ(ゲスト・部屋外は 1KB)→ JSON / バイナリの処理。違反は `error` を送って切断
  - JSON: `create_room` / `join_room`(部屋外のみ)、`relay` / `leave_room`(部屋内のみ)、`ping`(いつでも)。不明な type・型違いは `INVALID_MESSAGE`
  - `relay`: ホストは `to`(1〜3 の整数、省略で全ゲスト。いないピアは捨てる)、ゲストは常にホスト宛。`{ type: 'relay', from, data }` を送る
  - 参加の失敗は `IpLimits.recordJoinFailure`。上限を超えたら `RATE_LIMITED` で切断
  - バイナリ: 部屋内のみ。ホストは宛先 1〜3 / 0xFF、種別 SNAPSHOT、ペイロード1バイト以上(最初の SNAPSHOT で `markStarted`)。ゲストは全体 4バイト(宛先 + INPUT 3バイト)、種別 INPUT、宛先は無視してホストへ。先頭1バイトを送信元に書き換えた複製を送る(`byteOffset` を考慮)
- `onClose(conn)`: 部屋から外す(ホストなら全ゲストに `room_closed {reason: 'host_left'}`、ゲストならホストに `peer_left`)
- `closeIdleRooms()`: 期限切れの部屋の全員に `room_closed {reason: 'idle'}`
- `LATENCY_MS > 0` のとき、中継する送信(relay・バイナリ)を `schedule(fn, ms)` で遅らせる(部屋管理の応答は遅らせない)
- ログ: 部屋の作成・破棄(コードと理由)、エラーコード。表示名・IP は出さない

### 6. `relay.js`

- `createRelayServer(options)` → `{ settings, listen(port?) → Promise<port>, close() → Promise }`
- HTTP: `GET /healthz` → `200 ok`、それ以外 404
- upgrade: パスが `/ws` 以外は 404、Origin がない・許可外は 403、全体または IP ごとの接続数の上限は 503。`ws` の `noServer` + `handleUpgrade`、`maxPayload` 64KB
- 接続: 接続オブジェクトを作り、`message` → router、`close` → router と IpLimits、`error` はログ。10秒以内に部屋に入らなければ切断
- タイマー: ping(`PING_INTERVAL_MS`)、空室の掃除、監視指標(`MONITOR_INTERVAL_MS`)、`STATS=1` の通信量。`close()` で全部止める
- 直接実行(`require.main === module`)のときだけ環境変数で起動し、SIGTERM で終了、想定外の例外はログを出して終了

## テスト戦略

- ユニット: `protocol.test.js`(部屋コード・表示名・定数)、`settings.test.js`、`rate-limiter.test.js`、`room-manager.test.js`、`message-router.test.js`(偽の接続で全分岐)
- 統合: `tests/integration/relay.test.js`(空きポートで起動し `ws` クライアントで接続。受け入れ条件の全シナリオと 10部屋 × 4接続の負荷)
- `index-html.test.js`: `?v=` が `PROTOCOL_VERSION` と一致することを検査する(`protocol.js` を追加したため)

## ディレクトリ構造

```
src/client/js/coop/protocol.js      # 新規(index.html に追加)
src/server/{relay,settings,room-manager,message-router,rate-limiter}.js   # 新規
tests/unit/coop/protocol.test.js
tests/unit/server/{settings,room-manager,message-router,rate-limiter}.test.js
tests/integration/relay.test.js
tests/helpers/fake-connection.js    # 偽の接続
package.json(ws、start / relay / relay:slow)、.devcontainer/devcontainer.json(8787)
```
