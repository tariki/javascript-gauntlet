# 技術仕様書 (Architecture Design Document)

本書は `docs/product-requirements.md` と `docs/functional-design.md` を実現するための技術構成を定義する。

**文書ごとの正本**:

| 情報 | 正本 |
|---|---|
| ゲームの振る舞い、メッセージの意味、UI | `docs/functional-design.md` |
| バイト配置、通信量、性能目標と測定方法、中継サーバーの設定値 | 本書 |
| エラーコードの値 | `src/client/js/coop/protocol.js`(一覧は `docs/glossary.md`) |
| ファイル配置 | `docs/repository-structure.md` |

既存コードの行番号(`gauntlet.js:NNN`)は、本書作成時点の `src/client/js/gauntlet.js` のものである。

## 設計方針

1. **ゲーム本体は「ビルド不要の静的サイト」のまま保つ**: ブラウザで `src/client/index.html` を開けば動く既存の性質を壊さない。バンドラー・トランスパイラは導入しない
2. **新規ロジックは Node.js でテストできる形で書く**: DOM に依存しない純粋なロジックを独立ファイルに切り出し、ブラウザと Node.js の両方から読み込めるようにする
3. **既存コードの変更は必要な範囲に限る**: `src/client/js/gauntlet.js` は「単一プレイヤー前提の箇所を複数対応にする」変更と「ゲストモードの差し替え点」にとどめ、新機能は新規ファイルに置く。単一プレイヤー前提の箇所は `game.player` / `this.player` の参照だけで24行(うち11行はキーバインド)ある
4. **依存ライブラリは最小限**: クライアントは追加ライブラリなし。開発・サーバー側も必要最小限

## テクノロジースタック

### 言語・ランタイム

| 技術 | バージョン | 用途 | 選定理由 |
|------|-----------|------|----------|
| JavaScript(既存コード) | ES5 | `gauntlet.js`、`js/game/` | 既存の書き方のまま手を入れる。書き換えによる挙動の変化を避ける |
| JavaScript(新規コード) | ES2017 | `js/coop/`、`src/server/`、`scripts/`、`tests/` | 対象ブラウザ(最新版 Chrome/Firefox/Safari/Edge)と Node.js はすべて ES2017 をネイティブ実行できるため、トランスパイル不要。`class` / `const` / `async` が使え、可読性が上がる |
| Node.js | LTS(v24 以上。devcontainer の `lts` 指定に従う) | 中継サーバー、テスト、開発用スクリプト | devcontainer に既に含まれる。WebSocket サーバーを少ないコードで書け、組み込みテストランナー(`node:test`)が使える |
| npm | Node.js 同梱版 | 開発用依存の管理 | Node.js に同梱され追加インストール不要。`package-lock.json` で依存を固定できる |

### フレームワーク・ライブラリ

| 技術 | バージョン | 用途 | 選定理由 |
|------|-----------|------|----------|
| 既存 vendor ライブラリ(state-machine / animator / sizzle / stats / audio-fx) | 同梱版のまま | 状態遷移・アニメーション・DOM・FPS表示・音声 | 既存コードが依存しており、置き換える理由がない |
| Gamepad API | ブラウザ標準 | ゲームパッド入力 | 追加ライブラリ不要。標準配置(`mapping === 'standard'`)のゲームパッドのみ対応 |
| WebSocket(ブラウザ) | ブラウザ標準 | 中継サーバーとの通信 | 追加ライブラリ不要。サーバー経由のため WebRTC のような NAT 越えの問題がない |
| `Intl.Segmenter` | ブラウザ・Node.js 標準 | 表示名の書記素単位の切り詰め | PRD の「見た目の1文字を1と数える」を追加ライブラリなしで実現できる |
| ws | 8.x | 中継サーバーの WebSocket 実装 | Node.js で最も広く使われる軽量な WebSocket 実装。依存が少なく、メッセージサイズ上限(`maxPayload`)と ping を標準で扱える |

### 開発ツール

| 技術 | バージョン | 用途 | 選定理由 |
|------|-----------|------|----------|
| node:test / node:assert | Node.js 組み込み | ユニットテスト・統合テスト | 追加依存ゼロ。CommonJS のモジュールをそのまま読み込める。カバレッジも `--experimental-test-coverage` で取得可能 |
| ESLint | 9.x(flat config) | 新規コードの静的解析 | 未定義変数・未使用変数などのバグを早期検出。対象は新規ディレクトリのみとし、既存コードの大量修正を避ける |
| 開発サーバー(`scripts/dev-server.js`) | 自作(Node.js の標準モジュールのみ) | 開発時の静的ファイル配信(`npm run dev`) | すべての応答に `Cache-Control: no-store` を付け、書き換えた JS を確実に反映させる(`<script>` の `?v=` は `PROTOCOL_VERSION` を上げるまで変えないため、キャッシュする静的サーバーでは古い JS が残る)。localhost で配信するため Gamepad API・クリップボードも使える |
| Python 3 `http.server` | Debian 12 の `python3`(3.11) | 静的ファイル配信の代替 | 標準ライブラリだけで動く。キャッシュを止めるヘッダーは返さない。元イメージには `python3-minimal` しかないため、devcontainer の作成時に `python3` パッケージを入れる |
| 結合スクリプト(`scripts/build-assets.js`) | 自作(Node.js) | `src/client/js/game.js` / `src/client/js/vendor.js` の再生成 | 既存の Ruby/Rake 環境(`Rakefile`)は gem が古く現行 Ruby で動かないため削除した。旧 `Rakefile` と同じ順序で連結するだけの処理を Node.js で実装する |

## アーキテクチャパターン

### 全体構成

```
┌──────────────────────────── ブラウザ(ホスト / ローカル / ゲスト)──────────────────────────┐
│                                                                                          │
│  プレゼンテーション層   Render / Scoreboard / Sounds / LobbyView / PlayerViewAdapter          │
│         ▲                                                                                │
│         │ 読み取り                                                                        │
│  ゲーム層             game / Map / Player / Monster / Generator / Weapon ...              │
│                       (src/client/js/gauntlet.js。ゲストではシミュレーションしない)        │
│         │ 呼び出し(コンストラクタ注入)                                                    │
│         ▼                                                                                │
│  ロジック層(純粋)     TeamRules / Targeting / Camera / Spawn / Collision / InputState      │
│                       (src/client/js/coop/*.js, DOM非依存)                                 │
│                                                                                          │
│  入力層               InputManager(キーボード / ゲームパッド / リモート入力)                │
│  ネットワーク層        HostSession + SnapshotBuilder / GuestSession + Interpolator ── Protocol│
│         ▲ game.net(ポート。ローカルでは何もしない実装)                                   │
└──────────────────────────────────────┬───────────────────────────────────────────────────┘
                                       │ WebSocket(wss)
                          ┌────────────▼────────────┐
                          │ 中継サーバー(Node.js)    │
                          │  src/server/relay.js     │
                          │  └─ Protocol を共有       │
                          └─────────────────────────┘
```

### 各層の責務と依存ルール

#### プレゼンテーション層
- **責務**: Canvas 描画、スコアボード(DOM)、効果音・BGM、ロビー画面
- **許可**: ゲーム層の状態の読み取り、ゲストモードでは補間済みスナップショットの読み取り
- **禁止**: ゲーム状態の変更(描画中に体力やスコアを書き換えない)

#### ゲーム層(`src/client/js/gauntlet.js`)
- **責務**: シミュレーション(移動・衝突・AI・アイテム)、状態遷移、pub/sub
- **許可**: ロジック層の呼び出し、プレゼンテーション層へのイベント発行(pub/sub)、ポート `game.net`(下記)の呼び出し
- **禁止**: ネットワーク層のクラス(`HostSession` / `GuestSession`)への直接依存。ゲーム層からネットワーク層への呼び出しは、すべて `game.net` を通す

#### ロジック層(`src/client/js/coop/` の純粋モジュール)
- **責務**: チーム残機ルール、追跡対象選択、カメラ計算、空きマス探索、衝突の除外条件(Collision)、入力状態の合成など、DOM 非依存の計算
- **許可**: 引数で受け取ったデータの読み書き、コールバックの呼び出し
- **禁止**: `window` / `document` / `game` / `Game` グローバルへのアクセス(Node.js でテストできなくなるため)

#### 入力層
- **責務**: キーボード・ゲームパッド・リモート入力を `PlayerInput` に正規化
- **許可**: `keydown` / `keyup` / `blur` / `visibilitychange` の購読(独自の押下状態テーブルを持つ)、Gamepad API、ネットワーク層からのリモート入力登録
- **禁止**: ゲーム状態の直接変更(`PlayerInput` を返すだけ。適用はゲーム層が行う)
- 既存の `Game.Key`(`src/client/js/game/key.js`)はキーイベントを状態ごとに振り分けるだけで押下状態を持たないため、移動・射撃・ポーションには使わない。ESC・メニュー・ヘルプのキーは既存のまま `Game.Key` で扱う

#### ネットワーク層
- **責務**: 中継サーバーとの接続、メッセージのエンコード/デコード、スナップショットの生成(ホスト・SnapshotBuilder)・補間(ゲスト・Interpolator)、Cue の蓄積(CueBuffer)。SnapshotBuilder / Interpolator / CueBuffer は DOM に依存せず、Node.js でテストできる
- **許可**: ゲーム層の公開面(後述)、Protocol
- **禁止**: シミュレーションロジックの実装(ゲストはシミュレーションを行わない)

