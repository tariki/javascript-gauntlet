# 設計書: ゲーム同期

## 全体の流れ

```
ホスト                                     ゲスト
START → game_start ─────────────────────→ lobby → starting
onstart: メンバーを joinPlayer
load → Map → HostNet.onLevelLoaded
  level_load {nlevel, statics} ─────────→ load → 背景だけの Map → level_ready
  ← level_ready(全員 or 15秒)
play → Cue state:playing
draw → HostNet.afterDraw → SNAPSHOT ──────→ 受信: statics を即適用 / Interpolator に入れる
                                          draw: 補間して描画、tick に達した Cue を処理
update ← INPUT(変化時のみ)←───────────── update: 入力をまとめて送る
lose/win → Cue state → 演出 → backtolobby  Cue state → 演出 → backtolobby
```

## 純粋モジュール(Node.js でテスト)

### protocol.js(追加)
- `INPUT_BIT`(up 1 / down 2 / left 4 / right 8 / fire 16 / nuke 32)、`encodeInput(flags, seq)` → 3バイト、`decodeInput(bytes, offset, length)` → `{flags, seq}` / null
- `PLAYER_FLAG`、`CUE`(種別値)、`CUE_STATE`、`NOTICE`、`MUSIC`、`SOUND` / `FX` の番号表、サイズ定数(ヘッダ20・プレイヤー24・エンティティ11・変化11・上限 1000 / 200 / 255・バッファ 16KB)
- `writeCues(view, offset, cues)` / `cueSize(cue)`、`readSnapshot(view, offset, length, out)`(使い回しの out に読む。長さ・件数が合わなければ false)
- `PROTOCOL_VERSION` は 1 のまま(まだブラウザ間で互換を保つ相手がいない)

### input-state.js(追加)
- `toFlags(input)` / `fromFlags(flags, out)`

### cue-buffer.js(`Coop.CueBuffer`)
- `add(cue)`、`take()` → 送る Cue(同じ sound を1件に。255件を超えたら fx を新しい順に捨て → sound を捨て、残りの種別は繰り越す)、`dropTransient()`(送信を見送ったとき sound / fx を捨てる)、`clear()`

### net.js(`Coop.NullNet`)
- `addCue` / `afterDraw` は何もしない。`onLevelLoaded(map, proceed)` は即 `proceed()`

### snapshot-builder.js(`Coop.SnapshotBuilder`)
- 16KB の ArrayBuffer を1つ確保して使い回す
- `levelStatics(entities, tile)`: 扉・宝・生成器・出口の全件(`StaticEntity[]`。宝は frame 0、`anim`)。前回値の表を作り直す
- `build(source)` → Uint8Array(バッファの先頭からの view): source = `{ tick, nlevel, viewport, lives, players, entities, tile, ackSeq(player), cues }`
  - プレイヤー: 参加中のみ。flags・出口・発光
  - 動くエンティティ: モンスター・武器のうち `active`・`rendered !== false`・ビューポート+1タイル内。1,000件を超えたら武器 → モンスターの優先で選び、id 順に書く
  - 動かないエンティティ: 前回値と比べて変化したもの(最大200件。超えた分は前回値を更新せず次回へ)
- エンティティの読み方(sx = type.sx + frame、x + dx、TILE + dw など)は `gauntlet.js` の `Render.entities` と同じ

### interpolator.js(`Coop.Interpolator`)
- 16件のリングバッファ(使い回し)。`writable()` → 読み込み先、`commit(arrivalMs)`
- `sample(nowMs, out)`: 最新の tick と受信時刻から描画 tick(最新 − 遅延)を出し、挟む2件を補間する(プレイヤーは slot、エンティティは id + gen、ビューポート)。移動量 96px 超・gen 違い・2件の間が30フレーム超は補間しない。描画 tick が最新を超えたら最新で静止
- 遅延: 基本6フレーム(受信間隔が6フレーム以上なら9)。最近の到着の揺らぎに応じて最大+3フレーム
- `reached(fn)`: 描画 tick が新たに達したスナップショットの Cue を順に渡す。描画 tick より 15 フレーム以上古いものの sound / fx は捨てる
- nlevel が変わったらバッファを捨てる

### player-view-adapter.js(`Coop.PlayerViewAdapter`)
- スロットごとに、`Render.player` と `Scoreboard` が読む形(`type`、`x`、`y`、`frame`、`exiting`、`hurting`、`healing`、`health`、`score`、`keys`、`potions`、`joined`、`dead`、`spectating`、`weak()`、`visible()`、`onrender(frame)`(無敵中の点滅)、`canvas` / `ctx`)。`type` とキャンバスの生成関数は注入する
- `update(view)`: スナップショットのプレイヤーを反映し、いないスロットは `joined = false`

## ネットワーク(ブラウザ依存部は注入でテスト)

