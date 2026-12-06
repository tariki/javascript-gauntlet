# 設計書

## アーキテクチャ概要

入力層(`input-manager.js`)がブラウザのイベントとゲームパッドを読み、純粋モジュール(`input-state.js`)でコントローラーごとの `PlayerInput` を作る。ゲーム層(`gauntlet.js`)は毎フレーム、参加中の各プレイヤーにその入力を適用し、参加要求を `Coop.Join` の判定で受け付ける。

```
keydown/keyup/blur/visibilitychange ─┐
navigator.getGamepads() ─────────────┤
                                     ▼
                     Coop.InputManager(ブラウザ専用)
                       ├─ Coop.InputState(押下状態 → PlayerInput、ポーションの離した検出)
                       └─ onJoinRequest(controller)
                                     │
gauntlet.js game.update ─────────────┤ poll() → 参加要求 → Coop.Join.decide → joinPlayer / 保留
                                     └ 参加中の各プレイヤー: player.applyInput(input, nukeReleased)
```

読み込み順(`index.html`): `config.js` → `targeting.js` → `collision.js` → `spawn.js` → `input-state.js` → `join.js` → `input-manager.js` → `gauntlet.js`

## コンポーネント設計

### 1. `input-state.js`(`Coop.InputState`)

- `KEYBOARD`: スキームごとの `KeyboardEvent.code`(P1: `ArrowUp` `ArrowDown` `ArrowLeft` `ArrowRight` / `Space` / `Enter`、join なし。P2: `KeyW` `KeyS` `KeyA` `KeyD` / `KeyF` / `KeyG`、join は `KeyF`)
- `GAMEPAD`: `DEADZONE: 0.5`、ボタン番号(A 0、B 1、Start 9、十字キー 12-15)
- `createInput()`: 全て false の `PlayerInput`
- `readKeyboard(pressed, scheme, out)`: `pressed`(code → 真偽)から `out` を埋める
- `readGamepad(pad, out)`: 左スティック(不感帯 0.5)または十字キーで移動、A で射撃、B でポーション。`pad` が null(切断)なら全て false
- `isJoinPressed(pressed, scheme)` / `isGamepadJoinPressed(pad)`
- `findGamepadRef(refs, pad)`: 接続されたゲームパッドに対応する既存の割り当てを返す。まず `index` が同じもの、なければ `id` が同じで切断中のもの(同じ機種を複数台つなぐと id が同じになるため index を優先)。なければ null
- `class InputState`: コントローラー1つ分の `current` / `previous` と参加ボタンの前回値を持つ
  - `advance()`: `current` を `previous` にコピーする(新しい値を読む前に呼ぶ)
  - `nukeReleased()`: `previous.nuke && !current.nuke`
  - `sync()`: `previous` を `current` と同じにする(`playing` 復帰・参加直後に呼び、ポーションの誤発動を防ぐ)
  - `reset()`: `current` と `previous` を両方離した状態にする(フォーカス喪失。「離した」変化を作らない)
  - `joinEdge(pressedNow)`: 参加ボタンが今回押された(前回は押されていない)か
- 毎フレーム呼ぶため、配列・オブジェクトを作らない(`out` に書き込む)

### 2. `join.js`(`Coop.Join`)

- `decide(state, levelExiting)`: `'accept'` / `'hold'` / `'reject'`(機能設計書の `canJoin()` の表のローカル分)
  - `playing` かつ `!levelExiting` → accept、`playing` かつ `levelExiting` → hold、`loading` / `help` / `starting` → hold、それ以外(`menu` / `booting` / `lost` / `won`)→ reject
- `nextFreeSlot(players)`: `joined` でない最初のスロット番号(Warrior → Elf の順)。満員なら -1
- `joinOrigin(players)`: 操作可能なプレイヤー(`active()`)の重心。いなければ表示中(`joined && !spectating`)の重心。どちらもいなければ null

### 3. `input-manager.js`(`Coop.InputManager`、ブラウザ専用・テスト対象外)

```javascript
new Coop.InputManager({
  keyTarget,      // keydown / keyup / visibilitychange を購読する(document)
  focusTarget,    // blur を購読する(window)
  isHidden,       // () => document.hidden
  getGamepads,    // () => navigator.getGamepads() の結果(なければ [])
  isCapturing,    // () => game.is('playing')。真のときゲームのキーの既定動作(スクロール)を止める
  isAssigned,     // (controller) => そのコントローラーで操作中のプレイヤーがいるか
});
```
- `keyboard.P1` / `keyboard.P2`: キーボードの `ControllerRef`(固定のオブジェクト。参照の同一性で比較する)
- `poll()`: ゲームパッドの状態を読み、全コントローラーの `InputState` を進め、未割り当てのコントローラーの参加ボタンの押下(立ち上がり)で `onJoinRequest` のコールバックを呼ぶ
- `stateFor(controller)`: そのコントローラーの `InputState`(`current` が `PlayerInput`)
- `syncAll()` / `reset()`
- ゲームパッドの `ControllerRef`(`{ kind: 'gamepad', id, index }`)は接続ごとに作らず、`findGamepadRef` で既存のものを再利用する(切断後に再接続したパッドが同じプレイヤーに戻る)

### 4. `gauntlet.js` の変更