#### Protocol(`src/client/js/coop/protocol.js`)
- **責務**: メッセージ種別・エラーコード・サウンド番号表(`SOUND`)・FX 番号表(`FX`)の定数、バイナリのエンコード/デコード、部屋コードの形式定義
- **依存**: `config.js` のみ(ブラウザと中継サーバーの両方から使う)

### ゲーム層の公開面

`Gauntlet` のクロージャが外に返すのは `game` だけで、`Map` / `Player` / `Viewport` / `EVENT` / `TILE` / `FPS` などは非公開である(`gauntlet.js:1816`)。新規モジュールとの接続は次の形にする。

| 方向 | 方法 |
|---|---|
| `gauntlet.js` → `Coop.*` | `gauntlet.js` が `Coop.TeamRules` などを生成し、必要な操作をコールバックで渡す(コンストラクタ注入) |
| ネットワーク層 → ゲーム層 | `game` の公開メソッド・プロパティのみ使う: `game.mode`、`game.team`、`game.map`(`entities`、`nlevel`)、`game.viewport`(`x`、`y`、`w`)、`joinPlayer` / `leavePlayer` / `canJoin`、`game.subscribe`(pub/sub) |
| ゲーム層 → ネットワーク層 | ポート `game.net` だけを呼ぶ(下記) |
| 定数の共有 | `Coop.config` に `FPS` / `TILE` / `VIEWPORT` を複製し、`gauntlet.js` の起動時に一致を確認する。あわせて、`Coop.Protocol.SOUND` の名前がすべて `cfg.sounds` の id にあること、`Coop.Protocol.FX` の名前がすべて既存の `FX` 定数にあること、`cfg.levels.length` が 255 以下(nlevel は u8)であることを確認する(不一致ならコンソールにエラーを出す) |

### ポート `game.net`(ゲーム層 → ネットワーク層)

ゲーム層が通信に関わる処理(Cue の記録、レベル読み込みの待ち合わせ、スナップショットの送信)を呼ぶための接続口。ゲーム層は実装の種類を知らない(依存性逆転)。

```javascript
// game.net が持つメソッド(3つの実装で共通)
{
  addCue(cue),                       // Sounds.playSfx と BGM の操作(Sounds.music)、Map.addFx、EXTRA_LIFE などから呼ぶ
  onLevelLoaded(map, proceed),       // onload の画像読込後に呼ぶ。待ち合わせが済んだら proceed() で play へ進む
  afterDraw(frame),                  // draw の後に毎回呼ぶ(スナップショットの送信判定)
}
```

| 実装 | 使う場面 | 振る舞い |
|---|---|---|
| `NullNet`(`src/client/js/coop/net.js`) | ローカル | `addCue` / `afterDraw` は何もしない。`onLevelLoaded` は即座に `proceed()` |
| `HostNet`(`HostSession` が提供) | ホスト | `addCue` は CueBuffer に積む。`onLevelLoaded` は `level_load` を送り、接続中のゲスト全員の `level_ready`(または15秒)を待って `proceed()`。`afterDraw` は `sendSnapshotIfDue` |
| (ゲスト) | ゲスト | `NullNet` のまま(ゲストはシミュレーションせず、`onLevelLoaded` / `afterDraw` を通らない)。`level_ready` の返信・入力の送信・補間は `gauntlet.js` が `GuestSession` を直接呼ぶ(段階3で `GuestNet` は不要と判断した) |

- **組み立て**(段階3の実装): `game.run` で `game.mode = 'local'`、`game.net = Coop.NullNet` にする。ホストが START したとき(`startOnline`)に `mode = 'host'`、`net = HostSession#net(...)` にし、ゲストは `game_start` を受けたとき(`onGuestGameStart`)に `mode = 'guest'` にする。ゲームの後(`backtolobby`)・部屋を出たとき・切断で `leaveGame` が `local` / `NullNet` に戻す
- **CueBuffer**(`src/client/js/coop/cue-buffer.js`): Cue の蓄積・同一 `sound` の統合・255件の上限処理・繰り越しを行う純粋モジュール。ホストでは SnapshotBuilder が読み出し、テストでは単体で検証する

### ゲストモードの差し替え点

ゲストはシミュレーションを行わず、スナップショットを描くだけである。既存コードのうち、モードによって振る舞いを変える箇所を次に示す。

| 箇所(gauntlet.js) | ローカル / ホスト | ゲスト |
|---|---|---|
| `onload`(L370-381) | 画像を読み、`new Map(nlevel)` の後に `game.net.onLevelLoaded(map, proceed)`。ホストは接続中のゲスト全員(0〜3人。0人なら待たない)の `level_ready` を待つ(機能設計書 UC6) | `level_load` を受けて画像を読み、`new Map(nlevel, true)`(背景だけ: セルと `start` だけ作り、エンティティを生成しない。`Viewport.onStartLevel` が `map.start` を使うため)。読み終えたら `level_ready` を返す。読み込み中に別のレベルの `level_load` が来たら、古い画像の読み込み完了は無視する |
| `onplay`(L383-390) | `START_LEVEL` を発行 | ホストの `state` Cue(playing)で同じ経路を通る。Player の配置は行わない。`loading` への遷移は `level_load` の受信で行う(ホストは loading 中にスナップショットを送らない) |
| `saveLevel`(`onplay` L385、`onwin` / `onlose` で Dungeon One に戻す) | 到達レベルを保存 | 保存しない(ゲストの到達レベルを上書きしない) |
| `winlosefade`(L395-401) | 演出後、ローカルは `finish`、ホストは `backtolobby` | 演出後に `backtolobby` |
| `onfinish`(L412-415)と `leave` / `backtolobby` の後始末 | ハイスコアの保存、全員の `leave()` | ハイスコアは保存しない。`PlayerViewAdapter` と補間バッファを捨てる |
| `onquit` / ESC(L403-409) | ローカルは既存の `confirm()`、ホストは画面内の確認 → `leave`(部屋を閉じる)(段階4で実装: `onEscape` / `confirmLeave`、イベント `leaveroom`) | 画面内の確認 → `leave`(`leave_room` を送る)(同上) |
| `onenterhelp` / ヘルプのキー | 4秒で自動再開。ホストは `help` Cue を記録し、再開(`onresume`)で `state: playing` | 自動再開せず、ヘルプのキーでも再開しない(ホストの `state: playing` で再開) |
| `onJoinRequest` | ローカルは途中参加 | オンライン中(ホスト・ゲストとも)はローカルの途中参加を受け付けない |
| `update`(L435-441) | シミュレーションを進める | 入力の送信と、ホストの Cue で足した FX・通知(EXTRA LIFE!)を進めるだけ(`updateGuest`) |
| `draw`(L443-451) | 既存の描画 + スナップショット送信 | `render.snapshot`(背景専用 Map + 補間済みスナップショット) |
| `Viewport.size`(L1576-1582) | ズームで `game.runner.setSize` | スナップショットの `viewport.w` から同じ計算で `setSize` |
| `Sounds`(L1720-1810 付近) | pub/sub で再生し、効果音は `playSfx` で `sound` Cue、BGM の操作は呼び出し元で `music` Cue を記録(機能設計書の「Sounds」) | pub/sub のハンドラと `onGameOver` は何もしない(`hostOnly`)。`sound` / `music` Cue で再生(`playCueSound` / `playCueMusic`) |
| `Map.addFx` | ホストなら先頭で `fx` Cue を記録 | `fx` Cue で背景専用 Map に FX を足し、`render.entities` で描く |
| `Scoreboard` | `Player` を表示 | `PlayerViewAdapter`(`src/client/js/coop/player-view-adapter.js`)を表示。無敵中の点滅は描画 tick から計算する |
| `Render` | `Render.entities` が `entity.rendered` を記録。`Map.add` がプールから再利用するたびに `gen` を1増やす | `Render.statics`(静的エンティティの表。宝のアニメーションは tick から)と `Render.snapshot`(動くエンティティ)。カメラはスナップショットの `viewport` に合わせる(`followSnapshot`) |
| `saveHighScore` | 保存する | 保存しない |
| `cfg.state.error`(state-machine) | 既存(例外) | 例外を投げずログ出力(順序の乱れた Cue でゲームループを止めない) |

### モジュール形式

バンドラーを使わずにブラウザと Node.js の両方で読み込むため、新規ファイルは以下の形式で書く。依存は「Node.js では `require`、ブラウザでは `root.Coop`」で解決する。

```javascript
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./config.js'));          // Node.js(テスト・中継サーバー)
  else
    (root.Coop = root.Coop || {}).Protocol = factory(root.Coop.config);  // ブラウザ(グローバル名前空間 Coop)
})(this, function(config) {
  'use strict';

  const MSG = { SNAPSHOT: 0x01, INPUT: 0x02 };
  function encodeInputInto(view, flags, seq) { /* ... */ }

  return { MSG, encodeInputInto };   // 複数の公開物はオブジェクトで返す
});
```

