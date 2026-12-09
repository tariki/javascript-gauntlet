# リポジトリ構造定義書 (Repository Structure Document)

本書は `docs/architecture.md` の層構成を、具体的なディレクトリとファイルに対応づける。

ソースコードは `src/` にまとめる。ブラウザに配信するゲーム本体は `src/client/`、中継サーバーは `src/server/` に置く。`src/client/` の内部構成(`index.html` と `js/` `css/` `images/` `sounds/` `levels/`)は既存の javascript-gauntlet のまま維持しており、ファイル同士は相対パスで参照し合う。

## プロジェクト構造

```
javascript-gauntlet/
├── src/
│   ├── client/                    # ブラウザに配信するゲーム本体(静的配信のルート)
│   │   ├── index.html             # エントリーポイント([変更] 下記「index.html と CSS の変更」)
│   │   ├── css/                   # スタイル
│   │   │   ├── gauntlet.css       # [変更] 状態表示・残機・重ね表示・ロビーの規則を追加、.multi を削除
│   │   │   └── normalize.css
│   │   ├── images/                # スプライト・背景
│   │   │   └── life.png           # [新規] チーム残機のアイコン(16×16)
│   │   ├── sounds/                # BGM・効果音(各音を mp3 と ogg の2形式で持つ)
│   │   ├── levels/                # レベル定義のPNG
│   │   └── js/
│   │       ├── game/              # 汎用ゲームエンジンの分割ソース(既存)
│   │       │   └── vendor/        # サードパーティライブラリ(既存)
│   │       ├── game.js            # [生成物] js/game/*.js の結合
│   │       ├── vendor.js          # [生成物] js/game/vendor/*.js の結合
│   │       ├── coop/              # [新規] マルチプレイ・オンライン用モジュール
│   │       └── gauntlet.js        # ゲーム本体(既存。複数プレイヤー対応に変更)
│   └── server/                    # [新規] 中継サーバー(Node.js)
├── tests/                         # [新規] 自動テスト
│   ├── unit/
│   ├── integration/
│   └── helpers/               # factories.js(テスト用プレイヤーの生成)など
├── scripts/                       # [新規] 開発用スクリプト
├── docs/                          # 永続ドキュメント
│   └── ideas/                     # 壁打ち・アイデアメモ
├── .steering/                     # 作業単位のドキュメント
├── .claude/                       # Claude Code 設定
├── .devcontainer/                 # 開発コンテナ設定
├── package.json                   # [新規] 開発・サーバー用の依存とスクリプト
├── package-lock.json              # [新規]
├── eslint.config.js               # [新規] ESLint 設定
├── .gitignore                     # [新規]
├── CLAUDE.md
├── README.md                      # 英語(README.ja.md と相互リンク)
├── README.ja.md                   # [新規] 日本語版
├── CHANGELOG.md                   # [新規] 変更履歴(英語。CHANGELOG.ja.md と相互リンク。Keep a Changelog 形式)
├── CHANGELOG.ja.md                # [新規] 変更履歴の日本語版
└── LICENSE
```

- ルート直下にはソースコードを置かない(設定ファイルとドキュメントのみ)
- 旧構成の Ruby 用ファイル(`Rakefile` / `Gemfile` / `Gemfile.lock`)は削除済み。結合処理は `scripts/build-assets.js` で行う

## ディレクトリ詳細

### src/client/(ゲーム本体・静的配信のルート)

**役割**: ブラウザに配信するファイル一式。このディレクトリをそのまま静的Webサーバーのルートにすれば遊べる。

**ルール**:
- `src/client/` の中のファイルは、`src/client/` の外を参照してはならない(配信されないため)
- `src/client/` の中だけで完結する相対パスを使う(既存の `css/gauntlet.css` → `../images/mute.png` のように、`src/client/` 内に収まる `../` はよい)
- 開発時の配信: `npm run dev`(`scripts/dev-server.js`。ブラウザにキャッシュさせない)
- 本番の配信: `src/client/` を静的ホスティングに公開する(`docs/architecture.md` のデプロイ構成)

### src/client/js/coop/(マルチプレイ・オンライン用モジュール)

**役割**: `docs/architecture.md` のロジック層・入力層・ネットワーク層・Protocol の実装。ブラウザでは `<script>` で読み込み、グローバル名前空間 `Coop` に登録される。

**配置ファイル**:

