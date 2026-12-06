# 設計書

## アーキテクチャ概要

```
PLAYER_DEATH ──→ game.onPlayerDeath → teamRules.onPlayerDeath(player)
                     残機あり: lives--、player.respawn(その場)、PLAYER_RESPAWN
                     残機なし: player.spectate()、PLAYER_SPECTATE、全員観戦なら over = true、GAME_OVER → game.lose()
SCORE_CHANGED(Player.addscore)→ teamRules.onScoreChanged(player)  閾値を越えたら lives++(上限 9)、EXTRA_LIFE
PLAYER_EXITING → game.onPlayerExiting: ボーナス → 最終レベルなら win + teamRules.onWin()、それ以外は teamRules.onPlayerExiting(player)(他の全員 frozen)
game.update(playing)→ teamRules.update()  観戦者の自動復活(levelExiting 中は行わない)
START_LEVEL 前の game.placePlayers: 観戦中以外を配置(F1 のまま)、Player.startLevel で frozen = false、全員の鍵をリセット
```

## コンポーネント設計

### 1. `team-rules.js`(`Coop.TeamRules`)

```javascript
new TeamRules(team, {
  isPlaying,            // () => game.is('playing')
  publish,              // (name, ...args) => 'PLAYER_RESPAWN' などの名前でイベントを発行(gauntlet.js が EVENT 番号に変換)
  spawnPosition,        // (player) => { x, y }: 操作可能なプレイヤーの重心付近の空きマス(自動復活用)
});
```
- `team`: `{ players, lives, over, levelExiting, exitingSlot }`(game.team をそのまま渡す)
- `reset(lives)`: `lives`(省略時 `TEAM.INITIAL_LIVES`、0〜9 にクランプ)、`over = false`
- `onPlayerDeath(player)`: `over` か `!isPlaying()` なら何もしない。残機があれば `lives--`、`player.respawn(player.x, player.y)`、`PLAYER_RESPAWN`。なければ `player.spectate()`、`PLAYER_SPECTATE`、参加者全員が観戦なら `over = true`、`GAME_OVER`
- `onScoreChanged(player)`: `over` なら何もしない(勝利後のスコア加算で残機を増やさない)。`while (score >= nextExtraLifeAt)`: `nextExtraLifeAt += EXTRA_LIFE_SCORE`、上限未満なら `lives++` と `EXTRA_LIFE(lives)`
- `onPlayerExiting(player)`: 参加中で観戦中でない他のプレイヤーを `frozen = true`
- `onWin()`: `over = true`、参加中の全員 `frozen = true`
- `update()`: `over`・`!isPlaying()`・`levelExiting` なら何もしない。`while (lives > 0 && 観戦者あり && 操作可能なプレイヤーあり)`: スロット最小の観戦者を `spawnPosition` で復活、`lives--`、`PLAYER_RESPAWN`
- プレイヤーには `respawn(x, y)` / `spectate()` / `active()` があり、`joined` / `spectating` / `frozen` / `score` / `nextExtraLifeAt` を持つ

### 2. `gauntlet.js`

| 箇所 | 変更 |
|---|---|
| `EVENT` | `SCORE_CHANGED: 21`、`EXTRA_LIFE: 22`、`PLAYER_RESPAWN: 23`、`PLAYER_SPECTATE: 24`、`GAME_OVER: 25` |
| `cfg.pubsub` | `SCORE_CHANGED` → `teamRules.onScoreChanged`、`GAME_OVER` → `game.lose()` |
| `DEBUG` | `LIVES: Game.qsNumber("lives")`(開始時の残機) |
| `run` | `this.teamRules = new Coop.TeamRules(this.team, {...})`。`checkCoopConfig` に `Coop.TeamRules` |
| `onstart` | `teamRules.reset(DEBUG.LIVES)` |
| `onPlayerDeath` | 暫定ルールを削除し `teamRules.onPlayerDeath(player)` |
| `onPlayerExiting` | ボーナスの後、最終レベルなら `win()` と `teamRules.onWin()`、それ以外は `teamRules.onPlayerExiting(player)` |
| `update` | `playing` のとき、入力の適用の前に `teamRules.update()` |
| `placePlayers` | 観戦者を含む全員の鍵をリセット |
| `onMonsterCollide` | `entity.vulnerable()` のときだけダメージと selfharm |
| `Player.join` | `invulnerableFrames = 0`、`frozen = false`、`nextExtraLifeAt = TEAM.EXTRA_LIFE_SCORE` |
| `Player.active` | `joined && !dead && !exiting && !frozen` |
| `Player.vulnerable` | `active() && !invulnerableFrames`(新規) |
| `Player.startLevel` | `frozen = false`、`invulnerableFrames = 0` |
| `Player.respawn(x, y)` | `dead` / `spectating` を false、体力を初期値、`invulnerableFrames = RESPAWN_INVULNERABLE_FRAMES`、`hurting = 0`、`game.map.occupy(x, y, this)` |
| `Player.spectate()` | 引数なし(`game.map.unoccupy`) |
| `Player.update` | 出口中の次に `frozen` なら return。`invulnerableFrames` を減らす |
| `Player.hurt` | `vulnerable()` でなければ無視(自動減少・毒も) |
| `Player.nuke` | `frozen` なら使わない |
| `Player.addscore` | 加算後に `SCORE_CHANGED` |
| `Player.onrender` | 無敵中は数フレームごとに `false` を返して点滅させる(Render が描かない) |
| `index.html` | `team-rules.js` を `config.js` の直後に |

### ゲームオーバーの表示

- 最後の1人も観戦になり、マップから消える(F1 までの「倒れた姿を残す」は廃止。PRD F4 の観戦の定義どおり)
- ズームアウトは F3 の `viewport.focus`(最後に有効だった重心)を中心に行う

## テスト戦略

### ユニットテスト(`team-rules.test.js`)
- 死亡: 残機ありで復活(同じ場所)・残機の消費、残機なしで観戦、全員観戦でゲームオーバー(1回だけ)、`over` / playing 以外は何もしない
- スコア: 閾値ごとに +1、1回で複数の閾値、上限 9 で繰り越さない、`over` なら増えない
- 自動復活: スロット順に1人ずつ、残機の数まで、操作可能な人がいなければしない、`levelExiting` 中はしない
- 出口: 他の全員 frozen(観戦者・本人を除く)、`onWin` で全員 frozen・over
- `reset`: 既定 5、指定値のクランプ

### 統合テスト(`gauntlet.test.js`)
- 1人プレイで倒れると同じ場所で復活し残機が減る、鍵・ポーション・スコアを保持、2秒の無敵(モンスター・毒・自動減少)、点滅
- 無敵中に触れたモンスターが自滅しない
- 残機0で倒れると観戦、全員観戦でゲームオーバー
- 10,000 点で残機+1、観戦者がいれば自動復活して残機は増えない
- 出口演出中、他のプレイヤーは動けずダメージを受けず、ポーションも使えない。次のレベルで鍵が全員リセット、観戦者は観戦のまま
- 既存の観戦・ゲームオーバーのテストを、`team.lives = 0` で始めるように合わせる

## ディレクトリ構造

```
src/client/js/coop/team-rules.js     # 新規
src/client/js/gauntlet.js            # 変更
src/client/index.html                # 変更
tests/unit/coop/team-rules.test.js   # 新規
tests/helpers/gauntlet-vm.js         # 変更(team-rules.js の読み込み)
tests/integration/gauntlet.test.js   # 変更
```
