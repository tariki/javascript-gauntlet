# 設計書

## アーキテクチャ概要

新しいルール・計算は `src/client/js/coop/` の純粋モジュールに置き、`gauntlet.js` はそれを呼ぶ(`docs/architecture.md` の層の依存ルール)。`gauntlet.js` の変更は「単一プレイヤー前提の箇所を複数対応にする」ことと「`Coop.*` の呼び出し」に限る。

```
index.html
  vendor.js → game.js → coop/config.js → coop/targeting.js → coop/collision.js → coop/spawn.js → gauntlet.js
gauntlet.js
  Map.occupied ──→ Coop.Collision.skipPlayer
  onWeaponCollide → Coop.Collision.destroysTreasure
  Monster.update ─→ Coop.Targeting.nearestActive / nearestVisible
  Map.findFreeSpot → Coop.Spawn.findFreeSpot
  起動時 ─────────→ Coop.config と FPS / TILE / VIEWPORT の一致を確認
```

## コンポーネント設計

### 1. `config.js`(`Coop.config`)

- `FPS: 60`、`TILE: 32`、`VIEWPORT: { TW: 24, TH: 24 }`、`TEAM`(機能設計書の値)
- 依存なし。`Object.freeze` で凍結する

### 2. `targeting.js`(`Coop.Targeting`)

- `nearestActive(players, x, y)`: `p.active()` が真のプレイヤーのうち、チェビシェフ距離が最小のもの。同距離はスロット順(配列の先頭)。なければ `null`
- `nearestVisible(players, x, y)`: `p.joined && !p.spectating` のプレイヤーのうち最も近いもの(出口中を含む。away の基準)
- 毎フレーム呼ぶため配列を作らない

### 3. `collision.js`(`Coop.Collision`)

- `skipPlayer(mover, ignore, p)`: 機能設計書の式に、「マップ上にいない(`p.x == null`)」を加える(レベル開始時の配置中、配置前のプレイヤーは前のレベルの座標を持つため)
- `overlapCbox(a, b)`、`overlap(...)`: `Game.Math.overlap` と同じ式(Node.js でテストするため複製)
- `destroysTreasure(weapon, entity)`: `weapon.type.player && entity.treasure && entity.type.shootable`

### 4. `spawn.js`(`Coop.Spawn`)

- `findFreeSpot(tx, ty, radius, isFree)`: 基準タイルから、チェビシェフ距離 0, 1, ..., radius の順に、各距離のリング上のタイルを上の行から左→右に調べ、`isFree(tx, ty)` が真の最初のタイル `{ tx, ty }` を返す。見つからなければ基準タイルを返す
- 盤面の知識は持たない(範囲外・壁・エンティティの判定は `isFree` の責務)

### 5. `gauntlet.js` の変更

| 箇所 | 変更 |
|---|---|
| 起動時(`run`) | `Coop.config` と `FPS` / `TILE` / `VIEWPORT` の一致を確認し、不一致ならコンソールにエラー |
| `DEBUG` | `PLAYERS: Game.qsNumber("players")` を追加 |
| `TREASURE` | `HEALTH` / `POISON` / `FOOD1-3` / `POTION` に `shootable: true` |
| `game.team` | `{ players: [Player(0..3)], levelExiting, exitingSlot }`。`game.player` は「キーボードで操作する1人目」の参照として残す(F2 で InputManager に置き換える) |
| `onstart` | 全スロットを `leave` 済みにしてから、選んだキャラクターのスロットを参加させる。`DEBUG.PLAYERS` があれば、空いているスロットを Warrior→Elf の順に参加させる(操作なし) |
| `onplay` | `START_LEVEL` の発行前に `placePlayers(map)`: 参加中・観戦中でないプレイヤーを一旦マップから外し(`occupy(null, null)`)、スロット順に `map.findFreeSpot(map.start)` で配置。`levelExiting` を解除 |
| `update` / `draw` | 全スロット分(未参加は飛ばす)。カメラは `cameraTarget()`(1人目が表示中なら1人目、そうでなければ表示中の最初のプレイヤー) |
| `onPlayerDeath` | 暫定(F4 で TeamRules に置き換える): 倒れたプレイヤーを観戦状態(`spectate()`)にし、表示中のプレイヤーがいなければ `lose()` |
| `onlose` | ゲームオーバー音と BGM 停止をここで行う(既存は `Sounds.onPlayerDeath`。1人が倒れるたびに鳴らさない) |
| `onfinish` | 全スロットの `leave()` |
| `saveHighScore` | 参加中の全プレイヤーの最大スコア |
| `onWeaponCollide` | `Coop.Collision.destroysTreasure` なら宝を `map.remove`(スコアなし、イベントなし) |
| `Map.trymove` / `occupied` | `occupied(x, y, w, h, ignore, mover)`。全プレイヤーを `skipPlayer` で判定してから、壁とセルを判定(セル内のプレイヤーは飛ばす) |
| `Map.unoccupy` | 新規。セルから外し座標は残す(`set_contains` で確認してから外す。`cells` を空にする) |
| `Map.findFreeSpot(x, y, entity)` | 新規。`Coop.Spawn.findFreeSpot` に「範囲内・`occupied` なし」の `isFree` を渡し、ピクセル座標を返す |
| `Monster.update` / `fire` | 遠方スキップの後で `target` を求める。`target` がなければ何もしない |
| `Player` | `initialize(slot)`。`joined` / `spectating` を追加。`active()` は `joined && !dead && !exiting`。`leave()` は `joined = false`。`spectate()` は `dead = spectating = true` と `unoccupy`。`START_LEVEL` の購読は削除(配置は `placePlayers`)。`exit` は `team.levelExiting` で二重処理を防ぐ |
| `Render` | 参加中かつ観戦中でないプレイヤーを描画(1人プレイの倒れた姿は既存どおり描かれる) |