| ファイル | 層 | Node.jsでテスト可 | 内容 |
|---|---|---|---|
| `config.js` | 設定 | ○ | 定数(チーム残機・無敵時間・送信間隔など。`FPS` / `TILE` / `VIEWPORT` の複製を含む) |
| `relay-url.js` | 設定 | ○ | 中継サーバーの接続先URL(本番配信時はこのファイルの `DEFAULT_URL` だけを書き換える。`src/server/` からは読み込まない)。`relayUrl(location)` が `?relay=` による上書き(localhost のときだけ)と、LAN の IP アドレスで開いたときにページと同じホストへつなぐ規則を持つ |
| `protocol.js` | Protocol | ○ | `PROTOCOL_VERSION`、メッセージ種別、エラーコード(`ERROR`)、サウンド番号表(`SOUND`)と FX 番号表(`FX`)、INPUT/SNAPSHOT のエンコード/デコード、部屋コード形式、表示名の正規化。INPUT は `encodeInput` / `decodeInput`、SNAPSHOT は `writeHeader` / `writePlayer` / `writeEntity` / `writeStatic` / `writeCue` と `readSnapshot`(使い回しの読み込み先 `createSnapshot()` に読む) |
| `lobby.js` | ロジック | ○ | `Coop.Lobby`: ロビーの判定(`LobbyRoom`: メンバー・キャラクター選択の重複判定・開始条件・`lobby_state` の生成)、ゲストが受け取る `lobby_state` の検査、ロビー画面の表示用データ(`view`)、招待URL・`?room=`・部屋コードの形式の文言、クライアント側の文言(`MESSAGE`)
| `relay-connection.js` | ネットワーク | ○ | `Coop.RelayConnection`: 中継サーバーとの WebSocket 接続(JSON とバイナリの送受信、要求と応答の対応付け、10秒ごとの ping、30秒受信がなければ切断扱い)。WebSocket のコンストラクタとタイマーを注入してテストする |
| `team-rules.js` | ロジック | ○ | `TeamRules`: チーム残機・復活・観戦・ゲームオーバー・出口ルール |
| `targeting.js` | ロジック | ○ | 最も近い操作可能プレイヤーの選択 |
| `collision.js` | ロジック | ○ | `Map.occupied` でプレイヤーとの判定を飛ばす条件(`skipPlayer`。武器のすり抜け・重なり済みの相手・マップ外)、射撃で宝が壊れるかの判定(`destroysTreasure`) |
| `camera.js` | ロジック | ○ | 重心計算とクランプ(`centroid` / `clamp`)、移動後に全員が画面に収まるかの判定(`fitsAfterMove`) |
| `spawn.js` | ロジック | ○ | 空きマス探索(`findFreeSpot` の計算部分) |
| `input-state.js` | ロジック | ○ | キー状態 → `PlayerInput` の合成、ビットフラグ変換、ポーションの「離した」検出、ゲームパッドの不感帯処理、再接続したゲームパッドの割り当ての探索 |
| `join.js` | ロジック | ○ | 途中参加の判定(`decide`: 受け付ける・保留・拒否。ローカルとオンラインで共通)、空きスロット、出現の基準位置(`joinOrigin`) |
| `cue-buffer.js` | ネットワーク | ○ | `CueBuffer`: Cue の蓄積、同じ `sound` の統合、255件の上限処理、繰り越し |
| `net.js` | ネットワーク | ○ | ポート `game.net` の既定実装 `NullNet`(ローカルとゲスト用。何もしない)。`HostNet` は `HostSession` が提供する |
| `snapshot-builder.js` | ネットワーク | ○ | プレイヤー・エンティティ・ビューポートを、事前確保したバッファへ直接書き込む(エンティティ上限と優先順位、Cue の繰り越しと重複排除を含む) |
| `interpolator.js` | ネットワーク | ○ | スナップショットのリングバッファと線形補間(`tick` を時間軸に、`gen` と移動量の閾値で補間を打ち切る) |
| `scoreboard-state.js` | プレゼンテーション | ○ | スコアボードの枠の状態(`slotState`: 未参加・参加中・観戦中と、画面の種類 menu / local / online から決める)、状態ごとのクラスと文言(`VIEW`)、一定フレームだけ表示する通知(`Notice`)。DOM への反映は `gauntlet.js` の `Scoreboard` |
| `player-view-adapter.js` | プレゼンテーション | ○ | ゲスト用。`PlayerView` を既存の `Scoreboard` / `Render.player` が読める形に包む。スロットごとの作業用キャンバスは、コンストラクタで受け取った生成関数で作る(`gauntlet.js` は `Game.createCanvas` を渡す。`document` に直接依存しない) |
| `perf.js` | 計測 | ○ | `Coop.Perf`: `?perf=1` のときだけ使う集計(1秒ごとの描画回数・`update` 回数、rAF ごとの処理時間の p95、スナップショットの生成時間、入力反映の遅延)。値は `gauntlet.js` の `game.onstats` とセッションから受け取る |
| `overlay.js` | プレゼンテーション | ○ | `Coop.Overlay`: オンラインのゲーム画面の重ね表示の判定(ESC の確認 > ホスト非表示 > 通信不安定の優先順と文言、ホストへの注意の文言、スナップショットの途絶 `stalled`)。DOM への反映は `gauntlet.js` |
| `input-manager.js` | 入力 | × | `InputManager`: キーボード2スキーム・Gamepad API・リモート入力(ホストが受けたゲストの INPUT)の管理と、ゲストが送る自分の入力(`localFlags`)。リモート入力の部分は偽のイベントで単体テストする(`tests/unit/coop/input-manager.test.js`。カバレッジの集計からは除く) |
| `host-session.js` | ネットワーク | × | `HostSession`: 部屋作成、ロビーの判定(`LobbyRoom`)と `lobby_state` の配信、ゲームの開始・レベルの待ち合わせ・スナップショット送信(`HostNet`)・INPUT の受信・ゲーム中の退出。WebSocket を注入し、本物の中継サーバーで統合テストする(`tests/integration/lobby.test.js` / `game-sync.test.js`。カバレッジの集計からは除く) |
| `guest-session.js` | ネットワーク | × | `GuestSession`: 部屋参加、キャラクター選択の送信、`lobby_state` の受信、`game_start` / `level_load` の受信、`level_ready`・入力の送信、スナップショットの受信(静的エンティティの表と `Interpolator`)。テストは `host-session.js` と同じ |
| `lobby-view.js` | プレゼンテーション | × | 部屋の作成・参加の入力画面、ロビー画面、切断の表示の DOM 操作(表示用データは `Coop.Lobby.view`。キー操作は `gauntlet.js` の `cfg.keys`) |