### RelayConnection(追加)
- `sendBinary(bytes)`、`onBinary(handler)`(先頭1バイト = 送信元ピア番号)、`bufferedAmount()`

### InputManager(追加)
- `remote(peerIndex)` → ControllerRef(`{kind:'remote', peerIndex}`、同じ番号は同じ参照)、`setRemote(peerIndex, flags, seq)`、`clearRemote(peerIndex)`。`poll()` でリモートの状態も進める(`ackSeq` を記録)
- ゲスト用: `localFlags()` → キーボード P1 と接続中のゲームパッドの押下状態の OR

### HostSession(追加)
- `startGame(nlevel, highScore)` → `[{index, slot}]`(全員に `game_start`、`lobby_state.started = true`)
- `net(game)` → HostNet: `addCue` は CueBuffer へ、`onLevelLoaded(map, proceed)` は `level_load` を送ってゲーム中のゲスト全員の `level_ready`(nlevel 一致)か15秒を待つ、`afterDraw(frame)` は送信判定 → `SnapshotBuilder.build` → `bufferedAmount` がスナップショット2件分を超えていれば見送り(`dropTransient`)
- INPUT を受けたら `onInput(index, flags, seq)`。ゲーム中の `peer_left` は `onPeerLeft(index)`(待ち合わせからも外す)
- `endGame()`: `started = false` の `lobby_state` を送る

### GuestSession(追加)
- `game_start` → `onGameStart(nlevel, highScore)`、`level_load` → `onLevelLoad(nlevel, statics)`(静的エンティティ表を作る)
- SNAPSHOT: `statics` を表に即適用し、nlevel が一致すれば Interpolator へ
- `sendInput(flags)`(変化したときだけ。seq を1増やす)、`sendLevelReady(nlevel)`、`interpolatedView(now)`、`statics()`

## gauntlet.js(ES5)

- `game.mode`('local' / 'host' / 'guest')と `game.net`(既定 `Coop.NullNet`)
- `start` の from に `lobby` を追加。`backtolobby`(won / lost → lobby)を追加
- ホスト: `startOnline` → `session.startGame` → `mode = 'host'`、`net = session.net(this)` → `start`。`onstart` でメンバーを joinPlayer(ホストは P1 キーボード、ゲストは `input.remote(index)`)
- `onload`: ホストは `Map` を作ったら `net.onLevelLoaded(map, play)`。ゲストは `new Map(nlevel, {backgroundOnly: true})`(セルと start だけ)を作って `level_ready`、`state: playing` の Cue で `play`
- `onplay`: ホストは先頭で `state: playing` の Cue。ゲストは配置・保存をせず `START_LEVEL` だけ発行(ビューポート・スコアボード・BGM)
- `onenterhelp`: ホストは `help` Cue。ゲストは自動再開しない(`state: playing` で再開)。`onresume`: ホストは `state: playing` Cue。`onlose` / `onwin`: ホストは `state` Cue。ゲストは到達レベル・ハイスコアを保存しない
- `update`: ゲストはシミュレーションせず、入力をまとめて送る。`draw`: ゲストは `render.snapshot`、ホストは描画後に `net.afterDraw(frame)`
- `Render.entities` は `onrender` の結果を `entity.rendered` に記録。`Map.add` は再利用のたびに `gen` を1増やす
- ゲストのビューポートはスナップショットの x / y / w に合わせる(大きさが変わったら `setSize`)
- `winlosefade` の後: ローカルは `finish`、オンラインは `backtolobby`(後始末は `onfinish` と同じ。ホストは `endGame`)
- ゲーム中にゲストが退出: そのプレイヤーを `leave` し、マップから外す(`unoccupy`)
- オンライン中は ESC(quit)とローカルの途中参加を受け付けない。ゲストでは state-machine の誤った遷移を例外にせずログにする
- 起動時に `SOUND` / `FX` の名前が `cfg.sounds` / `FX` にあるか確認する

## テスト

- ユニット: protocol(INPUT・SNAPSHOT・Cue の読み書きと不正な長さ)、input-state(flags)、cue-buffer、net、snapshot-builder(偽のエンティティ)、interpolator(偽の時計)、player-view-adapter
- 統合: `tests/integration/game-sync.test.js`(本物の中継サーバーで HostSession / GuestSession: game_start → level_load → level_ready の待ち合わせ・15秒の時間切れ(短縮)・SNAPSHOT の中継と復元・INPUT・ゲーム中の退出)
- vm: `tests/integration/gauntlet-online.test.js`(本物の gauntlet.js をホストとゲストの2つ動かし、偽の中継(メモリ上)でつないで、開始 → 待ち合わせ → スナップショット → ゲストの入力でホストのプレイヤーが動く → ゲームオーバー → ロビー)
- 手動: タブ2つで開始・移動・射撃・レベル移動・ゲームオーバー → ロビー → 再開始
