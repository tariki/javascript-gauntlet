# 設計書

## アーキテクチャ概要

DOM に依存しない判定を `Coop.ScoreboardState`(Node.js でテスト可)に切り出し、`gauntlet.js` の `Scoreboard` は結果を DOM に反映するだけにする。

```
game.draw(毎フレーム) → scoreboard.refreshSlots(players, mode) / refreshLives(team.lives)   変わったときだけ DOM を更新
game.update(毎フレーム) → scoreboard.update()                                              通知の残りフレームを減らす
EXTRA_LIFE → scoreboard.onExtraLife() → notice.show('EXTRA LIFE!', NOTICE_FRAMES)
onfinish → scoreboard.refreshSlots(players, 'menu')                                         ゲーム外の表示に戻す
```

## コンポーネント設計

### 1. `scoreboard-state.js`(`Coop.ScoreboardState`)

```javascript
SLOT = { NONE: 'none', JOIN: 'join', WAITING: 'waiting', PLAYING: 'playing', SPECTATING: 'spectating' }
slotState(player, mode)   // mode: 'menu' | 'local' | 'online'
  // joined → spectating ? SPECTATING : PLAYING、未参加 → menu: NONE、local: JOIN、online: WAITING
VIEW[state] = { classes: 'active spectating', status: 'SPECTATING' }  // 枠のクラスと .status の文言
class Notice { show(text, frames); tick(); text /* 表示中の文言 or null */ }
```

### 2. `Scoreboard`(gauntlet.js)

- `refreshSlots(players, mode)`: スロットごとに状態をキャッシュし、変わったときだけ `active` / `spectating` / `join` / `waiting` のクラスと `.status` の文言を更新する
- `refreshLives(lives)`: キャッシュと比べ、`#lives img.life` を `refreshTreasure` と同じく残機の数だけ表示
- `onExtraLife()` / `update()`: `Notice` で `#notice` を表示・非表示
- `refreshPlayerWeak`: 観戦中は点滅しない(体力0のため `weak()` が真になる)
- `onPlayerLeave`: `deactivateHighScore` は参加中のプレイヤーが0人になったときだけ(Scoreboard は team を知らないため、game が渡す)
- `onPlayerJoin` の既存の `active` クラス付与は `refreshSlots` に任せる

### 3. HTML / CSS / 画像

- `index.html`: 各枠に `<div class='status'></div>`、`.multi` を削除、レベル名の下に `<div id='lives'>` と life.png × 9、`#gauntlet` 直下に `<div id='notice'></div>`
- `gauntlet.css`: `.multi` の規則を削除、`.status` は `.join` / `.waiting` / `.spectating` のときだけ表示、`#lives` はゲーム中だけ表示(メニューでは非表示)、`#notice` はキャンバス中央
- `images/life.png`: 16×16 の新規画像(赤いハート)

### 4. 設定

- `Coop.config.UI.NOTICE_FRAMES = 2 * FPS`

## テスト戦略

- ユニット(`scoreboard-state.test.js`): 状態の判定(メニュー・ローカル・オンライン、参加中・観戦中)、VIEW の文言、Notice の表示時間・上書き
- ユニット(`index-html.test.js`): 各枠に `.status` があり `.multi` がない、`#lives` に life.png が9個、`#notice` がある
- 統合: vm の DOM はスタブのため、`game.scoreboard` のキャッシュ値(スロットの状態・表示中の残機・通知)で確かめる
  - 開始時: 参加中は playing、他は join。メニューに戻ると none
  - 観戦で spectating、復活で playing、途中参加で playing
  - 残機の表示が `team.lives` に追従
  - 10,000 点で「EXTRA LIFE!」、2秒後に消える
  - 1人の離脱でハイスコアの点滅が止まらない

## ディレクトリ構造

```
src/client/js/coop/scoreboard-state.js     # 新規
src/client/js/coop/config.js               # UI.NOTICE_FRAMES
src/client/js/gauntlet.js                  # Scoreboard
src/client/index.html / css/gauntlet.css   # 変更
src/client/images/life.png                 # 新規
tests/unit/coop/scoreboard-state.test.js   # 新規
```