**公開名**(ファイル名は kebab-case、公開名は下表。命名の一般規則は「命名規則」節):

| ファイル | 公開名 | ファイル | 公開名 |
|---|---|---|---|
| `config.js` | `Coop.config`(定数オブジェクトのため小文字。中身は `Coop.config.TEAM` など UPPER_SNAKE_CASE) | `relay-url.js` | `Coop.RELAY_URL` |
| `protocol.js` | `Coop.Protocol` | `team-rules.js` | `Coop.TeamRules` |
| `targeting.js` | `Coop.Targeting` | `collision.js` | `Coop.Collision` |
| `camera.js` | `Coop.Camera` | `spawn.js` | `Coop.Spawn` |
| `input-state.js` | `Coop.InputState` | `cue-buffer.js` | `Coop.CueBuffer` |
| `net.js` | `Coop.NullNet` | `snapshot-builder.js` | `Coop.SnapshotBuilder` |
| `interpolator.js` | `Coop.Interpolator` | `player-view-adapter.js` | `Coop.PlayerViewAdapter` |
| `perf.js` | `Coop.Perf` | `input-manager.js` | `Coop.InputManager` |
| `host-session.js` | `Coop.HostSession` | `guest-session.js` | `Coop.GuestSession` |
| `lobby-view.js` | `Coop.LobbyView` | `join.js` | `Coop.Join` |
| `scoreboard-state.js` | `Coop.ScoreboardState` | `lobby.js` | `Coop.Lobby` |
| `relay-connection.js` | `Coop.RelayConnection` | `overlay.js` | `Coop.Overlay` |

**モジュール形式**: `docs/architecture.md` の「モジュール形式」に従う(ブラウザでは `Coop.*`、Node.js では `module.exports`)。

**依存関係**:
- 「Node.jsでテスト可」のファイル: `window` / `document` / `game` / `Game` に依存しない。ブラウザの機能(キャンバスの生成など)が必要な場合は、関数を引数で受け取る
- `config.js` / `protocol.js` への依存は、モジュール形式の `require`(ブラウザでは `Coop.config` / `Coop.Protocol`)で直接読み込んでよい
- それ以外の `js/coop/` モジュール同士の依存は、引数(コンストラクタ注入)で受け取る(例: `SnapshotBuilder` は `CueBuffer` のインスタンスを受け取る)
- `config.js`: 何にも依存しない。`protocol.js`: `config.js` のみに依存する(どちらも `src/server/` からも読み込まれる)
- `input-manager.js` / `host-session.js` / `guest-session.js` / `lobby-view.js`: ブラウザAPIと上記の純粋モジュールに依存してよい
- `js/game/`(汎用エンジン)は `Coop` に依存しない。性能計測は `Game.Runner` が `game.onstats` を呼ぶだけで、`Coop.Perf` へ渡すのは `gauntlet.js` の役割(`docs/architecture.md` の性能要件「計測の置き場所」)
- **禁止**: `js/coop/` から `js/gauntlet.js` の内部(クロージャ内の `game` や `Player` など)を直接参照すること。ゲーム層との接続は `js/gauntlet.js` 側から `Coop.*` を呼ぶ形にする