- ブラウザでは `src/client/index.html` の `<script>` タグで、依存される側から順に、`src/client/js/gauntlet.js` より前に読み込む(順序は `docs/repository-structure.md`)
- 名前空間は `Coop` に統一する(既存のグローバル `Game` / `Gauntlet` と衝突しない)
- ESLint は `sourceType: 'script'` とし、ブラウザ用ファイルには `globals.browser` と `module` / `require`(読み取り専用)を、`src/server/` には `globals.node` を設定する

```javascript
// eslint.config.js(抜粋)
const js = require('@eslint/js');
const globals = require('globals');
module.exports = [
  // 既存コード・生成物・依存は検査しない(`npx eslint .` で既存コードを検査しないため)
  { ignores: ['src/client/js/gauntlet.js', 'src/client/js/game/**', 'src/client/js/game.js',
              'src/client/js/vendor.js', 'node_modules/**', 'coverage/**'] },
  js.configs.recommended,
  // 機械的に検査できる規約(書式はレビューで確認する。開発ガイドラインの「フォーマット」)
  { rules: { 'no-var': 'error', 'prefer-const': 'error',
             eqeqeq: ['error', 'always', { null: 'ignore' }] } },
  { files: ['src/client/js/coop/**/*.js'],
    languageOptions: { ecmaVersion: 2017, sourceType: 'script',
      globals: { ...globals.browser, module: 'readonly', require: 'readonly' } } },
  { files: ['src/server/**/*.js', 'scripts/**/*.js', 'tests/**/*.js'],
    languageOptions: { ecmaVersion: 2017, sourceType: 'commonjs', globals: globals.node } },
  { files: ['eslint.config.js'],   // 設定ファイル自体はオブジェクトのスプレッド(ES2018)を使うため別扱い
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: globals.node } },
];
```

- 新規コードはすべて `ecmaVersion: 2017` で検査し、ES2018 以降の構文(オブジェクトのスプレッド、`?.` など)を使ったら検出する
- 推奨ルールに加えて `no-var` / `prefer-const` / `eqeqeq`(`== null` は許可)を有効にする。インデント・行の長さ・セミコロン・クォートは ESLint 9 で本体のルールから外れたため検査せず、レビューで確認する(整形ツールは導入しない)
- `package.json` には `"type": "module"` を **入れない**(入れると `.js` が ES Modules として読まれ、本書のモジュール形式と `require` が動かなくなる)

### オンライン同期方式(ホスト権威 + スナップショット)

| 項目 | 方式 | 理由 |
|---|---|---|
| シミュレーション | ホストのみ実行 | 既存コードは乱数を多用し決定的でない。ホストだけが計算すれば同期ずれが原理的に起きない |
| ゲスト→ホスト | INPUT(ボタンの押下状態と seq)を、状態が変わったときだけ送信 | WebSocket は TCP 上で動くためメッセージは失われず、定期的な再送は不要。ポーション(`nuke`)もボタンの押下状態をそのまま送り(押した・離したという変化ではなく、現在の状態)、ホストが「押している → 離した」の変化を検出して発動する。ゲストはタブのフォーカスを失ったとき全ボタンを離した INPUT を送る |
| ホスト→ゲスト | スナップショットを 20Hz で送信 | 60Hz 送信は通信量が3倍になる。20Hz + 補間で見た目の滑らかさを保つ |
| スナップショットの生成時刻 | `draw` の後(前回の送信から3フレーム以上。勝敗時のズームアウト中(`lost` / `won`)は6フレーム以上。かつ1回の `draw` で最大1件) | エンティティのスプライト位置と表示可否は `draw` 中の `onrender` が決める(`gauntlet.js:1705`)。`Game.Runner` は1回の rAF で `update` を複数回呼ぶことがあり(`game.js:66-72`)、`update` 側で数えるとタブ復帰時にバーストする |
| ゲストの描画 | `tick` を時間軸に 100〜150ms 遅らせて補間。勝敗時のズームアウト中(10Hz)は 150〜200ms(機能設計書 A5) | ジッター(到着間隔のばらつき)を吸収する |
| バックプレッシャー | ホストは `WebSocket.bufferedAmount` がスナップショット2件分を超えている間は送信を見送る(Cue・静的エンティティの変化分は繰り越す)。ゲストはタブ復帰時に 250ms より古いスナップショットを **補間用のバッファから** 外す(下記「ゲストの受信処理」) | TCP では欠落の代わりに遅延が起きる。古い状態をため込まないようにする |
| クライアント側予測 | **行わない** | 実装が複雑になる。入力反映の遅延の内訳と、PRD の基準「p95 が往復遅延 + 200ms 以内」との関係は下記「入力反映の遅延の見積もり」 |

**ゲストの受信処理**(スナップショットを補間に使うかどうかと、中身を適用するかどうかを分ける):

| 中身 | 扱い |
|---|---|
| プレイヤー・動くエンティティ・ビューポート | 補間用のリングバッファに入れる。古いもの(タブ復帰時に 250ms より古い、`nlevel` が違う)はバッファに入れない |
| `statics`(動かないエンティティの変化) | 受信したすべてのスナップショットについて、到着順に、ゲストの静的エンティティ表へ **即座に** 適用する(補間に使わないスナップショットでも捨てない)。途中参加のゲストは `level_load` の受信時に表を作り、`level_ready` を返す前に届いたスナップショットの `statics` も適用する |
| Cue(`sound` / `fx` 以外) | 捨てない。補間の描画時刻がそのスナップショットの `tick` に達したときに処理する(絵と合わせる)。補間に使わないスナップショットの Cue は受信時に即座に処理する |
| Cue(`sound` / `fx`) | 補間の描画時刻が `tick` に達したときに再生する。補間に使わないスナップショットのものは捨てる(古い演出を後から鳴らさない) |

**入力反映の遅延の見積もり**(ゲストがボタンを押してから、その結果が自分の画面に出るまで。往復遅延を除いた分):

| 内訳 | 典型 | 最悪(補間100ms) | 最悪(補間150ms) |
|---|---|---|---|
| ゲストの送信待ち(次の `update` まで) | 8 | 16 | 16 |
| ホストの処理待ち(次の `update` まで) | 8 | 16 | 16 |
| スナップショットの送信間隔 | 25 | 50 | 50 |
| 補間の遅延 | 100 | 100 | 150 |
| ゲストの描画待ち | 8 | 16 | 16 |
| 中継サーバーの処理 | 2 | 10 | 10 |
| 合計 | 約151ms | 約208ms | 約258ms |

- 最悪値は基準の 200ms を超えるため、PRD の合格基準は **p95** で判定し、最大値は記録だけにする(PRD F6・性能要件)
- 補間の遅延は通常 100ms で、受信間隔が乱れたときだけ 150ms まで広げる(機能設計書 A5)。p95 が基準を超える場合は、広げる上限を下げるか、P1「クライアント側予測」を実施する

## 通信プロトコル詳細

### WebSocket フレームの使い分け

| フレーム | 用途 | 中継サーバーの扱い |
|---|---|---|
| テキスト(JSON) | 部屋管理(create_room / join_room 等)、ping、ロビー・レベル読み込みのアプリケーションメッセージ | 部屋管理は解釈する。`relay` の `data` は解釈しないが、送信者がゲストなら宛先をホストに固定する |
| バイナリ | ゲーム中の `INPUT` / `SNAPSHOT` | 先頭1バイトの宛先/送信元を書き換え、ペイロード先頭の種別バイトと長さを検査して中継する |

- ブラウザの `WebSocket.binaryType` は `'arraybuffer'` に設定する(既定の `'blob'` は読み取りが非同期になる)
- 中継サーバーでは `ws` が渡す `Buffer` は大きな領域の一部であることがあるため、`byteOffset` を考慮して読む

### バイナリフレームの形式

部屋内の各接続に **ピア番号**(0 = ホスト、1〜3 = ゲスト。空いている最小番号を割当)を振り、バイナリフレームの先頭1バイトで宛先・送信元を表す。ピア番号は JSON の `room_created` / `room_joined` / `peer_joined` / `peer_left` でも伝える。

- クライアント → サーバー: `[u8 宛先ピア番号] + ペイロード`
  - ホスト: 1〜3 = そのゲスト、0xFF = 全ゲスト(中継サーバーが複製する)
  - ゲスト: 値は無視され、常にホスト宛になる
- サーバー → クライアント: `[u8 送信元ピア番号] + ペイロード`

ペイロードの先頭1バイトはメッセージ種別:

| 種別 | 値 | 方向 | 中継サーバーの検査 |
|---|---|---|---|
| SNAPSHOT | 0x01 | ホスト → ゲスト | ホストからのみ許可 |
| INPUT | 0x02 | ゲスト → ホスト | ゲストからのみ許可。ペイロード長が3バイトちょうど |

許可されない種別・長さのフレームを受けたら `INVALID_MESSAGE` で切断する。すべての多バイト整数はリトルエンディアン(`DataView` の `littleEndian = true`)。

### INPUT(3バイト)

| オフセット | 型 | 内容 |
|---|---|---|
| 0 | u8 | 種別 = 0x02 |
| 1 | u8 | ボタンの押下状態: bit0 up / bit1 down / bit2 left / bit3 right / bit4 fire / bit5 nuke(上位2ビットは0。受信側は無視する) |
| 2 | u8 | seq(送信のたびに1増える。255の次は0) |

