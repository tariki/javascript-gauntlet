# 設計書

## アーキテクチャ概要

```
Player.update(移動の各方向)
  → 移動先 (nx, ny) を計算 → Coop.Camera.fitsAfterMove(players, slot, nx, ny, map.w, map.h, viewport.w, viewport.h)
      偽 → この方向は試さない(次の滑り方向へ)
      真 → map.trymove(既存の当たり判定)
game.update(全員の update の後)
  → Viewport.update → Coop.Camera.centroid(players) → center(重心)/ ズームアウト中は zoom(重心)
Viewport.move → Coop.Camera.clamp(既存と同じ式)
```

## コンポーネント設計

### 1. `camera.js`(`Coop.Camera`)

- `isTarget(p)`: `p.joined && !p.spectating && p.x != null`
- `centroid(players, idx, nx, ny, out)`: 対象の座標の平均を `out` に書く。`idx` のプレイヤーは `(nx, ny)` にいるとみなす(`idx` が -1 なら現在位置のまま)。対象がいなければ false を返し `out` を変えない
- `clamp(x, y, mapW, mapH, viewW, viewH, out)`: `out.x = minmax(x, 0, mapW - viewW - 1)`(y も同様)。既存の `Viewport.move` の式
- `viewFor(players, mapW, mapH, viewW, viewH, out)`: `centroid` → 中心 − 画面/2 → `clamp`。対象がいなければ false
- `overflow(players, idx, nx, ny, mapW, mapH, viewW, viewH)`: `idx` を `(nx, ny)` に動かしたときのビューポートに対し、対象全員の cbox がはみ出すピクセル数の合計
- `fitsAfterMove(players, idx, nx, ny, mapW, mapH, viewW, viewH)`: `overflow(移動後) <= overflow(移動前)`。移動前に全員収まっていれば「移動後も全員収まる」と同じ。移動前からはみ出していれば「はみ出しが増えない」移動を許す
- 毎フレーム呼ぶため、モジュール内の作業用オブジェクトを使い回し、配列・オブジェクトを作らない

**はみ出しの量**: ある対象の cbox `[x, x+w)` とビューポート `[vx, vx+vw)` について、`max(0, vx - x) + max(0, (x + w) - (vx + vw))`(y も同様)の合計。

### 2. `gauntlet.js` の変更

| 箇所 | 変更 |
|---|---|
| `Player.update` | 滑り方向のループで、`trymove` の前に `this.fitsOnScreen(dir, map, viewport)` を確かめ、偽なら次の方向へ(衝突イベントは出さない) |
| `Player.fitsOnScreen(dir, map, viewport)` | 移動先を `trymove` と同じ式で求め、`Coop.Camera.fitsAfterMove(game.team.players, this.slot, ...)` |
| `Viewport.update` | `Coop.Camera.centroid(game.team.players, -1, 0, 0, this.focus)` が真なら `focus` を更新。`center(focus)`、ズームアウト中は `zoom(1/TILE, focus)`(最後に有効だった重心) |
| `Viewport.onStartLevel` | `focus` を `map.start` で初期化 |
| `Viewport.move` | `Coop.Camera.clamp(x, y, map.w, map.h, this.w, this.h, this)` |
| `game.update` | `viewport.update` の第2引数を null に。`cameraTarget()` を削除 |
| `checkCoopConfig` | `Coop.Camera` を追加 |
| `index.html` | `camera.js` の `<script>`(`collision.js` の後、`spawn.js` の前。リポジトリ構造の読み込み順) |

## データフロー

```
1. 各プレイヤーが入力の方向に動こうとする(スロット順)
2. 方向ごとに: 移動後の重心 → ビューポート → 全員収まる(またははみ出しが増えない)なら trymove
3. 全員の update の後、Viewport.update が重心に追従する
```
- 後から動くプレイヤーは、先に動いたプレイヤーの移動後の位置で判定するため、フレームの最後の状態でも全員が収まる

## テスト戦略

### ユニットテスト(`camera.test.js`)
- 重心、クランプ(既存の式と一致・マップ端)、対象の条件(観戦中・未参加・配置前を除く、出口中は含む)、対象なし
- `fitsAfterMove`: 1人ならどこへでも動ける、2人が画面の両端にいると離れる方向は不可・近づく方向は可、3人の偏った配置で止まっている人が押し出されない、移動前からはみ出していればはみ出しが増えない移動は可・増える移動は不可

### 統合テスト(`gauntlet.test.js`)
- カメラが2人の重心を中心にする
- 2人が離れると、画面端で止まる(片方が動き続けても相手が画面外に出ない)
- 斜め入力で、画面端に沿って滑る
- 1人プレイで、マップの端から端まで移動でき、カメラが追う(回帰)

## ディレクトリ構造

```
src/client/js/coop/camera.js         # 新規
src/client/js/gauntlet.js            # 変更
src/client/index.html                # 変更
tests/unit/coop/camera.test.js       # 新規
tests/integration/gauntlet.test.js   # 変更
```

## パフォーマンス考慮事項

- 1フレームあたり最大 4人 × 3方向 × (移動前・後の2回) × 4人分の判定。配列を作らない