**読み込み順序**(`src/client/index.html`):
```html
<script src="js/vendor.js?v=2"></script>
<script src="js/game.js?v=2"></script>
<script src="js/coop/config.js?v=2"></script>
<script src="js/coop/relay-url.js?v=2"></script>
<script src="js/coop/protocol.js?v=2"></script>
<script src="js/coop/lobby.js?v=2"></script>
<script src="js/coop/relay-connection.js?v=2"></script>
<script src="js/coop/team-rules.js?v=2"></script>
<script src="js/coop/targeting.js?v=2"></script>
<script src="js/coop/collision.js?v=2"></script>
<script src="js/coop/camera.js?v=2"></script>
<script src="js/coop/spawn.js?v=2"></script>
<script src="js/coop/input-state.js?v=2"></script>
<script src="js/coop/join.js?v=2"></script>
<script src="js/coop/cue-buffer.js?v=2"></script>
<script src="js/coop/net.js?v=2"></script>
<script src="js/coop/snapshot-builder.js?v=2"></script>
<script src="js/coop/interpolator.js?v=2"></script>
<script src="js/coop/player-view-adapter.js?v=2"></script>
<script src="js/coop/perf.js?v=2"></script>
<script src="js/coop/input-manager.js?v=2"></script>
<script src="js/coop/scoreboard-state.js?v=2"></script>
<script src="js/coop/overlay.js?v=2"></script>
<script src="js/coop/host-session.js?v=2"></script>
<script src="js/coop/guest-session.js?v=2"></script>
<script src="js/coop/lobby-view.js?v=2"></script>
<script src="js/gauntlet.js?v=2"></script>
<script>Game.run(Gauntlet);</script>   <!-- 既存のインラインスクリプト(src がないため ?v= は付けない) -->
```
- 依存される側を先に読み込む。新しいファイルを追加したら、この順序と本書の表を更新する
- `src` 属性を持つ全ての `<script>` に `?v=<PROTOCOL_VERSION>` を付ける(上の例の `2` は `PROTOCOL_VERSION` の値。段階3(ゲーム同期)で 1 → 2 に上げた。`index-html.test.js` は全 `<script>` の値が揃っていることだけを検査する)。`src` のないインラインの `<script>` と、CSS の `<link>` には付けない。`tests/unit/coop/index-html.test.js` が、付け忘れと値の不一致、`js/coop/` のファイルの読み込み漏れを検査する。`PROTOCOL_VERSION` を上げたら書き換え、古いファイルがキャッシュから使われるのを防ぐ
- `js/coop/` は結合しない(ビルド不要の方針。HTTP/2 環境では複数ファイルでも読み込みは十分速い)

### index.html と CSS の変更(src/client/)

現状の `index.html` は `<script>` が3本(`vendor.js` / `game.js` / `gauntlet.js`。`?v=` なし)とインラインの `Game.run(Gauntlet)` だけである。次のとおり変更する(内容の詳細は `docs/functional-design.md` の「Scoreboard」節と UI 設計)。

| ファイル | 変更 |
|---|---|
| `index.html` | `js/coop/*.js` の `<script>` を上記の順序で追加し、`src` を持つ全 `<script>` に `?v=` を付ける。スコアボードの4枠に状態表示の要素 `.status` を追加。チーム残機の `#lives`、重ね表示の `#overlay` と `#notice`、ロビー・参加画面の要素を追加。既存の `.multi`(「multiplayer coming soon」)4か所を削除 |
| `css/gauntlet.css` | `.status`(`.join` / `.waiting` / `.spectating` のときだけ表示)、`#lives`、`#overlay`、`#notice`、ロビー・参加画面の規則を追加。`.multi` を含む規則をすべて削除 |
| `css/lobby.css`(必要な場合のみ) | ロビー・参加画面の規則が100行を超えたら `gauntlet.css` から分ける。その場合は `index.html` に `<link>` を追加する |
| `images/life.png` | 新規。チーム残機のアイコン(16×16) |

### src/client/js/gauntlet.js(ゲーム本体・既存)

**役割**: ゲーム層とプレゼンテーション層(Render / Scoreboard / Sounds)。`Gauntlet` 関数のクロージャ内に全クラスが定義されている。

**方針**:
- ファイルは分割しない(約1,800行あり本書の目安を超えるが、クロージャ内の相互参照が多く、分割はリスクに見合わない)
- 変更は「単一プレイヤー前提の箇所を複数対応にする」ことと「`Coop.*` を呼び出す接続コード」に限定する
- 新しいルールや計算は `js/coop/` に純粋関数として書き、ここから呼ぶ