### SNAPSHOT

**ヘッダ(20バイト)**

| オフセット | 型 | 内容 |
|---|---|---|
| 0 | u8 | 種別 = 0x01 |
| 1 | u32 | tick(ホストのフレーム番号) |
| 5 | u8 | nlevel |
| 6 | u16 | viewport.x(1/4ピクセル単位) |
| 8 | u16 | viewport.y(1/4ピクセル単位) |
| 10 | u16 | viewport.w(ピクセル。勝敗時のズームで変わる。h は `w × VIEWPORT.TH / VIEWPORT.TW`) |
| 12 | u8 | team.lives |
| 13 | u8 | プレイヤー数 P |
| 14 | u16 | 動くエンティティ数 E(最大1,000) |
| 16 | u16 | 動かないエンティティの変化数 S |
| 18 | u8 | Cue 数 C(最大255) |
| 19 | u8 | 予約(0) |

- 1/4ピクセル単位の u16 は 16,383 ピクセル(512タイル)まで表せる。既存レベルはすべてこれより小さい(レベル読み込み時に確認する)

**プレイヤー(24バイト × P)**

| 型 | 内容 |
|---|---|
| u8 | slot |
| u16 / u16 | x / y(ピクセル) |
| u8 | frame(スプライトの列オフセット) |
| u16 | health(65535 で飽和) |
| u32 | score |
| u8 / u8 | keys / potions |
| u8 | flags: bit0 予約(常に1。プレイヤー欄には参加中のプレイヤーだけを入れるため)/ bit1 dead / bit2 spectating / bit3 exiting / bit4 invulnerable / bit5 frozen / bit6-7 予約 |
| u8 / u8 | hurting / healing(発光の残りフレーム) |
| u8 / u8 | exiting.count / exiting.max(出口アニメーション) |
| s16 / s16 | exiting.dx / exiting.dy(出口までの差分。ゲストの `Render.player` が出口へ吸い込まれる動きを描くのに使う) |
| u8 | ackSeq(このプレイヤーに最後に適用した INPUT の seq) |

**動くエンティティ(11バイト × E、id 昇順)**

| 型 | 内容 |
|---|---|
| u16 | id(`map.entities` のインデックス) |
| u8 | gen(世代番号。プールから再利用されるたびに1増える) |
| u8 / u8 | sx / sy(スプライトシート上のタイル位置、frame 反映済み) |
| u16 / u16 | x / y(描画位置、dx/dy 反映済み) |
| u8 / u8 | w / h(描画サイズ、ピクセル) |

- 対象はモンスターと武器のうち、`active` で、`onrender` が `false` を返さず(透明化中のモンスターなどを除く)、ビューポート+1タイルの範囲にあるもの
- **`onrender` の結果**: `Render.entities`(`gauntlet.js:1705`)は `onrender` の戻り値を保存しない。`Render.entities` を変更し、評価した結果を `entity.rendered`(true / false)に記録する。SnapshotBuilder はこの値を読み、`onrender` は呼ばない(2回呼ぶとアニメーション計算が二重になる)。`Render.entities` の条件式は `active && onrender() !== false && !outside` の順に評価するため、`onrender` は画面外判定の前に、`active` なエンティティすべてで呼ばれる(画面外のものも `entity.rendered` が決まる)
- `draw` が描画しない状態(`loading` など。`canDraw` が偽)では `entity.rendered` が更新されないため、スナップショットの送信は `game.net.afterDraw` から、`canDraw` が真のときだけ行う
- **1,000件を超える場合**: 想定外の事態に対する安全弁であり、通信量を抑える手段ではない。「武器 → モンスター」の順に、それぞれ id 昇順で先頭から1,000件を送り、超えた分はそのスナップショットでは送らない(コンソールに警告を出す)。毎回入れ替えて送ることはしない(表示がちらつくため)
- id 昇順で送ることで、ゲストは前後のスナップショットを1回の走査(マージ)で突き合わせられる

**動かないエンティティの変化(11バイト × S)**

| 型 | 内容 |
|---|---|
| u16 | id |
| u8 | flags: bit0 removed |
| u8 / u8 | sx / sy |
| u16 / u16 | x / y |
| u8 / u8 | w / h |

- 扉・宝・生成器・出口が対象。全件はレベル開始時・途中参加時に JSON の `level_load` で送る
- 変化の検出は、前回送った値との比較で行う。宝のアニメーション(GOLD の3フレーム)は比較に含めず、`sx` は frame 0 の値を送る。アニメーションはゲストが `tick` から計算する(`level_load` の `anim`)。これにより、宝(金貨を含む)が多いレベル(最大約88個。Dungeon Five)でも変化分は扉の開閉・アイテムの取得・生成器の損傷だけになる

**Cue(可変長 × C)**

| 種別値 | 内容 | 追加データ |
|---|---|---|
| 0x01 sound | 効果音 | u8 サウンド番号(`protocol.js` の固定の番号表 `SOUND`。効果音のみで BGM は含まない。内容は機能設計書の「番号表」。音を追加したら `PROTOCOL_VERSION` を上げる) |
| 0x02 extraLife | 残機増加通知 | なし |
| 0x03 help | ヘルプ表示の開始(ゲストは `playing` → `help`) | u8 レベル番号(ヘルプ文はゲストも `cfg.levels` から引ける) |
| 0x04 state | 状態遷移 | u8(0 予約(loading。送らない)/ 1 playing / 2 予約(help。ヘルプの開始は `help` Cue だけで伝える)/ 3 lost / 4 won)。loading は JSON の `level_load` で伝える。ヘルプの終了は `state: playing` |
| 0x05 notice | 通知 | u8 種類(0 left / 1 joined)+ u8 slot(名前はゲストが `lobby_state` から作るスロット → 名前の表で引く。退出者の名前は通知を出し終えるまで残す) |
| 0x06 music | BGM の制御 | u8(0 level:nlevel の曲を再生 / 1 fade:3秒でフェードアウト / 2 stop:すべての BGM を止める / 3 menu)。ホストは `Sounds.music(action)` で、BGM を操作する呼び出し元(`onStartLevel` の level、`onPlayerExiting` の fade / stop、`onGameOver` の stop)で記録する(`stopAllMusic` の中では記録しない。ホストのミュートの切り替えでゲストの BGM を止めないため)。最終レベルの勝利時の既存の `this.sounds.game.stop()` は `stopAllMusic()` に置き換えた。menu は現状記録しない |
| 0x07 fx | 演出 | u8 FX 番号(`protocol.js` の固定の番号表 `FX`)+ u16 x + u16 y + u8 遅延フレーム(ゲストが自分で再生する) |

- Cue はホストの `Sounds.playSfx` / BGM の操作(`Sounds.music`)と `Map.addFx` で、ミュート判定・`DEBUG.NOFX` の判定より **前** に記録する(`DEBUG.NOFX` は既存の `addFx`(`gauntlet.js:830`)が参照するが、`DEBUG` に定義がなく常に偽。記録は `addFx` の先頭で行う)
- `sound` は同じスナップショット内で同じ番号を1件にまとめる。送信を見送ったとき、`sound` / `fx` は捨て、それ以外の Cue と動かないエンティティの変化は次回へ繰り越す
- Cue が255件を超える場合は、`sound` の統合 → `fx` の破棄 → `sound` の破棄の順に減らす。それ以外の Cue は次回へ繰り越す(機能設計書の Snapshot の制約)

**サイズ見積もり**:

レベル画像から数えたモンスターの総数は Dungeon Five で約141、Dungeon Eight で約258(生成器から出る分を除く)。通常プレイではそのうち画面付近にいる分だけを送る。

| 場面 | 内容 | 1件 | 20Hz |
|---|---|---|---|
| 通常(画面内のモンスター・武器 150件) | 20 + 24×4 + 11×150 + 変化・Cue 約50 | 約1.8KB | 約290kbps |
| 混雑(300件) | 20 + 96 + 11×300 + 50 | 約3.5KB | 約554kbps |
| 勝敗時のズームアウト(マップ全体、約300件) | 同上 | 約3.5KB | **10Hz に落として** 約277kbps |
| 最大(1,000件 + 変化200件 + Cue 255件) | 20 + 96 + 11×1,000 + 11×200 + 7×255 | 約15.1KB(15,101B) | (安全弁。想定外) |

- 1 kbps = 1,000 bps とする
- 通常場面で平均約290kbps と見積もり、PRD の「平均500kbps以下」はこの通常場面を含む60秒移動平均で評価する。混雑場面が長く続くと60秒平均でも500kbps を超えうる
- 勝敗時のズームアウト中(`lost` / `won`)は送信を10Hzに落とす
- 動くエンティティの上限(1,000件)は安全弁であり、通信量を抑える手段ではない。実測で60秒平均が500kbps を超えるレベルがあった場合は、(1) 対象範囲を「ビューポート+1タイル」から「ビューポート内」に狭める、(2) そのレベルの混雑時だけ送信を15Hz に落とす、の順に対処し、補間遅延への影響を性能要件の測定で確認する
- 見積もりは、実装時に各レベルの「画面内の最大エンティティ数」を実測して置き換える(性能要件の測定方法を参照)
- **送信バッファ**: SnapshotBuilder は最大サイズを収める 16KB の `ArrayBuffer` を1つ事前に確保して使い回す。ゲストの受信側のリングバッファも1件 16KB で確保する。動かないエンティティの変化が1回で200件を超える場合は、超えた分を次回へ繰り越す