| 箇所 | 変更 |
|---|---|
| `cfg.keys` | `playing` の矢印・Space・Enter の11件を削除(ESC と menu の 1〜4 は残す) |
| `run` | `this.input = new Coop.InputManager({...})`、`onJoinRequest` を登録。`this.pendingJoins = []`。`checkCoopConfig` に InputState / Join / InputManager を追加 |
| `game.player` | 削除。`cameraTarget()` は表示中の最初のプレイヤー(スロット順) |
| `start` / `onstart` | `start(type, nlevel, controller)`。`controller` 省略時はキーボードP1。`joinPlayers(type, controller)` で1人目に `controller` を渡す。`?players=` の追加プレイヤーは `controller = null`(操作なし)のまま |
| `update` | 毎フレーム先頭で `input.poll()`。`playing` のとき: 保留中の参加を処理し、`playing` に入った最初のフレームなら `input.syncAll()`、参加中で `controller` を持つプレイヤーに `applyInput` |
| `onJoinRequest(controller)` | `menu` でゲームパッドなら `start(PLAYER.WARRIOR, undefined, controller)`。それ以外は `Coop.Join.decide`: accept → `joinPlayer`、hold → `pendingJoins` に追加(重複なし)、reject → 無視 |
| `joinPlayer(controller)` | `nextFreeSlot` が -1 なら null。`joinOrigin`(参加させる前に計算)→ `map.findFreeSpot` → `player.join(PLAYERS[slot], controller)` → `map.occupy`。`input.stateFor(controller).sync()` |
| `canJoin()` | `Coop.Join.decide(...) === 'accept'`(機能設計書のインターフェース) |
| `onstart` / `onfinish` | `pendingJoins` を空にする |
| `Player.join(type, controller)` | `this.controller = controller \|\| null` |
| `Player.applyInput(input, nukeReleased)` | `moving.up/down/left/right` を設定して `setDir()`、`firing = input.fire`、`nukeReleased` なら `nuke()` |
| `index.html` | `input-state.js` / `join.js` / `input-manager.js` の `<script>`、操作説明に P2 とゲームパッドを追記 |

**参加ボタンとキーの重なり**: キーボードP2 の参加ボタン F は射撃ボタンでもある。参加した直後のフレームで F が押されたままなら、そのまま射撃が始まる(参加した本人の操作なので許容する)。

## データフロー

### 途中参加(UC1)
```
1. P2 が F を押す → InputManager.poll: P2 は未割り当て、joinEdge → onJoinRequest(keyboard.P2)
2. game.onJoinRequest: decide('playing', false) → accept
3. joinPlayer: slot = nextFreeSlot、origin = joinOrigin(players)、pos = map.findFreeSpot(origin)
4. player.join(PLAYERS[slot], keyboard.P2) → PLAYER_JOIN(スコアボードが表示)→ map.occupy(pos)
5. 次のフレームから keyboard.P2 の入力がそのプレイヤーに適用される
```

### ポーション(1人プレイの互換)
```
Enter を押す: current.nuke = true → 離す: current.nuke = false、previous.nuke = true → nukeReleased → player.nuke()
フォーカス喪失: reset() で current / previous とも false → 発動しない
```

## エラーハンドリング戦略

- `navigator.getGamepads` がない、または例外を投げる環境(安全でないコンテキストなど)ではゲームパッドを無視し、キーボードだけで動く
- `mapping !== 'standard'` のゲームパッドは無視する

## テスト戦略

### ユニットテスト
- `input-state.test.js`: 2スキームの分離、ゲームパッドの不感帯・十字キー・切断、ポーションの離した検出、`reset` / `sync` で発動しないこと、`joinEdge`、`findGamepadRef` の優先順位
- `join.test.js`: `decide` の表、`nextFreeSlot`、`joinOrigin`

### 統合テスト(`tests/integration/gauntlet.test.js`、vm)
- vm のハーネスに偽のキーイベントとゲームパッドを足し、`input-manager.js` も読み込む
- キーボードP1/P2 の同時操作、P2 の F で途中参加(Valkyrie、開始地点の近く、初期値)、ゲームパッドの Start で途中参加・メニューから開始、ポーションは Enter を離したときに1回、フォーカス喪失で発動しない、`help` 中の参加は `playing` に戻ってから、ゲームパッドの切断で入力なしになり再接続で戻る

## ディレクトリ構造

```
src/client/js/coop/input-state.js     # 新規
src/client/js/coop/join.js            # 新規
src/client/js/coop/input-manager.js   # 新規(テスト対象外・カバレッジ除外)
src/client/js/gauntlet.js             # 変更
src/client/index.html                 # 変更
tests/unit/coop/input-state.test.js   # 新規
tests/unit/coop/join.test.js          # 新規
tests/helpers/gauntlet-vm.js          # 変更(キーイベント・ゲームパッド)
tests/integration/gauntlet.test.js    # 変更
```

## セキュリティ考慮事項

- 外部入力はキーボードとゲームパッドのみ。文字列を DOM に入れない

## パフォーマンス考慮事項

- `poll` と `applyInput` は毎フレーム呼ぶ。`PlayerInput` は使い回し、`getGamepads()` の結果以外の配列を作らない

## 将来の拡張性

- F6: `setRemoteInput(peerIndex, flags, seq)` / `clearRemoteInput` を InputManager に足し、`{ kind: 'remote' }` のコントローラーを同じ `stateFor` で扱う
- F5: スコアボードの「PRESS START」表示は `canJoin()` と空きスロットから決める