### src/client/js/game/ と src/client/js/game/vendor/(既存)

**役割**: 汎用ゲームエンジン(`Game.Runner`、`Game.Key`、`Game.Math` 等)とサードパーティライブラリ。

**方針**:
- 原則として変更しない。変更した場合は `npm run build:assets` で `js/game.js` / `js/vendor.js` を再生成し、生成物も一緒にコミットする
- `js/game.js` / `js/vendor.js` は直接編集しない
- ゲームパッド対応のために `Game.Key` を拡張する必要が出た場合も、まず `js/coop/input-manager.js` 側で吸収できないかを検討する

### src/server/(中継サーバー)

**役割**: WebSocket の中継サーバー。Node.js(CommonJS)で実装する。

**配置ファイル**:

| ファイル | 内容 |
|---|---|
| `relay.js` | エントリーポイント。`createRelayServer(options)` を export する(options は環境変数と同名の設定の上書き。テストで上限を緩めたり `LATENCY_MS` を指定したりするため)。直接実行したとき(`require.main === module`)だけ、環境変数から設定を読んで起動する。HTTP/WebSocket サーバーの起動、Origin 検査、接続元 IP の決定(`TRUSTED_PROXY_HOPS`)、接続数の上限、`/healthz`、ping による死活確認、SIGTERM での終了 |
| `network.js` | この PC の外部に向いた IPv4 アドレス(`lanAddresses`)。中継サーバーと開発サーバー(`scripts/dev-server.js`)の起動時の表示で、LAN の他の PC から使う URL を示す。Node.js の標準モジュールにも依存しない |
| `settings.js` | 環境変数を読んで設定オブジェクトにする(既定値・型変換・`NODE_ENV=production` での `LATENCY_MS` の無効化)。`relay.js` が300行を超えないよう分ける |
| `room-manager.js` | `RoomManager`: 部屋の作成・参加・退出・破棄、ピア番号の割り当て、`ROOM_IDLE_MINUTES` による自動終了 |
| `message-router.js` | JSON 制御メッセージの検証と処理、バイナリフレームの宛先・種別・長さの検査と中継(ゲストの宛先はホストに固定)、`LATENCY_MS` による人工遅延 |
| `rate-limiter.js` | 接続ごとの送信レート制限(トークンバケット)、IPアドレスごとの接続数・部屋数・参加失敗回数の制限 |

**依存関係**:
- 依存可能: `ws`、Node.js 標準モジュール、`src/client/js/coop/protocol.js`、`src/client/js/coop/config.js`(`require('../client/js/coop/protocol.js')`)
- 依存禁止: `src/client/js/coop/` のその他のファイル(ゲームロジックをサーバーに持ち込まない)
- `relay.js` 以外のファイルはソケットの実体に依存せず、テストで偽のソケットを渡せるようにする

**補足**: `protocol.js` をクライアントとサーバーで共有するが、`src/shared/` のような別ディレクトリには置かない。`src/client/` の外に置くとブラウザに配信されないため、クライアント側に置いてサーバーから参照する。

### tests/(自動テスト)