### JSON メッセージの上限

| 送信者 | 上限 |
|---|---|
| ホスト | 64KB(`level_load` の動かないエンティティ一覧を含むため。既存レベルの最大は Dungeon Five の173件で、1件約86バイト(`anim` 付きの宝は約120バイト)として約15〜20KB) |
| ゲスト | 1KB |

### プロトコルのバージョン

- `protocol.js` に定数 `PROTOCOL_VERSION`(整数)を定義する。メッセージ上のフィールド名は `protocolVersion`(`create_room` / `join_room`)で、値はこの定数である
- 次のいずれかを変えたら1上げる: バイナリ形式、メッセージ・Cue の種別と意味、サウンド番号表 `SOUND`、FX 番号表 `FX`
- ホストの `create_room` で部屋に記録し、ゲストの `join_room` で一致を検査する。一致しない場合は `error: VERSION_MISMATCH` を返す
- 再読み込みでも古いファイルがキャッシュから使われないよう、`index.html` の `src` 属性を持つ **すべての** `<script>` タグ(`vendor.js` / `game.js` / `js/coop/*.js` / `gauntlet.js`。`src` のないインラインの `<script>` と CSS の `<link>` には付けない)に `?v=<PROTOCOL_VERSION>` を付け、`PROTOCOL_VERSION` を上げるときに合わせて書き換える。書き換え忘れを防ぐため、ユニットテスト(`tests/unit/coop/index-html.test.js`)で「`index.html` の `<script src>` すべてに `?v=` があり、値が `PROTOCOL_VERSION` と一致する」ことと、「`src/client/js/coop/` の全ファイルが `index.html` で読み込まれている」ことを検査する

### 死活確認

| 送信者 | 方法 | 間隔 | 応答がないとき |
|---|---|---|---|
| 中継サーバー | `ws` の `ping()`(WebSocket の制御フレーム) | 30秒 | 次の ping までに pong がなければ `terminate()`。ホストなら部屋を破棄、ゲストなら `peer_left` |
| クライアント | JSON の `ping {t}` → `pong {t}` | 10秒 | 最後に何らかのメッセージ(pong・スナップショット・JSON)を受信してから30秒たったら「Connection lost」 |

- 中継サーバーの判定は ping を送るときに前回の pong の有無を見るため、応答が途絶えてから切断まで最大約60秒かかる
- クライアントの ping はクライアント〜中継サーバー間の往復遅延の測定(デバッグ表示)にも使う。中継サーバーが自分で `pong` を返すため、ホストまでの往復遅延と `LATENCY_MS` は含まれない
- **ホストまでの往復遅延**(性能要件の「往復遅延」): `?perf=1` のときだけ、ゲストは `relay` で `perf_ping {t}` をホストへ送り、ホストは同じ `t` を `perf_pong` で返す。ゲストはその往復時間を記録する(中継サーバーの `LATENCY_MS` も含まれる)
- 判定は「最後の受信から30秒」かつ「応答のない ping を送ってから10秒以上」のときに切断扱いにする(`relay-connection.js` の `tick`)。背面のタブでタイマーが間引かれて ping が送れなかった間は pong も来ないため、間引かれた後の最初の判定ではまず ping を送って応答を待つ。応答待ちの `create_room` / `join_room` は、切断されたら時間切れを待たずに失敗にする
- 判定は「最後の受信からの経過時間」で行い、受信は WebSocket のイベントで記録する。ブラウザは背面のタブのタイマーを間引くため、ping の送信が遅れても応答待ちの判定がずれないようにする(判定自体もタイマーで行うため、背面のタブでは遅れて判定されることがあるが、誤って早く切断することはない)
- ロビーで待っている間も ping が流れるため、ホスティング先のアイドルタイムアウトで切られない

## データ永続化戦略

サーバー側にデータは保存しない。クライアントは既存どおりブラウザの localStorage のみを使う。

| データ種別 | ストレージ(キー) | フォーマット | 理由 |
|-----------|----------|-------------|------|
| 到達レベル・ハイスコア(既存) | localStorage(`gauntlet.nlevel`、`gauntlet.score`、`gauntlet.who` など `STORAGE` のキー) | 文字列 | 既存仕様のまま。ホストとローカルのみ保存する |
| ミュート設定(既存) | localStorage(`mute`) | 文字列 | 既存仕様のまま |
| 表示名(新規) | localStorage(`gauntlet.name`。`STORAGE` には加えない) | 文字列(最大12書記素) | 次回参加時の入力を省く。`STORAGE` 外にすることで、既存の消去処理の対象にしない |
| 部屋・接続情報 | 中継サーバーのメモリ | JavaScript オブジェクト | 揮発でよい(PRD: 永続保存しない) |

**バックアップ**: 対象データがすべて揮発・再生成可能なため、バックアップは行わない。

**互換性**:
- 既存の `STORAGE.VERSION`(保存データのバージョンを記録するキー)による消去処理(`game.clean`、`gauntlet.js:582-589`)は維持する
- `VERSION`(`gauntlet.js:9`。レベル画像のキャッシュバスターも兼ねる)は **上げない**。到達レベルとハイスコアの意味はマルチプレイ対応後も変わらず、上げると既存の保存データが消えるため
- **リリースのバージョン**: `package.json` の `version` とタグ(`v2.0.0` など)で表し、セマンティック バージョニングに従う。変更点は `CHANGELOG.md` / `CHANGELOG.ja.md`(Keep a Changelog 形式)に書く。原作は 1.0.0 で、このフォークの最初のリリースを 2.0.0 とした。上の `VERSION` とは別物で、リリースのたびに上げない

## デプロイ構成

| 対象 | 開発環境 | 本番環境 |
|---|---|---|
| 静的ファイル(ゲーム本体) | `npm run dev`(`scripts/dev-server.js`。ポート 8000、キャッシュさせない) | 任意の静的ホスティング(例: GitHub Pages。配信対象は `src/client/` のため、GitHub Actions でこのフォルダを公開する)。HTTPS 必須(Gamepad API とクリップボードが HTTPS でしか使えない) |
| 中継サーバー | `npm run relay`(`ws://localhost:8787/ws`) | WebSocket に対応した PaaS(選定基準は下表)。`npm start` で起動する |

- **中継サーバーの接続先**: `src/client/js/coop/relay-url.js` に既定値(開発: `ws://localhost:8787/ws`)を書き、本番配信時はこのファイルだけを書き換える(中継サーバーが読み込む `config.js` / `protocol.js` とは分ける)
- **ローカルネットワーク(LAN)で遊ぶ**: 既定値が localhost のままで、ページを localhost 以外のホスト(LAN の IP アドレスなど)から開いたときは、既定値のホスト名だけをページのホスト名に替えてつなぐ(ページを配ったホストにだけつなぐため、下の `?relay=` の制限とは衝突しない)。サーバー役の PC で `npm run dev` と `ALLOWED_ORIGINS=http://<IP>:8000 npm run relay` を動かし、全員が `http://<IP>:8000/` で開く(手順は README の「Playing on a local network」)
  - devcontainer のポート転送はホストの localhost にしか開かないため、LAN で遊ぶときはサーバー役の PC で直接 Node.js を動かす
  - `http://<IP>` は安全なコンテキストではないため、クリップボードが使えない(招待URLを手でコピーする表示になる)。ブラウザによってはゲームパッドも使えない
- **デバッグ用の上書き**: クエリ `?relay=<url>` は、ページが `localhost` で開かれているときだけ受け付ける(悪意のある招待URLで、部屋コードと表示名を第三者のサーバーへ送らせないため)。クエリの読み取りには `URLSearchParams` を使う(既存の `Game.qsValue` は英数字のみを想定しており URL や部分一致に向かない)

**中継サーバーのホスティング先の選定基準**(フェーズ2の実装開始時に、この基準で候補を比較して決める):

| 基準 | 条件 | 理由 |
|---|---|---|
| WebSocket | 長時間の接続を維持できる | 1セッション30分以上 |
| スリープからの復帰 | 30秒以内 | 中継サーバーを最初に起こすのは部屋を作るホストであり、その待ち時間を短くするため(ゲストが参加するときはホストがすでに接続しているため、ゲストの「参加までの時間」には通常含まれない) |
| リージョン | 日本または近隣(東京など) | ゲスト → 中継 → ホストの経路の往復遅延に直結する |
| 転送量 | 月20時間のプレイで約8GB以上(混雑場面が多い場合は約15GB) | 4人部屋1つで、中継サーバーの送信は通常約870kbps(3ゲスト × 約290kbps)≒ 約390MB/時間。混雑場面(約554kbps)が続くと約1.66Mbps ≒ 約750MB/時間 |
| 費用 | 無料枠または少額 | 個人プロジェクトのため |

**中継サーバーの設定**(環境変数):