**1人プレイの互換性**: 1人で倒れた場合、観戦状態 → 表示中0人 → `lose()` の順になる。観戦状態のプレイヤーは描画しないため、既存の「倒れた姿(frame 32)」を出すために、最後の1人は `spectate()` せず `dead` のままにする(表示中のプレイヤーがいなくなる場合だけ `lose()` する)。

## データフロー

### モンスターの追跡
```
1. Map.update → Monster.update(遠方スキップ)
2. target = nearestActive(team.players) || nearestVisible(team.players)
3. target なし → 何もしない / target が active でない → away(既存の離れる挙動)
4. step / fire / directionTo に target を渡す
```

### 射撃
```
1. Weapon.update → trymove(weapon, dir, speed, owner) → occupied(..., ignore=owner, mover=weapon)
2. プレイヤーの武器: skipPlayer で全プレイヤーを飛ばす → 壁・モンスター・宝に当たる
3. onWeaponCollide: destroysTreasure なら宝を削除 → 武器を削除
```

## エラーハンドリング戦略

- 定数の不一致(`Coop.config` と `gauntlet.js`)はコンソールエラーのみ(ゲームは止めない。architecture.md の「定数の共有」)
- `?players=` の範囲外の値は 1〜4 に収める

## テスト戦略

### ユニットテスト(`tests/unit/coop/`)
- `config.test.js`: 値と凍結
- `targeting.test.js`: 距離計算、同距離のタイブレーク、対象なし、away 基準
- `collision.test.js`: 機能設計書の衝突の除外条件、マップ外、`mover` 省略、`destroysTreasure`
- `spawn.test.js`: 探索順、上限、見つからない場合
- `index-html.test.js`: `js/coop/` の全ファイルの読み込み、`gauntlet.js` より前、`?v=` が全 `<script src>` で同じ値

### 手動確認(ブラウザ)
- 1人プレイの回帰(開発ガイドラインの手動回帰チェック)
- `?players=4` で4人が重ならずに配置され、モンスターが最も近いプレイヤーへ向かい、1人目の射撃が他のプレイヤーをすり抜け、1人目が他のプレイヤーを通り抜けられないこと

## ディレクトリ構造

```
src/client/index.html                     # 変更(coop の script、?v=1)
src/client/js/gauntlet.js                 # 変更
src/client/js/coop/config.js              # 新規
src/client/js/coop/targeting.js           # 新規
src/client/js/coop/collision.js           # 新規
src/client/js/coop/spawn.js               # 新規
tests/unit/coop/{config,targeting,collision,spawn,index-html}.test.js  # 新規
```

## 実装の順序

1. ロジック層4モジュールとテスト
2. `index.html` とテスト
3. `gauntlet.js`(定数確認・TREASURE → Map → Monster → Player → game)
4. 静的確認(構文・ESLint・テスト・カバレッジ)と Node.js 上のスモークテスト(スタブで起動し、`?players=4` 相当の配置・衝突・射撃を確認)
5. ドキュメント更新

## セキュリティ考慮事項

- 外部入力は `?players=` のみ(数値化して範囲に収める)

## パフォーマンス考慮事項

- `occupied` は移動のたびに呼ばれる。プレイヤーのループは固定4件で、配列を作らない
- `Targeting` は画面付近のモンスターごとに最大4人の線形探索

## 将来の拡張性

**後続の作業への引き継ぎ**(実装検証で確認):
- F3: モンスターの遠方スキップ(`viewport.outside`)はカメラ基準のため、カメラが1人目だけを追う今は、離れた位置のプレイヤーの近くのモンスターが止まることがある。共有カメラで解消する
- F4: 観戦状態のプレイヤーは次のレベルでも観戦のまま(復活は TeamRules で入る)。暫定ルールでは、倒れたプレイヤーはそのゲーム中戻らない

- F2: `game.player` を InputManager に置き換え、`joinPlayer` を追加する
- F4: `onPlayerDeath` の暫定ルールを TeamRules に置き換える。`frozen` を `active()` と `skipPlayer` の判定に加える