**構造**:
```
tests/
├── unit/
│   ├── coop/                  # src/client/js/coop/ の「Node.jsでテスト可」が ○ のファイルに1対1で対応
│   │   ├── config.test.js
│   │   ├── protocol.test.js
│   │   ├── lobby.test.js
│   │   ├── relay-connection.test.js  # 偽の WebSocket と手で進めるタイマーで ping・切断の判定を検査
│   │   ├── index-html.test.js  # 例外: 対象ファイルなし。index.html の ?v= と読み込み漏れを検査
│   │   ├── team-rules.test.js
│   │   ├── targeting.test.js
│   │   ├── collision.test.js
│   │   ├── camera.test.js
│   │   ├── spawn.test.js
│   │   ├── input-state.test.js
│   │   ├── input-manager.test.js  # 例外: ブラウザ専用の input-manager.js のうち、リモート入力と localFlags を偽のイベントで検査
│   │   ├── join.test.js
│   │   ├── cue-buffer.test.js
│   │   ├── net.test.js
│   │   ├── snapshot-builder.test.js
│   │   ├── interpolator.test.js
│   │   ├── player-view-adapter.test.js
│   │   ├── perf.test.js
│   │   └── state-machine.test.js  # 例外: gauntlet.js の cfg.state.events の遷移を検査(機能設計書のテスト戦略)
│   ├── server/                # src/server/ のファイルに対応
│   │   ├── settings.test.js
│   │   ├── network.test.js
│   │   ├── relay.test.js      # 起動時の表示(startupLines)。中継の動きは integration/relay.test.js
│   │   ├── room-manager.test.js
│   │   ├── message-router.test.js
│   │   └── rate-limiter.test.js
│   └── scripts/
│       ├── build-assets.test.js   # 結合結果が、コミットされている js/game.js / js/vendor.js と一致することを検査
│       └── dev-server.test.js     # 開発サーバーの配信・キャッシュ禁止・src/client/ の外を返さないことを検査
├── integration/
│   ├── relay.test.js          # createRelayServer で中継サーバーを起動し、クライアントで接続するシナリオ(relay.js はここで検証する)
│   ├── lobby.test.js          # 本物の中継サーバーで HostSession / GuestSession を動かし、作成・参加・選択の競合・退出・期限切れを検査
│   ├── game-sync.test.js      # 本物の中継サーバーで HostSession / GuestSession のゲームの部分(待ち合わせ・SNAPSHOT・INPUT・退出)を検査
│   ├── gauntlet-lobby.test.js # gauntlet.js を vm で動かし、偽の LobbyView / セッションで部屋の作成・参加・ロビー・切断の状態遷移を検査
│   ├── gauntlet-online.test.js # ホストとゲストの gauntlet.js を2つの vm で動かし、本物の中継サーバーでつないで開始〜ロビーへの復帰を検査
│   └── gauntlet.test.js       # 本物の gauntlet.js を vm で動かし、複数プレイヤーの振る舞いと1人プレイの回帰を検査
└── helpers/                   # テスト用の共通処理(MessageRouter 用の偽の接続 fake-connection.js、中継サーバーを起動して ws で接続する relay-client.js、呼ばれた値を記録して待てる recorder.js、テスト用プレイヤー生成 factories.js、gauntlet.js を vm で起動する gauntlet-vm.js など)
```

**命名規則**:
- ユニットテスト: `[テスト対象ファイル名].test.js`(例: `src/client/js/coop/team-rules.js` → `tests/unit/coop/team-rules.test.js`)
- 統合テスト: `[機能].test.js`
- 例外: `index-html.test.js`(`index.html` の検査)と `state-machine.test.js`(状態遷移の定義の検査)は対応するファイル名を持たない。`integration/gauntlet.test.js` はゲーム本体(`gauntlet.js`)の統合テストで、`gauntlet.js` にテストを書かない原則の例外である(`docs/architecture.md` の「既存コードの扱い」)。`docs/architecture.md` の「プロトコルのバージョン」が挙げる `?v=` の検査は `index-html.test.js` で行う
- ブラウザ専用のファイル(×)はテストせず、カバレッジの集計からも除く(`docs/architecture.md` のテスト戦略。除外リストは本書の表の × と同じにする)
- E2Eテストは手動のため、ディレクトリを作らない(手順は `docs/functional-design.md` のテスト戦略)

### scripts/(開発用スクリプト)

| ファイル | 内容 |
|---|---|
| `build-assets.js` | `src/client/js/game/*.js` → `src/client/js/game.js`、`src/client/js/game/vendor/*.js` → `src/client/js/vendor.js` を、旧 `Rakefile` と同じ順序で結合する |
| `dev-server.js` | ゲームの開発サーバー(`npm run dev`)。`src/client/` を配信し、すべての応答に `Cache-Control: no-store` を付ける。`src/client/` の外のファイルは返さない。Node.js の標準モジュールと `src/server/network.js`(起動時に LAN の URL を表示する)だけで動く。本番配信には使わない |

- 結合の対象と順序はスクリプト内に配列で持つ。旧 `Rakefile` に定義されていた順序は以下(Git の履歴でも確認できる):
  - `vendor.js`: stats.js → sizzle.js → animator.js → audio-fx.js → state-machine.js
  - `game.js`: base.js → game.js → pubsub.js → dom.js → key.js → math.js
- 現在の `game.js` / `vendor.js` は、この順序で単純に連結した内容と一致することを確認済み
- `node scripts/build-assets.js --check` は書き込まずに比較だけを行い、一致しなければ失敗する。`tests/unit/scripts/build-assets.test.js` も同じ比較を行い、生成物の再生成忘れを `npm test` で検出する

### docs/(永続ドキュメント)

**配置ドキュメント**:
- `product-requirements.md`: プロダクト要求定義書
- `functional-design.md`: 機能設計書
- `architecture.md`: アーキテクチャ設計書
- `repository-structure.md`: リポジトリ構造定義書(本ドキュメント)
- `development-guidelines.md`: 開発ガイドライン
- `glossary.md`: 用語集
- `ideas/`: 壁打ち・ブレインストーミングの成果物(`initial-requirements.md` 等)

**表記ルール**: ドキュメント内で `js/` `css/` などを `src/client/` を省いて書いた場合は、`src/client/` 配下を指す。