| 環境変数 | 既定値 | 内容 |
|---|---|---|
| `PORT` | 8787 | 待ち受けポート |
| `ALLOWED_ORIGINS` | `http://localhost:8000,http://127.0.0.1:8000` | 接続を許可する Origin(カンマ区切り) |
| `MAX_ROOMS` | 10 | 同時部屋数の上限 |
| `MAX_CONNECTIONS` | 50 | 同時接続数の上限(部屋に入っていない接続を含む) |
| `MAX_CONNECTIONS_PER_IP` | 8 | 同じIPアドレスからの同時接続数の上限 |
| `MAX_ROOMS_PER_IP` | 2 | 同じIPアドレスから作れる同時部屋数の上限(1つの IP が部屋の大半を占有するのを防ぐ) |
| `ROOM_IDLE_MINUTES` | 30 | ゲームが一度も始まらないまま、この時間が過ぎた部屋を閉じる(ホストと全ゲストに `room_closed {reason: 'idle'}`。表示は機能設計書 UC5) |
| `TRUSTED_PROXY_HOPS` | 0 | 接続元 IP の決め方。0 なら TCP の接続元アドレスを使い、`X-Forwarded-For` を無視する。n(1以上)なら `X-Forwarded-For` の右から n 番目のアドレスを使う(PaaS の TLS 終端・リバースプロキシの段数に合わせる。本番では必ず設定する) |
| `LATENCY_MS` | 0 | **開発・テスト専用**。中継する各メッセージを片道この時間だけ遅らせる(往復遅延は2倍増える)。`NODE_ENV=production` のときは無視する |
| `STATS` | 0 | 1 のとき、接続ごと(部屋コードとピア番号で識別)の受信・送信バイト数を60秒移動平均の kbps で10秒ごとにログ出力する。ホストの上りは「ホスト接続の受信」、ゲストの下りは「そのゲスト接続の送信」として読む |

- すべての設定は環境変数のほか、`createRelayServer(options)` の引数でも上書きできる(テストで上限を緩める・`LATENCY_MS` を指定するため)
- 環境変数にしない固定値(ping の間隔 30秒・部屋に入るまでの猶予 10秒・送信レート・メッセージサイズ・ログの間隔など)は `src/server/settings.js` の `FIXED` にあり、`createRelayServer(options)` でだけ上書きできる(テストで短くするため。`ROOM_IDLE_MS` で空室の期限をミリ秒で渡せる)

- devcontainer では 8000(ゲーム)に加えて 8787(中継サーバー)をポート転送する

## 運用(中継サーバー)

| 項目 | 方針 |
|---|---|
| ログ | 部屋の作成・破棄、接続数、エラーコードを1行ずつ標準出力に出す。表示名・部屋の中身は記録しない。IP アドレスはメモリ上の制限(接続数・部屋数・参加失敗の回数)にだけ使い、ログには出さない。部屋コード(参加の合言葉)はログに出るため、ログは公開しない |
| 監視指標 | 60秒ごとに部屋数・接続数・送信バイト/秒をログに出す |
| ヘルスチェック | HTTP `GET /healthz` に `200 ok` を返す |
| 終了処理 | SIGTERM を受けたら新規接続を止め、全接続を閉じて終了する。再起動で全部屋が消えることは許容する(ゲストは「Connection lost」) |
| 想定外の例外 | ログに出して終了し、ホスティング先の自動再起動に任せる |

## パフォーマンス要件

### フレームレート・応答時間

| 操作 | 目標 | 測定方法 | 測定環境 |
|------|------|---------|---------|
| 4人プレイ中のフレームレート | ホスト・ゲストとも、1秒あたりの描画回数が平均55以上、かつ `update` が毎秒60回行われる | デバッグフラグ(`?perf=1`)有効時、`Game.Runner` の1秒ごとの描画回数と `update` 回数を記録し(計測の置き場所は下記)、1分間の平均をコンソールに出す(stats.js の表示は平均を出さず、リフレッシュレートの高い画面では上限が変わるため使わない) | 一般的なノートPC(4コア/8GB)、最新版 Chrome、60Hz 表示、Dungeon Five 以降のレベル |
| ホストの1フレームの処理時間 | 1回の rAF で行う処理(0回以上の `update` の合計 + `draw` 1回。スナップショット生成を含む)の p95 が 10ms 以内 | `?perf=1` 有効時、`performance.now()` で rAF ごとに上記の合計を1サンプルとして記録し、1分間の p95 を出す(`update` の回数ごとの内訳も記録する) | 同上 |
| スナップショットの生成・エンコード | 1回 1ms 以内 | ユニットテストで 300 エンティティ分を 1000 回エンコードした平均。加えてブラウザで `?perf=1` 有効時に「対象の抽出 + エンコード」を計測 | Node.js(devcontainer)/ 上記ブラウザ |
| ゲストの入力が画面に反映されるまで | p95 が「往復遅延 + 200ms」以内(最大値は記録のみ。見積もりは「入力反映の遅延の見積もり」) | `?perf=1` 有効時、ゲストは INPUT の seq ごとに送信時刻を記録し、その seq が適用されたスナップショット(`ackSeq` が seq に追いついたもの)が **補間の描画時刻に達して描画された** `draw` の時刻との差を記録する(受信時刻ではない。補間の遅延も含める)。seq は u8 で折り返すため、「追いついた」は剰余比較 `((ackSeq - seq) & 0xFF) < 128` で判定する。ackSeq の初期値は 0 のため、ゲストの最初の INPUT の seq は 1 から始める(最初の入力が適用前から「追いついた」と判定されないようにする)。往復遅延は `perf_ping`(死活確認の節)の同じ時間帯の中央値を使う。100回分の p95 と最大値を出す | `LATENCY_MS` で往復 150ms / 250ms を再現 |
| 部屋への参加の応答 | `join_room` の送信から `room_joined` の受信までの p95 が 2秒以内 | 統合テスト(10部屋 × 4接続)と、本番の PaaS での手動確認(参加画面から10回) | Node.js(devcontainer)/ 本番 |
| 体感の操作遅延 | PRD F6 の受け入れ条件(5人中4人) | テストプレイ後のアンケート | 同上 |
| 中継サーバーの中継遅延 | サーバー内処理の p95 が 10ms 以内 | 統合テストで10部屋 × 4接続の疑似クライアントを20Hzで動かし、受信〜送信の時刻差を計測 | Node.js(devcontainer)。本番の PaaS でも1回確認する |

- **計測の置き場所**: 描画回数・`update` 回数・rAF ごとの処理時間は `Game.Runner`(`src/client/js/game/game.js`)で測る。汎用エンジンを `Coop` に依存させないため、`Runner` は計測値を `game` に渡すだけにする: `Runner.update` で1回の rAF の `update` 回数を数え、既存の `updateStats(update時間, draw時間)`(`game.js:56`、`:80`)の末尾で、`this.game.onstats` が定義されていれば `onstats(update時間, draw時間, update回数)` を呼ぶ。`gauntlet.js` の `game.onstats` は `DEBUG.PERF` のときだけ集計モジュール `Coop.Perf`(`src/client/js/coop/perf.js`)に値を渡す。`js/game/game.js` を変更したら `npm run build:assets` で `js/game.js` を再生成する。スナップショットの生成時間と入力反映の遅延は `HostSession` / `GuestSession` 側で計り、同じく `Coop.Perf` に渡す
- **計測の実装**(段階4。`.steering/20261209-online-controls/`):
  - `Game.Runner.timestamp` は `performance.now()`(あれば)にした(1ms 未満の処理時間を測るため)
  - `Coop.Perf` は型付き配列に値を貯め、1分(`config.NET.PERF_REPORT_MS`)ごとに `[perf] <mode> {...}` をコンソールへ出す。出す値は次のとおり
    - `drawsPerSecond` / `updatesPerSecond`
    - `frameP95` / `frameMax`、`byUpdates`(rAF の処理時間を update の回数ごとに)
    - `snapshotAverage` / `snapshotMax`
    - `inputP95` / `inputMax` / `inputCount`(入力反映は100回分たまるまで次の1分に持ち越す)
    - `rttMedian`
  - ゲストは自分のスロットの `ackSeq` だけを見る
  - `perf_ping` は5秒(`config.NET.PERF_PING_INTERVAL_MS`)ごとに送る。ホストは `perf_pong` を `?perf=1` でなくても返す
- **測定結果**(2026-12-09、devcontainer のヘッドレス Chromium、ホスト・ゲストとも同じマシン、Dungeon Two、2人):
  - `relay:slow`(往復 154ms): 入力反映 p95 282ms(基準 354ms)、最大 301ms(100回)
  - `LATENCY_MS=125`(往復 254ms): p95 369ms(基準 454ms)、最大 379ms
  - ホスト: 描画 60回/秒、rAF の処理時間 p95 0.6ms、スナップショットの生成は平均 0.06ms
  - 性能要件の「一般的なノートPC・4人・Dungeon Five 以降」での測定は未実施(人手で行う)
- PRD の KPI「参加までの時間(60秒)」はストップウォッチによる手動測定で、手順は機能設計書の「KPI の測定手順」にある。本書の「部屋への参加の応答(p95 2秒)」はその一部(サーバー側)である
- ブラウザの開発者ツールのネットワーク速度制限は WebSocket に効かない場合があるため、遅延の再現には中継サーバーの `LATENCY_MS` を使う(OS の遅延ツールを使ってもよい)