### アセット(src/client/css/ images/ sounds/ levels/)

- 構造は変更しない
- マルチプレイ用に追加するアセットは既存ディレクトリに置く(残機アイコン `images/life.png` 16×16 など)。CSS は `css/gauntlet.css` に追記する(ロビー用が100行を超える場合は `css/lobby.css` に分ける。上記「index.html と CSS の変更」)
- `levels/`: 本編の `level1.png`〜`level10.png`(Dungeon One〜Ten)、練習用の `trainer1.png`〜`trainer7.png`、テスト用の `testlevel.png`、レベル作成用の色見本 `reference.png`(ゲームからは読み込まない)。どのファイルを何番目のレベルとして使うかは `gauntlet.js` の `cfg.levels` が決める(現在18件。nlevel は u8 のため255件まで)
- `sounds/`: 各音を `.mp3` と `.ogg` の2形式で持つ(ブラウザごとに再生できる形式が違うため。読み込むのはどちらか一方)

## ファイル配置規則

### ソースファイル

| ファイル種別 | 配置先 | 命名規則 | 例 |
|------------|--------|---------|-----|
| ブラウザ用の新規モジュール | `src/client/js/coop/` | kebab-case.js | `team-rules.js` |
| ゲーム本体の変更 | `src/client/js/gauntlet.js` | (既存) | - |
| 中継サーバー | `src/server/` | kebab-case.js | `room-manager.js` |
| 開発用スクリプト | `scripts/` | kebab-case.js | `build-assets.js` |
| スタイル | `src/client/css/` | kebab-case.css | `gauntlet.css` |

### テストファイル

| テスト種別 | 配置先 | 命名規則 | 例 |
|-----------|--------|---------|-----|
| ユニットテスト | `tests/unit/coop/` `tests/unit/server/` | [対象ファイル名].test.js | `team-rules.test.js` |
| 統合テスト | `tests/integration/` | [機能].test.js | `relay.test.js` |
| テスト用補助 | `tests/helpers/` | kebab-case.js | `fake-socket.js` |

### 設定ファイル

| ファイル種別 | 配置先 | 命名規則 |
|------------|--------|---------|
| クライアント設定(定数) | `src/client/js/coop/config.js` | - |
| 中継サーバーの接続先 | `src/client/js/coop/relay-url.js` | - |
| 中継サーバー設定 | 環境変数(一覧は `docs/architecture.md` のデプロイ構成) | - |
| ツール設定 | プロジェクトルート | `eslint.config.js` |
| npm | プロジェクトルート | `package.json`(下記) |

### package.json

- `"type": "module"` を **入れない**。入れると `.js` が ES Modules として読まれ、本プロジェクトのモジュール形式(`require` / `module.exports`)が動かなくなる
- `engines.node` は `>=24`(`docs/architecture.md` の依存関係管理)
- `private: true` にする(npm に公開しない)
- npm scripts の一覧は `docs/development-guidelines.md` の「npm スクリプト」を正とする(`dev` / `start` / `relay` / `relay:slow` / `test` / `test:coverage` / `lint` / `build:assets`)

## 命名規則

### ディレクトリ名

- 小文字の単語、複数語は kebab-case(既存の `js/game/vendor/` に合わせる)
- 例: `src/client/js/coop/`, `src/server/`, `tests/unit/`

### ファイル名

- JavaScript: kebab-case(`team-rules.js`, `room-manager.js`)
- テスト: `[テスト対象ファイル名].test.js`(例外は「tests/」節)

### 公開名

- クラス・名前空間内の公開名: PascalCase(`Coop.TeamRules`, `RoomManager`)
- 定数: UPPER_SNAKE_CASE(既存の `PLAYER` `MONSTER` `EVENT` に合わせる。例: `Coop.config.TEAM`、`Coop.RELAY_URL`)
- 例外: 定数をまとめた設定オブジェクトそのものは `Coop.config`(小文字)とする
- `js/coop/` の各ファイルの公開名は「src/client/js/coop/」節の表

## 依存関係のルール

### 層間の依存

```
プレゼンテーション層(js/gauntlet.js の Render/Scoreboard/Sounds, js/coop/lobby-view.js)
    ↓ 読み取りのみ
ゲーム層(js/gauntlet.js)
    ↓ 呼び出し
ロジック層(js/coop/ の純粋モジュール)
    ↓
config.js / protocol.js  ←── src/server/ からも参照

ネットワーク層(host-session.js / guest-session.js)
    → ゲーム層の公開メソッド、protocol.js、snapshot-builder.js、interpolator.js、cue-buffer.js
ゲーム層 → ポート game.net(既定値は net.js の NullNet。オンライン時はセッションが提供する HostNet / GuestNet)
プレゼンテーション層(ゲスト)→ player-view-adapter.js
入力層(input-manager.js)
    → input-state.js
計測(perf.js)← gauntlet.js の game.onstats、host-session.js / guest-session.js
```

**禁止される依存**:
- ロジック層 → ゲーム層・ブラウザAPI(❌)
- ゲーム層 → ネットワーク層の内部実装(❌。ゲーム層は「モード」(local/host/guest)を知ってよいが、送信処理は直接呼ばない)。例外はポート `game.net` と、その既定値 `Coop.NullNet` の参照(依存性逆転のための接続口。`docs/architecture.md`)
- `js/game/`(汎用エンジン)→ `Coop`(❌)
- `src/server/` → `src/client/js/coop/` の protocol.js・config.js 以外(❌)
- `scripts/` → `src/server/` の network.js 以外(❌。開発サーバーは中継サーバーの `ws` に依存しない)
- `src/client/` → `src/client/` の外(❌。配信されない)

### 循環依存の禁止

- `js/coop/` 内のモジュールは、`index.html` の読み込み順序で後ろのものに依存してはならない
- 相互に必要になった場合は、共通部分を `config.js` / `protocol.js` か新しい純粋モジュールに切り出す

## スケーリング戦略

### 機能の追加

1. **小規模(ルールの追加・定数の調整)**: 既存の `js/coop/` のファイルを修正
2. **中規模(新しいルールや画面)**: `js/coop/` に新しいファイルを追加し、`index.html` の読み込み順序と本書を更新
3. **大規模(例: 専用サーバー方式への移行)**: 新しいディレクトリを作る前に `docs/architecture.md` を更新する

### ファイルサイズの管理

- 新規ファイル: 300行以下を推奨。500行を超える場合は分割する
- `js/gauntlet.js`: 例外として分割しない(上記「方針」参照)。ただし本プロジェクトの変更で増える行数は、新規ロジックを `js/coop/` に置くことで最小限にする

## 特殊ディレクトリ

### .steering/(ステアリングファイル)

**役割**: 特定の開発作業における「今回何をするか」を定義

**構造**:
```
.steering/
└── [YYYYMMDD]-[task-name]/
    ├── requirements.md      # 今回の作業の要求内容
    ├── design.md            # 変更内容の設計
    └── tasklist.md          # タスクリスト
```

**命名規則**: `20261204-multiplayer-foundation` 形式

- CLAUDE.md の方針(履歴として保持)に従い、Git で管理する

### .claude/(Claude Code設定)

```
.claude/
├── settings.json            # 権限設定
├── commands/                # スラッシュコマンド(/setup-project, /add-feature, /review-docs)
├── skills/                  # スキル(steering, prd-writing など)
└── agents/                  # サブエージェント(doc-reviewer, implementation-validator)
```

### .devcontainer/

- 現在の `devcontainer.json`: Node.js LTS、Claude Code、ポート転送 8000(ゲーム)、作成時の `postCreateCommand`(`python3` パッケージのインストールと `npm ci`。元イメージには `python3-minimal` しかなく `http.server` が使えないため)
- [変更予定] ポート転送に 8787(中継サーバー)を追加する(中継サーバーの実装時)

## 除外設定

### .gitignore

```
node_modules/
coverage/
*.log
.DS_Store
.claude/settings.local.json
.steering/*
!.steering/.gitkeep
```

- `.env` は使わない(中継サーバーの設定はホスティング先の環境変数と `createRelayServer(options)` で渡す)ため含めない
- `.claude/settings.local.json` は個人ごとの Claude Code 設定のため除外する(共有する設定は `.claude/settings.json`)

- `.steering/` は作業中の一時記録のためコミットしない(各自の手元に残す)。空のディレクトリを保つ `.steering/.gitkeep` だけをコミットする。2026-12-08 より前のステアリングファイルは Git の管理から外した(過去のコミットには残っている)
- `src/client/js/game.js` / `src/client/js/vendor.js` は生成物だが、ビルド不要で動かす方針のため **コミットする**

### ESLint の対象

- 対象: `src/client/js/coop/`、`src/server/`、`scripts/`、`tests/`(`ecmaVersion: 2017`)と、`eslint.config.js` 自身(オブジェクトのスプレッドを使うため `ecmaVersion: 2022` の別設定)。設定の内容は `docs/architecture.md` の `eslint.config.js` の例を正とする
- 対象外: `src/client/js/gauntlet.js`、`src/client/js/game/`、`src/client/js/game.js`、`src/client/js/vendor.js`、`node_modules/`、`coverage/`(既存コードのスタイル修正による大量の差分を避ける)