### リソース使用量

| リソース | 上限 | 測定方法 |
|---------|------|------|
| 通信量(ゲスト1人あたり下り) | 60秒移動平均で500kbps | 中継サーバーの `STATS=1` のログの、そのゲスト接続の送信 |
| 通信量(ホスト上り) | 60秒移動平均で500kbps | 同ログの、ホスト接続の受信。ホストは宛先「全ゲスト」で1回だけ送り、中継サーバーが複製するため、上りは1ゲスト分と同じ |
| 中継サーバーのメモリ | 128MB 以内 | `process.memoryUsage().rss` を監視指標のログに含める |
| ブラウザのメモリ | 既存比 +20MB 以内 | Chrome の開発者ツールで、1人プレイと4人オンラインプレイ(10分後)のヒープを比べる |

## セキュリティアーキテクチャ

### データ保護

- **個人情報**: 扱わない。表示名は任意入力で、中継サーバーはメモリ上で部屋が存在する間のみ保持する
- **通信の暗号化**: 本番は `wss://`(PaaS の TLS 終端を利用)
- **機密情報**: なし(API キー等を使わない)。中継サーバーの設定は環境変数のみ

### 入力検証

| 対象 | 検証内容 | 場所 |
|---|---|---|
| 中継サーバーが受け取る全メッセージ | サイズ(`ws` の `maxPayload` = 64KB。ゲストの JSON は1KB)、JSON の型・必須項目 | 中継サーバー |
| ゲストのメッセージの宛先 | JSON の `relay` もバイナリも常にホスト宛にする | 中継サーバー |
| バイナリの種別と長さ | ゲストは INPUT(3バイト)のみ、ホストは SNAPSHOT のみ | 中継サーバー |
| 送信レート | 1接続あたりトークンバケット(毎秒120、最大240まで蓄積)。超過で切断 | 中継サーバー |
| 部屋に入らない接続 | 接続から10秒以内に `create_room` / `join_room` がなければ切断。部屋を出た後(`leave_room`・部屋が閉じた後)も、部屋に入らないまま10〜20秒たったら切断する(確認は10秒ごと) | 中継サーバー |
| 接続数 | 全体 `MAX_CONNECTIONS`、IPアドレスごと `MAX_CONNECTIONS_PER_IP`。超えた接続は WebSocket のハンドシェイクを HTTP 503 で拒否する(クライアントの表示は「The server is busy. Please try again later」) | 中継サーバー |
| 部屋数 | 全体 `MAX_ROOMS`(超えたら `ROOM_LIMIT`)、IPアドレスごと `MAX_ROOMS_PER_IP`(超えたら `ROOM_LIMIT`) | 中継サーバー |
| 部屋コードの試行 | IPアドレスごとに `join_room` の失敗は1分あたり20回まで。上限に達した IP からの `join_room` は、部屋を探さずに(正しいコードでも)`RATE_LIMITED` を返して切断する(接続し直しても1分間は同じ) | 中継サーバー |
| 接続元 IP | `TRUSTED_PROXY_HOPS` に従って決める(上記の設定)。値が不正・ヘッダが短い場合は TCP の接続元アドレスを使う | 中継サーバー |
| 接続元 | `Origin` ヘッダが `ALLOWED_ORIGINS` に含まれること。ヘッダがない接続は拒否する(テストでは `ws` クライアントに Origin を指定する)。Origin の検査は他サイトからの接続を防ぐためのもので、認証ではない | 中継サーバー |
| 部屋コード | 大文字に変換してから `^[2-9A-HJKMNP-Z]{6}$`(紛らわしい 0/O/1/I/L を除く)を検査。生成は `crypto.randomInt(31)` で偏りなく選ぶ | 中継サーバー・クライアント |
| 表示名 | 制御文字(Cc)と書式制御文字(Cf)を除去し、`Intl.Segmenter` で12書記素に切り詰め。表示は `textContent` | クライアント(表示側)・中継サーバー(保存時) |
| ゲストからの INPUT | 3バイト固定長。上位2ビットは無視 | ホスト |
| ホストからの SNAPSHOT(ゲストの `decodeInto`) | P ≤ 4、E ≤ 1,000、S ≤ 200、C ≤ 255、ヘッダ + 各配列(Cue は種別ごとの長さで積算)の合計が受信した `byteLength` 以下、かつ 16KB 以下。違反したスナップショットは捨ててコンソールに出す(切断はしない) | ゲスト |
| ホストからの `level_load` | 静的エンティティの数が 1,000 以下、各値が数値であること | ゲスト |
| ゲストからの select_character / level_ready | slot が 0〜3 かつ空いていること(参加中のスロットと、他のゲストが予約中のスロットは空きに含めない) / nlevel が現在のレベルと一致すること(不一致なら `level_load` を送り直す) | ホスト |
| 受信メッセージの送信元 | ゲストは `from` がホスト(0)のものだけ受け付ける | ゲスト |

- **エラー表示**: 中継サーバーはスタックトレースなど内部情報をクライアントに返さない(エラーコードと定型メッセージのみ)。Origin の不許可は HTTP 403 で拒否し、クライアントからは接続失敗(「サーバーに接続できません」)に見える
- **ゲストの権限**: ゲストが送れるのは自分の入力・キャラクター選択・`level_ready` のみ。スコア等のゲーム状態はホストだけが決める

## スケーラビリティ設計

### 想定規模

- 同時10部屋・40接続(PRD)
- 1部屋あたりの中継量: スナップショット 20回/秒 × 3ゲスト + 入力 最大60回/秒 × 3ゲスト

### 拡張性

- **部屋数の増加**: 中継サーバーは部屋ごとに独立しており状態を共有しないため、`MAX_ROOMS` / `MAX_CONNECTIONS` を上げて対応する。上げる前に、上記の統合テスト(負荷条件を増やしたもの)で中継遅延とメモリを確認する
- **新しいメッセージ種別**: Protocol に種別値を追加し、`PROTOCOL_VERSION` を上げる。未知の Cue 種別は受信側で無視する
- **人数に応じた難易度調整(P1)**: TeamRules に人数を渡せる構造にしておく
- **再接続(P1)**: ピア番号とスロットの対応をホストが保持しているため、再接続時に同じスロットを割り当てる拡張が可能

## テスト戦略

### ユニットテスト

- **フレームワーク**: `node:test` + `node:assert/strict`
- **対象**: `src/client/js/coop/` のロジック層・Protocol・Interpolator、`src/server/` の部屋管理
- **カバレッジ目標**: Node.js でテストできるファイル(`docs/repository-structure.md` の「Node.jsでテスト可」が ○ のもの)と `src/server/` で、行カバレッジ 80% 以上。ブラウザ専用のファイル(`input-manager.js`、`host-session.js`、`guest-session.js`、`lobby-view.js`)は集計から除く
- **カバレッジの実行**: `node --test --experimental-test-coverage --test-coverage-lines=80 --test-coverage-include="src/client/js/coop/**" --test-coverage-include="src/server/**" --test-coverage-exclude="tests/**" --test-coverage-exclude="src/client/js/coop/{input-manager,host-session,guest-session,lobby-view}.js" "tests/**/*.test.js"`(`npm run test:coverage`。80% を下回ると失敗する)
  - 80% は対象ファイル全体の集計値で判定する(ファイル単位ではない)。テストから一度も読み込まれないファイルは、`--test-coverage-include` に一致しても集計に入らない(Node.js v26 で確認)。そのため、「Node.jsでテスト可」が ○ のファイルには必ず対応するテストファイルを置く(開発ガイドラインの「新しいモジュールを追加するとき」。レビューで確認する)
  - 除外パターンの波括弧(`{...}`)は Node.js の glob で解釈される(Node.js v26 で確認済み)。集計対象のファイルが0件のときは成功扱いになる
- **実行**: `npm test`(`node --test "tests/**/*.test.js"`。ディレクトリ指定ではなくグロブで指定する)

### 統合テスト

- **方法**: テスト内で中継サーバーを空きポートで起動し、`ws` クライアント2〜4本で接続する
- **対象**: 部屋作成 → 参加 → JSON/バイナリ中継 → ゲスト退出 → ホストの `leave_room` / 切断による部屋破棄と全ゲストへの `room_closed`、満員・存在しない部屋・部屋数上限・バージョン違い・Origin 不許可・サイズ/レート超過・ゲストの宛先の強制・ゲストからの SNAPSHOT の拒否・部屋に入らない接続の切断・ping の応答なしでの切断・`MAX_ROOMS_PER_IP` と接続数上限(HTTP 503)・`TRUSTED_PROXY_HOPS` による接続元 IP の決定・`ROOM_IDLE_MINUTES` による自動終了(テストでは短い値を渡す)
- **ロビー**: `HostSession` / `GuestSession` に Node.js の `ws`(Origin を付けたもの)を注入し、本物の中継サーバーで部屋の作成・参加・キャラクター選択の競合・退出・期限切れ・接続断を確かめる(`tests/integration/lobby.test.js`)
- **ゲーム同期**: 同じく本物の中継サーバーで、`game_start` → `level_load` → `level_ready` の待ち合わせ(時間切れ・待ち合わせ中の退出)、SNAPSHOT の中継と補間、INPUT、送信の見送り、ゲーム中の退出、ロビーへの復帰を確かめる(`tests/integration/game-sync.test.js`)
- **負荷**: 10部屋 × 4接続で中継遅延を測る(性能要件)。テストはすべて 127.0.0.1 から接続するため、`createRelayServer(options)` で `MAX_CONNECTIONS_PER_IP` と `MAX_ROOMS_PER_IP` を緩めて起動する

### E2Eテスト

- **ツール**: 手動(チェックリストと KPI の測定手順は `docs/functional-design.md` のテスト戦略を参照)
- **理由**: ゲームパッド・音声・複数台のPC・体感遅延など、自動化のコストに見合わない確認項目が中心のため

### 既存コード(`src/client/js/gauntlet.js`)の扱い

- DOM・Canvas・グローバルに強く依存しており、ユニットテストは書かない
- 振る舞いの回帰は統合テスト `tests/integration/gauntlet.test.js` で検出する。本物の `gauntlet.js` を Node.js の `vm` で読み込み、DOM・Canvas・音はスタブ、レベルは合成したピクセルで動かす(`tests/helpers/gauntlet-vm.js`)。ブラウザを使わないため CI でも動く
- オンラインの画面の状態遷移(`joining` / `lobby` / `disconnected`)は、vm に偽の `LobbyView` とセッションを渡して確かめる(`tests/integration/gauntlet-lobby.test.js`。`startGame({ coop })` で `Coop.*` を差し替え、`pressKey` で `cfg.keys` を実行する)
- オンラインのゲームは、ホストとゲストの `gauntlet.js` を2つの vm で動かし、本物の中継サーバーと `HostSession` / `GuestSession` でつないで確かめる(`tests/integration/gauntlet-online.test.js`。偽物は `LobbyView` だけ。ゲストの補間の時計は手で進める)
- 見た目・音・操作感は統合テストでは確かめられないため、変更時は手動でも「1人プレイが既存どおり動くこと」(PRD F1)を回帰確認する
- 複雑なロジック(出口の二重処理の判定、衝突の除外条件など)は `src/client/js/coop/` に純粋関数として切り出してテスト可能にする、を原則とする
- ESC キーの処理(`onbeforequit` の `confirm()`、`gauntlet.js:403-406`)は、オンライン時は画面内の確認表示に差し替える

## 技術的制約

### 環境要件

- **ブラウザ**: 最新版の Chrome / Firefox / Safari / Edge(デスクトップ)。ES2017、Canvas、WebSocket、Gamepad API、localStorage、`Intl.Segmenter` が必要
- **安全なコンテキスト**: Gamepad API とクリップボードへのコピー(`navigator.clipboard`)は HTTPS または `localhost` でしか使えない。LAN 内の別のPCから `http://<IPアドレス>:8000` で開くとゲームパッドが使えない
- **開発環境**: devcontainer(Node.js LTS、Python 3)
- **必要な外部依存**: 本番では中継サーバー1台(フェーズ2のみ)

### パフォーマンス制約

- ゲームループは既存の固定 60FPS ステップ(`Game.Runner`)に従う。ネットワーク処理はこのループをブロックしない(WebSocket の受信はイベントで受け、次のフレームで反映)
- フレームごとの配列・オブジェクトの新規生成を避ける(既存方針の継続)。スナップショットは事前に確保した `ArrayBuffer` に `DataView` で直接書き込み(`encodeInto`)、ゲストは事前に確保したバッファへ直接読み込む(`decodeInto`)。補間用のスナップショットはリングバッファで使い回す

### セキュリティ制約

- 中継サーバーはメッセージの中身(`relay` の data、バイナリのペイロード)を解釈しない。ただし宛先・種別バイト・長さは検査する
- クライアントは中継サーバーやホストから受け取った文字列を HTML として扱わない

### 互換性の制約

- 1人プレイ・ローカル複数人プレイは中継サーバーなしで動作すること
- 既存のデバッグ用クエリ(`?level=` `?player=` `?nomonsters=1` 等)は引き続き動作すること

**デバッグフラグ**(既存の `DEBUG`、`gauntlet.js:104-118` に追加する):

既存の `Game.qsBool(name)` は `name=(\w+)` の形でしか値を読まないため(`src/client/js/game/game.js:155-168`)、真偽のフラグは `=1` を付けて指定する(`?perf` だけでは有効にならない)。

| クエリ | DEBUG のキー | 内容 | 追加/既存 |
|---|---|---|---|
| `?perf=1` | `PERF` | 性能要件の測定(フレームレート・処理時間・エンコード時間・入力反映の遅延・`perf_ping`) | 追加 |
| `?balance=1` | `BALANCE` | ゲームバランスのログ(機能設計書の KPI の測定手順) | 追加 |
| `?lives=N` | `LIVES` | ゲーム開始時のチーム残機(既定 5、0〜9)。`?lives=0` で観戦・ゲームオーバーをすぐ確かめられる | 追加 |
| `?players=N` | `PLAYERS` | 開始時に N 人(1〜4)を参加させる。2人目以降は空いているスロットに Warrior → Elf の順で入り、操作するコントローラーを持たない(その場に立っている)。複数プレイヤーの衝突・追跡・射撃の確認用。キーボード P2・ゲームパッドで途中参加する人は、残りの空きスロットに入る(4人なら参加できない) | 追加 |
| `?relay=<url>` | (DEBUG ではなく `relay-url.js` が `URLSearchParams` で読む) | 中継サーバーの接続先の上書き(localhost のときだけ) | 追加 |
| `?room=<CODE>` | (同上。`URLSearchParams`) | 招待URL(デバッグ用ではない) | 追加 |
| `?level=` `?player=` `?nomonsters=1` `?nodamage=1` `?noautohurt=1` `?potions=` `?keys=` `?wall=` `?floor=` `?music=` `?grid=1` `?reset=1` `?heap=1` | 既存のまま | 既存のデバッグ用 | 既存 |
- 既存 README の対応ブラウザ(IE9 等)は対象外とする(新規コードが ES2017 のため。IE はサポートが終了している)

## 依存関係管理

開発・サーバー用に `package.json` をリポジトリ直下に追加する(ゲーム本体の実行には不要)。

| ライブラリ | 種別 | 用途 | バージョン管理方針 |
|-----------|------|------|-------------------|
| ws | dependencies | 中継サーバー | `^8.<追加時の最新マイナー>.0`(8.x の範囲で更新) |
| eslint | devDependencies | 静的解析 | `^9.<追加時の最新マイナー>.0`(9.x の範囲で更新。10 以降への移行は別作業) |
| @eslint/js | devDependencies | ESLint 推奨ルール | eslint と同じメジャー |
| globals | devDependencies | ESLint のグローバル定義(browser/node) | 追加時の最新メジャーに `^` を付ける |

**方針**:
- 具体的なバージョンは `package.json` を作成するときに確定し、`package-lock.json` をコミットする(導入時: eslint / @eslint/js `^9.39.5`、globals `^17.15.0`。ws は中継サーバーの実装時に追加する)。devcontainer の作成時に `npm ci` を実行する(`.devcontainer/devcontainer.json` の `postCreateCommand`)
- `npm start` は中継サーバーを起動する(PaaS の既定の起動コマンドに合わせる)
- クライアント(ブラウザ)用のライブラリは npm で追加しない。必要になった場合も既存と同様に `src/client/js/game/vendor/` へ同梱する
- `engines.node` に `>=24` を指定する

## 未決事項・リスク

| 項目 | 内容 | 決める時期 |
|---|---|---|
| 中継サーバーのホスティング先 | 上の選定基準で比較する | フェーズ2の実装開始時 |
| 入力反映の遅延の余裕 | 最悪値(約208〜258ms)は基準を超えるため、p95 で判定する。p95 が超える場合は補間遅延の上限を下げる、またはクライアント側予測(P1) | フェーズ2のテストプレイ |
| 補間遅延の調整幅 | 100〜150ms の適応で足りるか | フェーズ2のテストプレイ |
| 画面内のエンティティ数 | 見積もりは概算。上限1,000件と10Hz への切り替えで足りるか | フェーズ2の実装時に実測 |
| 既存コードの変更量 | ゲストモードの差し替え点が多い。変更のたびに1人プレイの回帰確認が必要 | 継続 |
| ホストの描画停止 | ホストのタブが背面のときだけでなく、ブラウザのウィンドウが他のウィンドウに完全に隠れたときも、Chrome は rAF を止めることがある。その間は全員のゲームが止まる(PRD の前提と同じ扱い)。ホストへの注意表示の文言に「ウィンドウを隠さない」も含める | フェーズ2の実装時 |
| Firefox / Safari の性能 | 性能要件の測定環境は Chrome のみ。Firefox / Safari は動作確認だけで、フレームレートは未測定 | フェーズ2のテストプレイで1回ずつ測る |
| TCP の先頭ブロッキング | WebSocket は TCP のため、パケットが1つ失われると後続のスナップショットもまとめて遅れる。Wi-Fi などの損失がある回線では、一時的に補間が止まって静止する(250ms で静止、2秒で「Connection is unstable」) | フェーズ2のテストプレイで頻度を確認 |
