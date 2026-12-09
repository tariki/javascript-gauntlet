# 機能設計書 (Functional Design Document)

本書は `docs/product-requirements.md`(PRD)の機能 F1〜F7 を、既存コード(`src/client/js/gauntlet.js`)を前提にどう実現するかを定義する。

> **表記について**: 本プロジェクトは素のJavaScriptで実装するが、データ構造を明確にするため本書ではTypeScript風の型表記を用いる(実装時は JSDoc コメントで同等の情報を残す)。
>
> **文書ごとの正本**: メッセージの意味・ゲームの振る舞いは本書、バイト配置・通信量・性能の測定方法は `docs/architecture.md`、エラーコードの値は `src/client/js/coop/protocol.js`(と `docs/glossary.md`)を正とする。
>
> **既存コードの行番号**: 本書の `gauntlet.js:NNN` は、本書作成時点の `src/client/js/gauntlet.js` の行番号である。

## システム構成図

### 全体構成

```mermaid
graph TB
    subgraph HostBrowser[ホストのブラウザ]
        HInput[InputManager<br/>キーボード/ゲームパッド]
        Sim[ゲームシミュレーション<br/>game / Map / Player / Monster ...]
        HRender[Render / Scoreboard / Sounds]
        HostSession[HostSession<br/>SnapshotBuilder]
    end

    subgraph GuestBrowser[ゲストのブラウザ x 最大3]
        GInput[InputManager]
        GuestSession[GuestSession<br/>Interpolator]
        GRender[Render / Scoreboard / Sounds<br/>背景専用 Map]
    end

    Relay[中継サーバー<br/>Node.js + WebSocket]
    Static[(静的ファイル配信<br/>index.html / js / images / sounds / levels)]

    HInput --> Sim
    Sim --> HRender
    Sim <--> HostSession
    HostSession <-->|WebSocket| Relay
    Relay <-->|WebSocket| GuestSession
    GInput --> GuestSession
    GuestSession --> GRender
    Static -.-> HostBrowser
    Static -.-> GuestBrowser
```

- **ローカルプレイ(フェーズ1)**: ホストのブラウザ部分のみで完結する(HostSession と中継サーバーは使わない)
- **オンラインプレイ(フェーズ2)**: ホストだけがシミュレーションを実行する。ゲストは入力を送り、受信したスナップショットを描画するだけ

### ゲームループ内の処理順序

既存の `Game.Runner`(`src/client/js/game/game.js:52-72`)は、ブラウザの描画タイミング(rAF)ごとに、固定ステップ(1/60秒)の `update` を **0回以上** 実行し、その後 `draw` を1回実行する。

```mermaid
graph LR
    subgraph update[update: 1/60秒ごと 0回以上]
        A[入力の適用<br/>InputManager → Player.applyInput] --> B[Player.update<br/>スロット順]
        B --> C[Map.update<br/>モンスター/生成器/武器/扉/FX]
        C --> D[TeamRules.update<br/>自動復活・ゲームオーバー判定]
        D --> E[Viewport.update<br/>共有カメラ]
    end
    subgraph draw[draw: rAFごとに1回]
        F[描画<br/>Render / Scoreboard] --> G[スナップショット送信<br/>オンライン時のみ]
    end
    update --> draw
```

- **スナップショットの生成・送信は `draw` の後** に行う。エンティティのスプライト位置(`frame`)と表示可否は `onrender` が `draw` 中に決めるため(`gauntlet.js:1705`。`onrender` が `false` を返したものは描画しない)
- 送信条件は「前回送信したフレーム(`frame` 番号)から3フレーム以上進んでいる」かつ「1回の `draw` につき最大1件」。タブ復帰直後に `update` がまとめて走っても、スナップショットがバーストしない
- `InputManager.poll()` はゲームパッドの状態取得のため、`update` の先頭で毎回呼ぶ

## 技術スタック

| 分類 | 技術 | 選定理由 |
|------|------|----------|
| 言語(クライアント) | 既存コードは ES5 のまま、新規コードは ES2017 | 既存コードとの一貫性を保ちつつ、新規コードの可読性を上げる。ビルド工程は増やさない |
| 描画 | HTML5 Canvas(既存) | 既存の Render をそのまま利用 |
| 入力 | KeyboardEvent(独自の押下状態テーブル)+ Gamepad API | ゲームパッドはブラウザ標準APIで追加ライブラリ不要 |
| 通信 | WebSocket(ブラウザ標準) | 全主要ブラウザ対応、中継サーバー経由で NAT 越えの問題がない |
| 中継サーバー | Node.js + WebSocketライブラリ | 軽量・無料枠ホスティングで動作。詳細は `docs/architecture.md` |
| 既存ライブラリ | state-machine.js / animator.js / sizzle.js / stats.js / audio-fx.js | 既存のまま利用 |

## データモデル定義

### エンティティ: Player(既存クラスを拡張)

```typescript
interface Player {
  // --- 既存フィールド(gauntlet.js の Player。型名は既存コードの構造を指す) ---
  type: PlayerType;          // PLAYER.WARRIOR 等のキャラクター定義(gauntlet.js の PLAYER)
  x: number; y: number;      // ピクセル座標
  dir: number;               // 向き(DIR.UP 等、0-7)
  health: number;            // 体力(0〜。上限なし。初期値 type.health = 500)
  score: number;             // 個人スコア
  keys: number;              // 鍵の数(レベル開始時に0)
  potions: number;           // ポーション数(レベルをまたいで持ち越し)
  dead: boolean;             // 体力0で倒れている
  exiting: { max, count, fpf, dx, dy } | false;  // 出口アニメーション中(Player.exit が設定)
  firing: boolean;
  moving: { up, down, left, right, dir };        // 移動入力と合成方向
  reloading: number; hurting: number; healing: number;  // 残りフレーム数

  // --- 追加フィールド ---
  slot: 0 | 1 | 2 | 3;       // スロット番号(= キャラクター。0:Warrior 1:Valkyrie 2:Wizard 3:Elf)
  joined: boolean;           // ゲームに参加中か
  spectating: boolean;       // 観戦状態(チーム残機0で倒れた)
  invulnerableFrames: number;// 無敵の残りフレーム数(復活後 2秒 = 120フレーム)
  frozen: boolean;           // レベル移動待ち(他のプレイヤーが出口アニメーション中、または勝利演出中)で操作不可
  nextExtraLifeAt: number;   // 次に残機が増えるスコア(10000, 20000, ...)
  controller: ControllerRef; // 入力元
  name: string;              // 表示名(オンライン時のみ表示。最大12書記素)
}

interface PlayerInput {
  up: boolean; down: boolean; left: boolean; right: boolean;
  fire: boolean;             // 押している間 true
  nuke: boolean;             // 押している間 true(レベル値)。発動は「true → false に変わった瞬間」
}

type ControllerRef =
  | { kind: 'keyboard', scheme: 'P1' | 'P2' }
  | { kind: 'gamepad', id: string, index: number }  // id = Gamepad.id、index = 接続時のインデックス
  | { kind: 'remote', peerIndex: 1 | 2 | 3 };       // オンラインのゲスト(ピア番号)
```

**ポーション(nuke)の発動タイミング**: 既存はキーを **離したとき** に発動する(`gauntlet.js:261`)。これを維持する。`PlayerInput.nuke` は押下状態(レベル値)とし、`Coop.InputState` が前フレームの値を保持して「true → false」の変化を検出したら `player.nuke()` を呼ぶ。オンラインのゲストも押下状態を送り、検出はホスト側で行う(再送・遅延があっても二重発動・取りこぼしが起きない)。

**制約**:
- スロットとキャラクターは1対1。同じキャラクターは同時に1人まで(PRD F1)
- `spectating === true` のプレイヤーは `dead === true` でもある
- プレイヤーの状態の組み合わせ:

| 状態 | joined | dead | spectating | exiting | frozen | 操作 | ダメージ | 衝突対象 | カメラ対象 | 追跡対象 |
|---|---|---|---|---|---|---|---|---|---|---|
| 未参加 | false | - | - | - | - | 不可 | - | × | × | × |
| 通常 | true | false | false | false | false | 可 | 受ける | ○ | ○ | ○ |
| 無敵中(invulnerableFrames>0) | true | false | false | false | false | 可 | 受けない | ○ | ○ | ○ |
| 出口アニメーション中 | true | false | false | 有 | false | 不可 | 受けない | × | ○ | × |
| レベル移動待ち | true | false | false | false | true | 不可 | 受けない | ○ | ○ | × |
| 観戦中 | true | true | true | false | - | 不可 | 受けない | × | × | × |

- **無敵中・レベル移動待ちの「受けない」の範囲**: モンスターや弾からのダメージ、毒(`POISON`)、体力の自動減少(0.5秒ごとに1)のすべてを受けない。毒を拾った場合、毒は消えるが体力は減らない
- ポーション(nuke)は既存どおりモンスターだけが対象で、生成器と他のプレイヤーには影響しない(`Map.nuke`、`gauntlet.js:730-740`。`entity.monster` だけを判定する)
- **モンスターの自滅(`selfharm`)**: 既存の `onMonsterCollide` は、プレイヤーがダメージを受けたかどうかに関係なくモンスター自身にも `selfharm` を適用する(`gauntlet.js:527-531`。GHOST は約8フレームの接触で倒れる)。無敵中・レベル移動待ちのプレイヤーへの接触では `selfharm` を適用しない(無敵状態をモンスター退治に使えないようにする)
- **モンスターの数・生成速度**: 参加人数によって変えない(PRD F1。既存の生成器・レベル定義をそのまま使う)

### エンティティ: Team(新規)

チーム共有の状態を保持する。

```typescript
interface Team {
  lives: number;             // チーム残機(初期 5、上限 9)
  players: Player[];         // 長さ4の固定配列(スロット順)。未参加スロットは joined=false
  levelExiting: boolean;     // 誰かが出口に入り、レベル移動中
  exitingSlot: number | null;// 出口に入ったプレイヤーのスロット
  over: boolean;             // ゲームオーバーまたはクリアが確定した(以後チームルールの判定を止める)
}

const TEAM = {
  INITIAL_LIVES: 5,
  MAX_LIVES: 9,
  EXTRA_LIFE_SCORE: 10000,
  RESPAWN_INVULNERABLE_FRAMES: 2 * FPS,   // 120フレーム
  SPAWN_SEARCH_RADIUS: 10,                // 空きマス探索の最大距離(タイル)
};
```

### エンティティ: Room(中継サーバー側、フェーズ2)

```typescript
interface Room {
  code: string;              // 部屋コード。英数字6文字(紛らわしい文字 0/O/1/I/L を除く)
  protocolVersion: number;   // ホストの create_room で記録。join_room で一致を検査
  peers: (Peer | null)[];    // 長さ4。添字 = ピア番号(0 = ホスト)
  createdAt: number;         // 作成時刻(ms)
}

interface Peer {
  index: 0 | 1 | 2 | 3;      // ピア番号(0 = ホスト、1〜3 = ゲスト。空いている最小番号を割当)
  socket: WebSocket;
  name: string;              // 表示名(0〜12書記素、空なら "Player N")
}
```

**制約**:
- 部屋はメモリ上のみで保持し、永続化しない(PRD セキュリティ要件)
- ホストが切断したら部屋を破棄する
- クライアントとのやりとりでは、接続の識別にピア番号だけを使う(JSON・バイナリで共通)

### エンティティ: Snapshot(ホスト→ゲスト、フェーズ2)

ゲストが描画に必要な情報のみを含む。シミュレーションに必要な内部状態(AIの思考タイマー等)は送らない。バイト配置は `docs/architecture.md` の「SNAPSHOT」を参照。

```typescript
interface Snapshot {
  tick: number;              // ホストのフレーム番号
  nlevel: number;            // 現在のレベル番号
  viewport: { x: number; y: number; w: number };  // ピクセル。w は勝敗時のズームで変わる。h は w から導出
  team: { lives: number };
  players: PlayerView[];     // 参加中の全プレイヤー(観戦中を含む)
  entities: EntityView[];    // 動くエンティティ(モンスター・武器)のうち、ビューポート内(+1タイル)にあるもの。id 昇順
  statics: StaticChange[];   // 動かないエンティティ(扉・宝・生成器・出口)の変化分
  cues: Cue[];               // 前回送信以降に発生した効果音・通知など
}

interface PlayerView {
  slot: number; x: number; y: number; frame: number;
  health: number; score: number; keys: number; potions: number;
  flags: number;             // dead / spectating / exiting / invulnerable / frozen / joined
  hurting: number;           // 被弾発光の残りフレーム(0〜255)
  healing: number;           // 回復発光の残りフレーム(0〜255)
  exitCount: number; exitMax: number; exitDx: number; exitDy: number;  // 出口アニメーション(Render.player の計算に必要)
  ackSeq: number;            // このプレイヤーに最後に適用した INPUT の seq(ゲストのみ意味を持つ)
}

interface EntityView {
  id: number;                // map.entities 配列のインデックス(プール再利用でも位置は不変)
  gen: number;               // 世代番号(0〜255)。プールから再利用されるたびに1増える
  sx: number; sy: number;    // スプライトシート上の位置(frame 反映済み)
  x: number; y: number;      // 描画位置(dx/dy 反映済み)
  w: number; h: number;      // 描画サイズ
}

interface StaticChange {     // 扉・宝・生成器・出口の追加/更新/削除
  id: number; removed: boolean;
  sx: number; sy: number; x: number; y: number; w: number; h: number;  // sx = type.sx + frame(タイル単位)。宝だけは frame を 0 に固定する(下記)。生成器の frame(体力で変わる)は変化として送る
}

interface StaticEntity {     // level_load で送る全件(JSON)
  id: number; sx: number; sy: number; x: number; y: number; w: number; h: number;
  anim?: { frames: number; fpf: number };     // アニメーションする宝(type.frames > 1。現状 GOLD のみ)
}

type Cue =
  | { kind: 'sound', sound: number }             // protocol.js の固定サウンド番号表(SOUND)。ホストで選んだ具体的な効果音(monsterdeath1〜3 など)。BGM は含まない
  | { kind: 'music', action: 'level' | 'fade' | 'stop' | 'menu' }  // BGM の制御。level は nlevel から曲を決める(ゲームオーバー音・勝利音は sound)
  | { kind: 'fx', fx: number, x: number, y: number, delay: number }  // 爆発などの演出。fx は protocol.js の固定番号表(FX)。ゲストが自分で再生する
  | { kind: 'extraLife' }
  | { kind: 'help', nlevel: number }            // ヘルプ表示の開始(ヘルプ文はゲストも cfg.levels から引く)
  | { kind: 'state', state: 'playing' | 'lost' | 'won' }   // loading と help は state では送らない(下記)
  | { kind: 'notice', notice: 'left' | 'joined', slot: number };  // 「[name] left」等。名前はゲストが保持する表(下記)から引く
// ホストのタブの表示/非表示は、スナップショットが止まるため Cue ではなく JSON の host_visibility で送る
```

**番号表**(`src/client/js/coop/protocol.js` に定義。変更したら `PROTOCOL_VERSION` を上げる):

| 表 | 内容(番号はこの順に 0 から) |
|---|---|
| `SOUND` | 効果音のみ: `gameover` `victory` `femalepain1` `femalepain2` `malepain1` `malepain2` `exitlevel` `highscore` `firewarrior` `firevalkyrie` `firewizard` `fireelf` `collectgold` `collectpotion` `collectkey` `collectfood` `generatordeath` `monsterdeath1` `monsterdeath2` `monsterdeath3` `opendoor`(`cfg.sounds` の id と同じ名前・同じ順。BGM の8曲は含めない。既存の `onMonsterFire` / `onPlayerNuke` が参照する `fire` / `nuke` は `cfg.sounds` に定義がないため含めない) |
| `FX` | `GENERATOR_DEATH` `MONSTER_DEATH` `WEAPON_HIT`(既存の `FX` 定数と同じ名前。`PLAYER_GLOW` は Render の描画用でエンティティではないため含めない) |

- ホストは音声オブジェクトから番号を引く逆引き表(`id → 番号`)を起動時に1回作る。未登録の音は Cue にしない(コンソールに警告)

**Cue を使わずに伝えるもの**:
- **loading**: ホストは `loading` の間 `draw` が描画しない(`canDraw` が偽。`gauntlet.js:428`)ため、スナップショットも Cue も出ない。読み込みの開始は JSON の `level_load` で伝える
- **ゲストの状態遷移の契機**:

| 受信 | ゲストの状態遷移 |
|---|---|
| `game_start` | `lobby` → `starting`(`start`)。ゲーム開始時(全員)と途中参加時(そのゲストだけ)に届く |
| `level_load` | `starting` / `playing` → `loading`(`load`)。画像を読み、`level_ready` を返す |
| `state: playing` Cue | `loading` → `playing`(`play`)、または `help` → `playing`(`resume`) |
| `help` Cue | `playing` → `help`(ヘルプの開始は `help` Cue だけで伝える。終了は `state: playing`) |
| `state: lost` / `won` Cue | `playing` → `lost` / `won`(ゲストも自分で `winlosefade` を再生し、終了後に `backtolobby`) |
| `lobby_state {started: false}` | `lost` / `won` の演出中なら何もしない(演出終了後に `backtolobby`) |

- 途中参加のゲストが `loading` に入る前(`starting` の間など)に届いたスナップショットの `state` / `help` Cue は、`fsm.can(event)` で遷移できないため無視する。途中参加のゲストは、ホストが `joinPlayer` の完了時に記録する `state: playing`(全員に届くが、すでに `playing` のゲストには遷移できないため無視される)で `loading` から `playing` に入る

**Cue の発生源**(ホストで記録する場所。同じスナップショット内では **記録した順に** ゲストが適用する):

| Cue | 記録する場所 |
|---|---|
| `state: playing` | `onplay` の先頭(`START_LEVEL` の発行と `help` の呼び出しより前)、`onresume`(ヘルプからの再開。新規のコールバック)、途中参加の `joinPlayer` の完了時 |
| `state: lost` / `won` | `onlose` / `onwin` の先頭 |
| `help` | 既存の `onenterhelp`(`gauntlet.js:417`)の先頭。`onplay` 内の `this.help(...)` から入るため、必ず `state: playing` の後に記録される |
| `music` | `Sounds.playMusic` と BGM の操作(「Sounds」節) |
| `sound` | `Sounds.playSfx`(「Sounds」節) |
| `fx` | `Map.addFx` |
| `extraLife` | `EXTRA_LIFE` イベントの購読 |
| `notice {joined}` | リモートのプレイヤーの `joinPlayer` が成功したとき(ゲーム開始時の一斉参加では記録しない) |
| `notice {left}` | リモートのプレイヤーの `leavePlayer` |

**名前の表**: ゲストは `lobby_state` の `members` からスロット → 名前の表を作る。メンバーが抜けても名前はすぐには消さず、`notice {left}` を表示し終えた(2秒後)ときに消す(段階4の実装: 表(`online.names`)は消さずに、そのスロットを次に選んだメンバーの名前で上書きする。ホストも同じ表で通知を出す。文言は `Coop.Lobby.noticeText`。`#notice` は `textContent` で書き、名前を HTML として解釈しない)

**制約**:
- 送信頻度は20Hz(3フレームに1回)。勝敗時のズームアウト中(`lost` / `won`)は10Hz(6フレームに1回)に落とす(通信量の理由は `docs/architecture.md`)。ゲストは補間して描画する(A5。10Hz の間は補間遅延を 150〜200ms にする)
- 動くエンティティは1スナップショットあたり最大1,000件(想定外に対する安全弁)。超える場合は「武器 → モンスター」の順に、それぞれ id 昇順で先頭から1,000件を送り、超えた分はそのスナップショットでは送らない(入れ替えない。コンソールに警告を出す。`docs/architecture.md`)
- 動かないエンティティは、レベル開始時(と途中参加時)に `level_load` メッセージで全件を送り、以後はスナップショットの `statics` で変化分だけを送る
- **動かないエンティティの変化検出**: SnapshotBuilder は動かないエンティティ(扉・宝・生成器・出口)ごとに、前回送った値(`active`、`sx`、`sy`、`x`、`y`、`w`、`h`)を `id` で引ける使い回しの配列に保持し、送信のたびに `map.entities` を id 順に走査して比較する(ビューポート外も含む)。追加・削除は `active` の変化として検出するため、`Map.add` / `Map.remove` にフックは入れない
- **宝のアニメーション**: 宝の `onrender` は毎フレーム `frame` を更新する(`gauntlet.js:1116-1118`。GOLD は3フレーム)。これを変化として送ると、全金貨(宝は金貨を含めて1レベル最大約88個。Dungeon Five)が約6フレームごとに「変化あり」になる。そのため比較と送信には frame 0 の `sx` を使い、アニメーションはゲストが `tick` から既存の `animate(tick, fpf, frames)` と同じ式で計算する(`StaticEntity.anim`)。レベル途中で追加される動かないエンティティにはアニメーションしないものとする(既存コードでは途中で宝は追加されない)
- 送信を間引いたとき(`docs/architecture.md` のバックプレッシャー)、`statics` の変化分と、`sound` / `fx` 以外の Cue は失わずに次回へ繰り越す。`sound` / `fx` は演出のため捨てる。`sound` は同じスナップショット内で同じ番号を1件にまとめる
- **Cue の上限(255件)**: 超える場合は、まず `sound` を同じ番号で1件にまとめ、それでも超えるなら `fx` を新しいものから捨て、次に `sound` を捨てる。それ以外の Cue(`state` / `music` / `help` / `extraLife` / `notice`)は捨てずに次回へ繰り越す(FX は、モンスター1体の死亡で4件(`addMultipleFx(3, ...)` と最初の1件。`gauntlet.js:537`)、生成器1基の破壊で21件(`addMultipleFx(20, ...)` と最初の1件。`:544`)出る。ポーションで約60体以上をまとめて倒す、または複数人が同じ間隔内に生成器を壊すと、1回の送信分で255件を超えうる)
- エンティティの FX(`FX.*`、`addFx` / `addMultipleFx`)はスナップショットに含めず `fx` Cue で送る。記録は `Map.addFx` の先頭で行う(ホストモードのとき。既存の `DEBUG.NOFX` は `DEBUG` に定義がなく常に偽だが、判定より前に記録する)
- ワイヤーフォーマットはバイナリ(ArrayBuffer)

### ER図

```mermaid
erDiagram
    TEAM ||--|{ PLAYER : "4スロット"
    PLAYER }o--|| CONTROLLER : "入力元"
    MAP ||--o{ ENTITY : contains
    ENTITY ||--o| MONSTER : is
    ENTITY ||--o| GENERATOR : is
    ENTITY ||--o| TREASURE : is
    ENTITY ||--o| WEAPON : is
    GENERATOR ||--o{ MONSTER : spawns
    WEAPON }o--|| PLAYER : "owner(プレイヤーの武器)"
    ROOM ||--|{ PEER : "最大4"
    PEER ||--o| PLAYER : "操作する"

    TEAM {
        number lives
        boolean levelExiting
        boolean over
    }
    PLAYER {
        number slot
        number health
        number score
        boolean spectating
        number invulnerableFrames
    }
    ROOM {
        string code PK
        number protocolVersion
    }
    PEER {
        number index PK
        string name
    }
```

## コンポーネント設計

既存コードは `src/client/js/gauntlet.js` 内の単一クロージャにクラスが並ぶ構造である。新規のルール・計算は `src/client/js/coop/` の純粋モジュール(`Coop.*`)に置き、`gauntlet.js` 側はそれを呼ぶ薄いラッパーにする(`docs/architecture.md` の層の依存ルール:ロジック層は `game` グローバルに触れない)。

### 既存コードの変更点一覧

| 箇所(gauntlet.js) | 変更前 | 変更後 |
|---|---|---|
| `this.player` / `game.player` の参照(L340 ほか計24行。うち11行はキーバインド) | 単一プレイヤー | `game.team.players`(4スロット)。キーバインド(L251-261)は InputManager に置き換える |
| `EVENT`(L75-97) | 20まで | 21以降に新規イベントを追加(「新規イベント」節) |
| `cfg.state`(L153-167) | 8状態 | `lobby` / `joining` / `disconnected` と関連イベントを追加(画面遷移図を参照) |
| `cfg.keys`(L245 以降) | menu / playing / help のキー | menu に H / J、lobby に ← → / Enter / ESC、オーバーレイに Y / N を追加(「入力割り当て」節) |
| `cfg.pubsub`(L169 以降) | 既存イベントの配線 | 新規イベントと TeamRules への配線を追加(「新規イベント」節) |
| `onready`(L354-359) | `menu` へ | URL に `?room=CODE` があれば、`onready` の末尾で `join` する(画面遷移図。`onmenu` の中では呼ばない) |
| `onstart`(L365-368) | `player.join(type)` | チームを初期化(「Team の初期値」)。ローカルは1人目を、オンラインはロビーのメンバー全員を `joinPlayer` する |
| `onload`(L370-381) | 画像読込後すぐ `play` | ホストモードでは接続中のゲスト全員(0〜3人)の `level_ready` を待ってから `play`(UC6) |
| `winlosefade`(L395-401) | 演出後に `finish` | ローカルは `finish`、オンラインは `backtolobby` |
| `onquit`(L407-409) | 即座に `finish` | ローカルのみ(既存のまま)。オンラインの ESC は新規イベント `leave` |
| `update` / `draw`(L435-451) | 1人分 | 全スロット分。ゲストモードでは `update` はゲーム状態を進めない |
| `onPlayerDeath`(L457) | `this.lose()` | `TeamRules.onPlayerDeath` に置き換える |
| `onPlayerExiting`(L469-473) | ボーナス加算、最終レベルなら `win` | 同じ処理を `levelExiting` の確定後に1回だけ行い、`TeamRules.onPlayerExiting` を呼ぶ(出口の二重処理の防止は `Player.exit` 側) |
| `onMonsterCollide`(L527-531) | 常に `selfharm` | プレイヤーが無敵中・レベル移動待ちなら `selfharm` を適用しない |
| `saveHighScore`(L560-565) | `this.player` のスコア | 参加中の全プレイヤーの最大スコア(「ハイスコア」節) |
| `onfinish`(L412-415) | `player.leave()` | 全員の `leave()`。新規イベント `leave` / `backtolobby` でも同じ後始末をする |
| `Map.trymove`(L614-622)/ `Map.occupied`(L698-726) | `game.player` を最優先で判定。`ignore` だけを受け取る | 引数 `mover`(動いている物)を追加し、全プレイヤーを判定。除外条件あり(「Map」節) |
| `Map.add`(L832-848) | プールから再利用 | 再利用のたびに `entity.gen = (gen + 1) & 0xFF`(新規作成時は 0) |
| `Map.addFx`(L830) | FX を追加(`DEBUG.NOFX` を参照するが未定義で常に偽) | ホストモードなら、先頭で `fx` Cue を記録する |
| `Map.unoccupy`(新規) | - | 「Map」節 |
| `Monster.update`(L896-925) | 引数 `player` を追跡 | 遠方スキップの後に追跡対象を自分で求める(「Monster」節) |
| `Weapon.update`(L1089-1090) | `trymove(this, dir, speed, this.owner)` | 変更なし(`trymove` が `occupied` に `mover = entity` を渡すため、武器自身が `mover` になる。「Map」節) |
| `Player.onStartLevel`(L1241-1246) | 開始地点に配置、`dead=false`、`exiting=false`、鍵0 | `Player.startLevel(map, pos)`: 配置・`dead=false`・`exiting=false`・`frozen=false`・`invulnerableFrames=0`。呼ぶのは `game.placePlayers`(観戦中以外。鍵は観戦者も含めて全員リセット)。復活は TeamRules が行う |
| `Player.exit`(L1303-1310) | 自分が出口中でなければ開始 | 冒頭で `team.levelExiting` を確認(「Player」節) |
| `Player.hurt` / `autohurt` | 常に有効 | 無敵中・レベル移動待ちは無効 |
| `Scoreboard`(L1400-1500 付近) | 1人分の表示 | 4スロット・チーム残機・状態表示(「Scoreboard」節) |
| `Scoreboard.onPlayerLeave`(L1464-1468) | 常に `deactivateHighScore` | 全員が離脱したときだけ呼ぶ(「ハイスコア」節) |
| `Sounds.onPlayerDeath`(L1752) | 音楽停止・ゲームオーバー音 | `GAME_OVER` イベントで行う |
| `Sounds.play`(L1791) | 効果音・BGM 共通。ミュートなら何もしない | 効果音用の `playSfx` と BGM 用の `playMusic` に分ける(「Sounds」節) |
| `Viewport.update`(L1593) | 1人を中心に | 参加中かつ観戦中でないプレイヤーの重心を中心に |
| `src/client/index.html` / `css/gauntlet.css` | 1人用のスコアボード、`.multi` の「coming soon」 | 状態表示・チーム残機・オーバーレイの要素とクラスを追加、`.multi` を削除(「Scoreboard」節) |

### 新規イベント(EVENT への追加)

| イベント | EVENT 番号 | 発行元 | 引数 | 主な購読者 |
|---|---|---|---|---|
| `SCORE_CHANGED` | 21 | `Player.addscore` | player | TeamRules(残機増加の判定) |
| `EXTRA_LIFE` | 22 | TeamRules | lives | Scoreboard(通知)、Sounds |
| `PLAYER_RESPAWN` | 23 | TeamRules | player | Scoreboard、Render |
| `PLAYER_SPECTATE` | 24 | TeamRules | player | Scoreboard |
| `GAME_OVER` | 25 | TeamRules | なし | Sounds(BGM停止・ゲームオーバー音)、game(`lose`) |
| `PLAYER_JOIN` | 既存 | game.joinPlayer | player | Scoreboard(既存の `publish(EVENT.PLAYER_JOIN, this)` のまま。変更なし) |
| `PLAYER_LEAVE` | 既存 | game.leavePlayer | player | Scoreboard(ハイスコア点滅の停止は全員離脱時のみ)、TeamRules |

**`cfg.pubsub` への配線**(既存イベントから TeamRules を呼ぶもの):

| イベント | 呼び出し |
|---|---|
| `PLAYER_DEATH` | `game.onPlayerDeath` → `teamRules.onPlayerDeath(player)`(既存の `this.lose()` を置き換える) |
| `PLAYER_EXITING` | `game.onPlayerExiting`(既存のボーナス加算・最終レベルなら `win`)の最後に `teamRules.onPlayerExiting(player)`。`win` したときは `teamRules.onWin()` |
| `START_LEVEL` | `teamRules.onStartLevel(map.start)`(既存の `Player.onStartLevel` の後) |
| `SCORE_CHANGED` | `teamRules.onScoreChanged(player)` |
| `PLAYER_LEAVE` | `teamRules.onPlayerLeave(player)` |
| `GAME_OVER` | `game.lose()`、`sounds.onGameOver()` |

TeamRules 自身は `subscribe` せず、`game` が上の表のとおり呼ぶ(TeamRules は `game` に依存しない)

### game(既存・拡張)

**責務**:
- 状態遷移(state-machine)、ゲームループ(update/draw)、pub/subイベントの集約
- `this.player`(単一)を `this.team.players`(配列)に置き換える
- 参加・離脱の受付

**インターフェース(追加・変更分)**:
```typescript
const game = {
  team: Team;
  mode: 'local' | 'host' | 'guest';

  startLocal(slot: number, controller: ControllerRef): void;        // メニューから1人目を開始
  joinPlayer(slot: number, controller: ControllerRef, name?: string): Player | null;  // 途中参加(受け付けない状態・空きなしは null。保留したときも null を返し、保留が解けたときに参加させる)
  leavePlayer(slot: number): void;                                  // 離脱
  canJoin(): boolean;                                               // 途中参加を受け付ける状態か
};
```

**途中参加を受け付ける条件**(`canJoin()`):

| ゲームの状態 | 途中参加 | 理由 |
|---|---|---|
| `playing`(レベル移動中でない) | 受け付ける | |
| `playing`(`team.levelExiting`) | 保留し、次のレベル開始時に参加させる | 出口演出中に無防備なプレイヤーを出さない |
| `loading` / `help` | 保留し、`playing` になったら参加させる | |
| `lost` / `won` | 受け付けない(ローカル) / オンラインは部屋への参加だけ受け付け、ゲストはロビー画面で待つ。キャラクター選択はロビー復帰後 | 演出中に人を増やさない |
| `menu` / `booting` | 受け付けない(ローカル)/ オンラインはロビーで受け付ける | |

- **判定の置き場所**: ローカル分の表は `Coop.Join.decide(state, levelExiting)`(`js/coop/join.js`)が `'accept'` / `'hold'` / `'reject'` で返す。表にない一時的な状態 `starting`(`onstart` の処理中)も保留にする。空きスロット(`nextFreeSlot`)と出現の基準位置(`joinOrigin`: 操作可能なプレイヤーの重心、いなければ表示中のプレイヤーの重心)も同じファイルに置く
- **保留した参加**: `game.pendingJoins` に入れ(同じコントローラーは1回だけ)、`update` で `canJoin()` が真になった最初のフレームに参加させる。`onstart` / `onfinish` で空にする
- **最初のプレイヤー**: ローカルではメニューで 1〜4 キーを押して開始する(既存)。ゲームパッドの Start でも開始でき、その場合は Warrior(空いていれば)で始まる
- **キーボード P1(矢印キー)の割り当て**: メニューの 1〜4 キーで開始したときだけ割り当てる。ゲームパッドで開始した場合、そのゲーム中は P1 キーボードで途中参加できない(途中参加の参加ボタンは P2 キーボードの F とゲームパッドの Start のみ。PRD F2)
- **オンラインのホストの追加コントローラー**: オンライン時、ホスト側で2人目以降のローカルコントローラーは参加できない(1ピア = 1プレイヤー。部屋の4枠とスロットの4枠を一致させる)
- **オンラインの開始時の参加**: `onstart` で、ロビーのメンバー全員(ホストとゲスト)をスロット順に `joinPlayer` する(ゲストは `controller = {kind:'remote', peerIndex}`)。レベル開始時の配置は TeamRules が行う

**Team の初期値**(`onstart` で毎回設定する):

| 項目 | 初期値 |
|---|---|
| `lives` | 5(`TEAM.INITIAL_LIVES`) |
| `over` | false |
| `levelExiting` | false |
| `exitingSlot` | null |
| `players` | 4スロットとも `leave()` 済み(`joined = false`) |

**依存関係**: Team / TeamRules / InputManager / Map / Viewport / Scoreboard / Render / Sounds

### Player(既存・拡張)

**責務**:
- 入力(`PlayerInput`)に基づく移動・射撃・ポーション使用
- 体力・スコア・鍵・ポーションの管理
- 復活処理、無敵時間のカウントダウン

**インターフェース(追加・変更分)**:
```typescript
class Player {
  constructor(slot: number);
  join(type: PlayerType, controller: ControllerRef, name?: string): void;  // 下表の値で初期化
  leave(): void;
  applyInput(input: PlayerInput, nukeReleased: boolean): void;  // 移動・射撃を設定し、nukeReleased(InputState が true→false を検出)なら nuke()
  respawn(x: number, y: number): void;    // 体力を初期値に、invulnerableFrames = 120。鍵・ポーション・スコアは保持。dead / spectating を false にし、
                                          // game.map.occupy(x, y, this) を必ず呼ぶ(同じ座標でも呼ぶ。unoccupy で cells を空にしてあるため再登録される)
  spectate(): void;                       // 観戦状態にし、map.unoccupy で当たり判定から外す(座標は保持)
  active(): boolean;                      // joined && !dead && !exiting && !frozen
  vulnerable(): boolean;                  // active() && invulnerableFrames === 0(ダメージを受けるか。onMonsterCollide の selfharm もこれで判定する)
  hurt(damage, by, automatic): void;      // vulnerable() でなければ無視(モンスター・弾・毒・自動減少)
  nuke(): void;                           // 観戦中・frozen の間は使わない
  onrender(frame): boolean | void;        // 無敵中は 4フレームごとに false を返して点滅させる(Render.player が描かない)
  exit(exit): void;                       // 下記
}
```

**`Player.join` の初期値**(ゲーム開始時・途中参加時で共通):

| 項目 | 初期値 |
|---|---|
| `joined` | true |
| `health` | `type.health` |
| `score` / `keys` / `potions` | 0 |
| `dead` / `spectating` / `frozen` / `exiting` | false |
| `invulnerableFrames` | 0 |
| `nextExtraLifeAt` | 10000 |
| `reloading` / `hurting` / `healing` | 0 |
| `controller` / `name` | 引数の値 |

- 既存の `DEBUG.POTIONS` / `DEBUG.KEYS`(URL パラメータ)が指定されていれば、既存どおりその値を使う

**出口の二重処理の防止**(`Player.exit`):
```javascript
exit: function(exit) {
  if (this.exiting || game.team.levelExiting || game.team.over)
    return;                                   // 2人目以降・クリア確定後は何もしない
  game.team.levelExiting = true;              // PLAYER_EXITING の発行より前に確定させる
  game.team.exitingSlot  = this.slot;
  // 以下は既存処理(体力+100、exiting 設定、publish(EVENT.PLAYER_EXITING))
}
```
- `Player.update` はスロット順に呼ぶため、同じフレームに2人が出口に触れた場合はスロット番号の小さいプレイヤーが出口に入る

**依存関係**: Map(移動・衝突)、`Coop.Camera`(画面外移動の制限)

### TeamRules(新規・`Coop.TeamRules`)

**責務**:
- チーム残機の管理(消費・増加・上限)
- プレイヤー死亡時の復活/観戦判定、ゲームオーバー判定
- 出口ルール(1人が入ったら全員移動、ボーナスは入った人のみ)、離脱時の後始末
- レベル開始時の全員の配置

**インターフェース**:
```typescript
class TeamRules {
  constructor(team: Team, deps: {
    isPlaying(): boolean;                                          // game.is('playing')
    publish(name: string, ...args): void;                          // 'PLAYER_RESPAWN' などの名前で発行(gauntlet.js が EVENT 番号に変換)
    spawnPosition(player: Player): { x: number; y: number };      // 自動復活の位置(操作可能なプレイヤーの重心付近の空きマス。Coop.Join.joinOrigin + Map.findFreeSpot)
  });
  reset(lives?: number): void;                  // ゲーム開始時(onstart)。lives(省略時 5、0〜9 に収める)、over = false
  onPlayerDeath(player: Player): void;          // 残機があれば復活、なければ観戦
  onScoreChanged(player: Player): void;         // 残機増加の判定(over の後は増やさない)
  onPlayerExiting(player: Player): void;        // 他のプレイヤー(観戦者を除く)を frozen にする
  onWin(): void;                                // over = true、全員 frozen(勝利演出中は操作不可・無敵)
  update(): void;                               // 観戦者の自動復活(playing・over でない・levelExiting でないとき)
  // ゲーム中のゲストの退出(段階3)は gauntlet.js の onGuestLeft で扱う(出口アニメーション中なら次のレベルへ進め、残りが全員観戦ならゲームオーバー)
}
```

- **レベル開始時の配置**: F1 で実装した `game.placePlayers(map)` が行う(観戦中以外をスロット順に配置し、`levelExiting` を解除。全員の鍵をリセット)。`frozen` と `invulnerableFrames` の解除は `Player.startLevel` が行う。TeamRules に `onStartLevel` は持たない
- **同じフレームの死亡**: 倒れた順(`PLAYER_DEATH` の発行順。モンスター・弾の更新順で決まる)に1人ずつ処理する。残機が1で2人が同時に倒れると、先に倒れた方が復活し、もう1人は観戦になる
- **待機中(frozen)とモンスター**: 待機中のプレイヤーは `active()` が偽のため追跡対象から外れ、モンスターは既存の「離れる」挙動(away)をとる(無敵のため害はない。次のレベルで解消する)。待機中・観戦中は入力を受けても向きも変わらない(`applyInput` が入力を空にする)
- **最終レベルのクリア**: `onWin` をボーナスの加算より先に呼ぶ(最終ボーナスで残機が増えない)
- **ゲームオーバー**: `GAME_OVER` を `game.lose()` が受け、BGM の停止とゲームオーバー音は既存の `onlose` が鳴らす。最後の1人も観戦になりマップから消え、ズームアウトは F3 の `viewport.focus`(最後に有効だった重心)を中心に行う

- `game` には直接触れず、必要な操作はコンストラクタで受け取る(`docs/development-guidelines.md` の「依存の受け取り方」)
- **判定は `team.over === false` かつ `deps.isPlaying()` のときだけ行う**。ゲームオーバーを判定したら `team.over = true` にして `GAME_OVER` を発行し、以後は判定しない(`lose` は `playing` からしか遷移できないため。`gauntlet.js:162`)

**依存関係**: なし(すべて引数・コールバックで受け取る)

### InputManager(新規・`Coop.InputManager`)

**責務**:
- キーボード(P1/P2の2スキーム)とゲームパッド(最大4台)から、コントローラーごとの `PlayerInput` を生成
- 未割り当てのコントローラーで参加ボタンが押されたことを検知し、参加を要求する
- オンライン時(ゲスト)は自分の入力を GuestSession に渡す

**インターフェース**:
```typescript
class InputManager {
  poll(): void;                                         // update の先頭で呼ぶ(ゲームパッドはポーリング)
  stateFor(controller: ControllerRef): InputState;      // current: 現在の PlayerInput(使い回し)、nukeReleased(): ポーションを今回離したか
  keyboard: { P1: ControllerRef, P2: ControllerRef };   // キーボードのコントローラー(固定のオブジェクト。参照で比較する)
  onJoinRequest(callback: (controller: ControllerRef) => void): void;
  syncAll(): void;                                      // playing に戻った最初のフレームで呼ぶ(前フレーム値を現在値に揃える)
  setRemoteInput(peerIndex: number, flags: number, seq: number): void;  // ホストがゲストの入力を登録
  clearRemoteInput(peerIndex: number): void;            // ゲスト離脱時に全ボタンを離した状態にする
  reset(): void;                                        // 全入力を離した状態にする
}
```

- **押下状態テーブル**: 既存の `Game.Key` はキーイベントを状態ごとの処理に振り分けるだけで押下状態を保持しない(`src/client/js/game/key.js`)。InputManager は `keydown` / `keyup` を自分で購読して押下状態を保持する。`playing` 状態の既存キーバインド(`gauntlet.js:251-261`)は削除し、二重入力を防ぐ(ESC・メニュー・ヘルプのキーバインドは既存のまま)
- **キーの判定**: `KeyboardEvent.code`(物理キーの位置)を使う。WASD は配列の違うキーボード(AZERTY 等)でも同じ位置になる
- **フォーカス喪失**: `window` の `blur` と `document` の `visibilitychange`(hidden)で `reset()` する。キーを離したイベントを取りこぼして押しっぱなしになるのを防ぐ。ゲストはこのとき全ボタンを離した INPUT を送る
- **リセットでポーションを誤発動させない**: `reset()` は現在値と前フレーム値の両方を「離した」にする(「true → false」の変化を作らない)。ホストが `clearRemoteInput` やゲストの全ボタン離しの INPUT を受けたときも、そのピアの前フレーム値を同時に false にする。ポーションを押したままフォーカスを失った場合は、発動せずに取り消される
- **`playing` 以外では入力を適用しない**: `help` / `loading` / `lost` / `won` の間は `update` が走らない(または入力を適用しない)。`playing` に戻った最初のフレームでは、前フレーム値を現在値で初期化してから適用する(停止中にキーを離しても、再開時にポーションが発動しない)
- **ゲームパッド**: `mapping === 'standard'` のゲームパッドのみ対応する(ボタン番号が標準配置で決まるため)。それ以外は無視する。切断後に再接続されたゲームパッドは、まず `Gamepad.index` が同じ割り当てに戻し、`index` が変わっていた場合は `Gamepad.id` が同じで割り当てのないものに戻す(同じ機種を複数台つなぐと `id` が同じになるため、`index` を優先する)
- **安全なコンテキスト**: Gamepad API とクリップボードのコピーは HTTPS または localhost でしか使えない(`docs/architecture.md` の技術的制約)

- **計算の分離**: キー状態 → `PlayerInput`、ゲームパッドの読み取り、ポーションの「離した」検出、再接続時の割り当ての探索は `Coop.InputState`(`js/coop/input-state.js`、Node.js でテスト可)に置く。InputManager はイベントの購読と Gamepad API の呼び出しだけを持つ
- **スクロールの抑止**: ゲームで使うキー(両スキームの全キー)は、`playing` の間だけ `preventDefault()` する(プレイ中に矢印キー・Space でページがスクロールしない。メニューなどでは止めない)
- **コンストラクタ**: `new Coop.InputManager({ keyTarget, focusTarget, isHidden, getGamepads, isCapturing, isAssigned })`。ブラウザの `document` / `window` / `navigator` とゲームの状態は、`gauntlet.js` が関数で渡す(`js/coop/` から `game` を参照しない)

**依存関係**: KeyboardEvent、Gamepad API、`Coop.InputState`

### Camera(新規・`Coop.Camera`)と Viewport(既存・変更)

**責務**:
- 共有カメラ: 参加中かつ観戦中でないプレイヤーの重心に追従する
- 「移動すると誰かが画面外に出てしまう移動」を禁止する(A2)

**インターフェース**:
```typescript
const Camera = {
  isTarget(p: Player): boolean;  // joined && !spectating && x != null(出口中・レベル移動待ちは含む。配置前は除く)
  // 対象の重心を out に書く。players[idx] は (nx, ny) にいるとみなす(idx = -1 なら全員が現在位置)。対象がいなければ false
  centroid(players: Player[], idx: number, nx: number, ny: number, out: {x, y}): boolean;
  // ビューポートの左上をマップ端にクランプする(既存の Viewport.move と同じ式: 0 〜 map − view − 1)
  clamp(x: number, y: number, mapW: number, mapH: number, viewW: number, viewH: number, out: {x, y}): {x, y};
  // players[idx] を (nx, ny) に動かしたときのビューポートから、対象全員の cbox がはみ出すピクセル数の合計
  overflow(players: Player[], idx: number, nx: number, ny: number,
           mapW: number, mapH: number, viewW: number, viewH: number): number;
  // overflow(移動後) <= overflow(移動前)。移動前に全員収まっていれば「移動後も全員収まる」と同じ
  fitsAfterMove(players: Player[], idx: number, nx: number, ny: number,
                mapW: number, mapH: number, viewW: number, viewH: number): boolean;
};
```

- `Viewport.move` は `Coop.Camera.clamp` を呼ぶ(計算を二重に持たない。`fitsAfterMove` と画面の位置が必ず一致する)
- `Viewport.update` は `Coop.Camera.centroid` で `viewport.focus`(最後に有効だった重心)を更新し、`center(focus)` する。ズームアウト中は `zoom(1/TILE, focus)`。`focus` はレベル開始時に開始地点で初期化する
- `Player.update` は滑り方向(`SLIDE_DIRECTIONS`)ごとに、`trymove` の前に `Player.fitsOnScreen(dir, map, viewport)`(移動先は `trymove` と同じ式)で `fitsAfterMove` を確かめ、偽ならその方向を飛ばす(衝突イベントは出さない)
- `viewW` / `viewH` は引数で受け取る(勝敗時のズームで小数になるため)

### Map(既存・変更)

**既存の呼び出し規約**(変更の前提):
- `trymove(entity, dir, speed, ignore, dryrun)` は `occupied(..., ignore || entity)` を呼ぶ(`gauntlet.js:614-622`)
- `Weapon.update` は `trymove(this, dir, speed, this.owner)` と呼ぶ(`gauntlet.js:1090`)。つまり武器の移動時、`occupied` の `ignore` は武器ではなく **撃ったプレイヤー** になる
- `overlapEntity(x, y, w, h, entity)` は相手の `cbox` で判定する(`gauntlet.js:291-296`)。Player は `w` / `h` を持たず `cbox`(`CBOX.PLAYER`)だけを持つ

**変更**:
- `trymove(entity, dir, speed, ignore, dryrun)` は既存のまま、`occupied` に `mover = entity` を追加で渡す
- `occupied(x, y, w, h, ignore, mover)`: `mover` は「動いている物」。省略時は `ignore` と同じ扱い(`addMultipleFx` が `target` を `ignore` で渡す既存の呼び出し(`gauntlet.js:863`)はそのまま動く)
- プレイヤーとの判定の除外条件は、純粋関数 `Coop.Collision.skipPlayer(mover, ignore, target)` に切り出す(テスト可能にする)

```javascript
// gauntlet.js の occupied(x, y, w, h, ignore, mover)(gauntlet.js:698-726 を変更)
mover = mover || ignore;
// 1. プレイヤーを最初に判定する(既存の意図:モンスターを盾にさせない)
for (n = 0 ; n < 4 ; n++) {
  p = game.team.players[n];
  if (Coop.Collision.skipPlayer(mover, ignore, p))
    continue;
  if (overlapEntity(x, y, w, h, p))
    return p;
}
// 2. 壁とセル内のエンティティを判定する(既存)。ただしプレイヤーは 1. で判定済みのため飛ばす
if ((item != ignore) && !item.player && !set_contains(checked, item)) { ... }
```

```javascript
// src/client/js/coop/collision.js
function skipPlayer(mover, ignore, p) {
  mover = mover || ignore;
  if (!p.joined || p.spectating || p.exiting || p.x == null) return true; // 判定対象外の状態(x == null はマップ外。レベル開始時の配置前)
  if (p === ignore || p === mover) return true;                  // 自分自身(武器なら撃った本人)
  if (mover && mover.weapon && mover.type.player) return true;   // プレイヤーの武器は全プレイヤーをすり抜ける
  if (mover && mover.player && mover.x != null && overlapCbox(mover, p)) return true; // すでに重なっている相手とは衝突しない(離れられるようにする)。配置前の mover は比べない
  return false;
}
function overlapCbox(a, b) {   // 両者の現在位置 + cbox で比較する
  return overlap(a.x + a.cbox.x, a.y + a.cbox.y, a.cbox.w, a.cbox.h,
                 b.x + b.cbox.x, b.y + b.cbox.y, b.cbox.w, b.cbox.h);
}
```

- **レベル開始時の配置**: `game.placePlayers(map)` が、観戦中でない参加者を一旦マップ外(`occupy(null, null)`、`x = null`)にしてから、スロット順に `findFreeSpot` で配置する。配置前のプレイヤーは前のレベルの座標を持つため、`skipPlayer` の「マップ外」条件で判定から外す
- **プレイヤー同士の接触**: `game.onPlayerCollide` は相手がプレイヤーなら何もしない(冒頭で return する)。`Player` は `exit` メソッドを持つため、`entity.exit` の判定より前に除外しないと、プレイヤーにぶつかっただけで出口に入ったことになる
- `overlap` は `Game.Math.overlap`(`src/client/js/game/math.js:27`)と同じ式を `collision.js` 内に持つ。Node.js のテストで読み込めるよう、ブラウザ専用の `Game` に依存しない(`docs/repository-structure.md` の依存ルール)
- モンスターの武器(`weapon.type.monster`)とモンスターは、すべての操作可能なプレイヤーに当たる

**`unoccupy(obj)` を追加する**: セルから外すが座標は残す(観戦者・離脱者用。既存の `occupy(null, null)` は座標を `null` にするため使わない)。
- `obj.cells` の各セルから `obj` を取り除き、最後に `obj.cells.length = 0` にする
  - 既存の `set_remove` は、要素がないと `indexOf` が -1 になり **配列の末尾の別の要素を消す**(`gauntlet.js:304`)。取り除く前に `set_contains` で確認する
  - `obj.cells` を空にしないと、同じ座標に戻ったときに `occupy` の「前後のセルが同じなら何もしない」最適化(`gauntlet.js:645-651`)に当たり、セルに再登録されない(当たり判定のないプレイヤーになる)
- 2回続けて呼んでも何も起きない(冪等)
- `findFreeSpot(x, y)` を追加する(A4)
- `Map(nlevel, { backgroundOnly: true })` を追加する: ゲスト用。セル(壁・床)だけを作り、エンティティを生成しない(モンスターの初期化で乱数を消費しない)

### Monster(既存・変更)

- `update(frame, player, map, viewport)` の **遠方スキップ(`gauntlet.js:899-901`)の後** で、追跡対象を自分で求める:
  ```javascript
  var target = Coop.Targeting.nearestActive(game.team.players, this.x, this.y)
            || Coop.Targeting.nearestVisible(game.team.players, this.x, this.y);
  if (!target)
    return;                      // 全員観戦中: 何もしない
  var away = !target.active();   // 既存の away 判定(L910)をそのまま使う
  ```
- 追跡対象がいない(全員が出口中・レベル移動待ち)ときは、参加中かつ観戦中でない最も近いプレイヤーを基準に既存の「離れる」挙動(away)をとる。その対象もいない(全員観戦中)ときは何もしない(直後にゲームオーバーになる)
- `Monster.update` 内の `player` の参照(`player.active()`、`step(map, player, ...)`、`directionTo(player, away)`。`gauntlet.js:910`、`:915`、`:919`、`:921`)をすべて `target` に置き換える。`fire` にも `target` を渡す
- `Map.update` からエンティティへ渡す第2引数(既存の `player`)は使わない。Monster 以外のエンティティ(Generator / Weapon / Door / Fx)の `update` は第2引数を参照していない(確認済み)

### Weapon(既存・変更)

- 衝突判定は `Map.occupied` の変更で対応する(プレイヤーの武器は全プレイヤーをすり抜け、モンスターの武器はプレイヤーに当たる)
- `update` は `trymove` を通じて `occupied` に `mover = this`(武器自身)を渡す。`ignore` は既存どおり `this.owner`

### 射撃によるアイテム破壊(新規・PRD F1)

既存の `game.onWeaponCollide` は、プレイヤーの武器が宝に当たると武器を消すだけで宝は残る。オリジナル準拠で、一部のアイテムを壊せるようにする。

- `TREASURE` の定義に `shootable: true` を追加する対象: `HEALTH` / `FOOD1` / `FOOD2` / `FOOD3` / `POISON` / `POTION`(食料・毒・ポーション)
- 対象外(既存どおり武器だけが消える): `KEY` / `GOLD`
- `onWeaponCollide` に分岐を追加する:

```javascript
else if (Coop.Collision.destroysTreasure(weapon, entity))   // weapon.type.player && entity.treasure && entity.type.shootable
  this.map.remove(entity);   // スコアは入らない。TREASURE_COLLECTED は発行しない
```

- エフェクトは既存の `FX.WEAPON_HIT` をそのまま使う(専用の効果音は追加しない)
- モンスターの武器(`weapon.type.monster`)はアイテムを壊さない

### ハイスコア(既存・変更、PRD F5)

- **判定**: 参加中の全プレイヤーのうち最大のスコアを既存のハイスコアと比べ、上回ったら更新する。記録する名前はそのプレイヤーのキャラクター名(既存と同じ)
- **保存のタイミング**: 既存どおり、レベル開始時(`onplay`)と終了時(`onfinish`)
- **保存する場所**: ローカルとホストのブラウザのみ。ゲストは保存しない(ゲストはシミュレーションをしないため)
- **ゲストの表示**: ゲストのスコアボードのハイスコア欄には、`game_start` で受け取ったホストのハイスコアを表示し、スナップショットのスコアがそれを上回ったら表示を更新する。ハイスコア更新音は、ホストの `sound` Cue で鳴らす(ゲストは自分では判定しない)
- **点滅表示**: 既存の `Scoreboard.onPlayerLeave`(`gauntlet.js:1464-1468`)は離脱のたびに `deactivateHighScore` を呼ぶ。これを、離脱後に参加中のプレイヤーが0人になったとき(ゲーム終了時)だけ呼ぶように変える

### Scoreboard(既存・拡張)

**責務**: 全プレイヤーの体力・スコア・鍵・ポーション、チーム残機、状態、残機増加通知の表示

**インターフェース(追加分)**:
```typescript
class Scoreboard {
  constructor(level, score, who, players: Player[]);         // players は game.team.players(全員の離脱の判定用)
  refreshPlayer(player: PlayerLike): void;                   // 既存(game.draw が参加中の全員分を呼ぶ)
  refreshSlots(players: Player[], mode: 'menu' | 'local' | 'online'): void; // 枠の状態(Coop.ScoreboardState.slotState)。変わった枠だけ DOM を更新
  refreshLives(lives: number): void;                         // #lives のアイコンを残機の数だけ表示(変わったときだけ)
  onExtraLife(lives: number): void;                          // EXTRA_LIFE の購読。「EXTRA LIFE!」を Coop.config.UI.NOTICE_FRAMES(2秒)表示
  update(): void;                                            // game.update(canUpdate のとき)から毎フレーム。通知の残りフレームを減らす
  clearNotice(): void;                                       // ゲーム終了時(onfinish)
}
```

- **判定と DOM の分離**: 枠の状態・クラス・文言と通知の表示時間は `Coop.ScoreboardState`(Node.js でテスト可)が決め、`Scoreboard` は DOM に反映するだけにする。枠の要素はスロット番号で引く(未参加のスロットには `type` がないため `PLAYERS[slot].dom`)
- **呼び出し**: `game.onstart` が `refreshSlots(players, 'local')` を呼び(最初のレベルの読み込み中は描画されないため、開始した時点で枠を切り替える)、以後は `game.draw` が毎フレーム `refreshSlots(players, 'local')` と `refreshLives(team.lives)` を呼ぶ(オンラインのときは `'online'`。ゲストは `PlayerViewAdapter` のプレイヤーとスナップショットの残機を渡す)。`PLAYER_JOIN` / `PLAYER_LEAVE` では、最後に渡された `mode` で `refreshSlots` を呼ぶ。`game.onfinish` / `game.onbacktolobby`(`leaveGame`)が全員の離脱の後に `refreshSlots(players, 'menu')` と `clearNotice()` を呼ぶ
- **表示の条件(CSS)**: `#lives` はゲーム中(starting / loading / playing / help / won / lost)に表示し、メニューでは `visibility: hidden` で隠す(高さは常に確保し、レベル移動で下の枠がずれないようにする)。`#notice` は loading と help の間は隠す(通知の残り時間が止まっているため、またヘルプの文と重ならないように)
- **観戦中の体力低下表示**: 観戦中は体力が0だが危険ではないため、体力低下の点滅(`weak`)をしない
- **フェーズ1の範囲**: `#notice`(「EXTRA LIFE!」)まで。`#overlay` と他の通知(参加・退出・通信不安定など)、「WAITING」の表示(`mode` に `'online'` を渡す)は段階3で接続済み、`#overlay` と参加・退出・通信不安定の通知は段階4。残機増加の効果音は専用の音源がないため付けない
- **段階4の実装(参加・退出の通知)**: `Scoreboard.showNotice(text)` で任意の文言を2秒表示する(「EXTRA LIFE!」も同じ経路)。`refreshNotice` は `textContent` で書く(表示名を HTML として解釈しない)

- **PlayerLike**: ゲストは `Player` を持たないため、`PlayerView` を `Player` と同じ読み取り用プロパティ・メソッド(`type`、`health`、`score`、`keys`、`potions`、`weak()` など)で包むアダプタ(`Coop.PlayerViewAdapter`)を作り、既存の `refreshPlayer` / `Render.player` に渡す。`Render.player` は発光の描画に `player.canvas` / `player.ctx` を使うため、アダプタはスロットごとに作業用のキャンバスを1つずつ持つ(ゲーム開始時に作り、使い回す)。アダプタは `document` に依存しないよう、キャンバスを作る関数をコンストラクタで受け取る(`gauntlet.js` は `Game.createCanvas` を渡し、テストでは偽物を渡す)
- `src/client/index.html` の4つのスコアボード枠(`#warrior` `#valkyrie` `#wizard` `#elf`)を使う
- **状態表示の要素**: 既存の `.press`(「PRESS N TO START」)は CSS で `#gauntlet.menu` のときしか表示されない(`gauntlet.css:84-85`)。また `.press b` には Scoreboard が点滅の Animator を結びつけている(`gauntlet.js:1415-1424`)。そのため `.press` は既存のまま(メニュー用)残し、各枠に状態表示用の新しい要素 `.status` を追加する
- **状態とクラス**: 枠のルート要素に、状態ごとのクラスを1つだけ付ける。値の表示(体力・スコアなど)は既存の `.player.active` の規則(`gauntlet.css:49-54`)で制御する

| 状態 | 枠のクラス | `.status` の文言 | 値の表示 |
|---|---|---|---|
| 未参加(メニュー) | なし | (非表示。既存の `.press` を表示) | 非表示 |
| 未参加(ローカルのゲーム中) | `join` | 「PRESS START」 | 非表示 |
| 未参加(オンラインのゲーム中) | `waiting` | 「WAITING」 | 非表示 |
| 参加中 | `active`(既存) | (非表示) | 表示 |
| 観戦中 | `active spectating` | 「SPECTATING」 | 体力(0)とスコアを表示。鍵・ポーションは隠す(固定の高さの枠に状態表示を収めるため。鍵は次のレベルでリセットされる) |

- CSS には `.status` の表示規則(`.join` / `.waiting` / `.spectating` のときだけ表示)を追加する
- 既存の `.multi`(「multiplayer coming soon」)は、index.html の4か所(L45、L57、L69、L81)と、CSS の `.multi` を含む全規則(`gauntlet.css:47`、`:86-89`)を削除する
- チーム残機の表示要素(`#lives`)を、スコアボード上部のレベル名の下に追加する(ゲーム中は常に表示。メニューでは非表示)。表示は既存のポーション画像(`images/potion.png` と同じ並べ方)にならい、新規画像 `images/life.png`(16×16)を1枚追加して残機数ぶん並べる
- 重ね表示(「ゲーム画面の重ね表示」)の要素 `#overlay` と `#notice` を index.html に追加する

### Render(既存・変更)

- `render.player()` を全プレイヤー分、スロット順に呼ぶ
- 無敵中のプレイヤーは 0.1秒周期で点滅描画する
- 観戦中・未参加のプレイヤーは描画しない(既存の dead 時スプライトも出さない)
- ゲスト用に `render.snapshot(ctx, frame, viewport, view)` を追加する:背景(背景専用 Map)→ 動かないエンティティ(ゲスト側の一覧)→ 動くエンティティ(EntityView)→ プレイヤー(PlayerViewAdapter を既存の `render.player` に渡す)→ ゲスト側で再生中の FX の順に描く
  - 実装: FX は `fx` Cue でゲストの背景専用 Map に `addFx` で足し(FX 以外のエンティティはない)、`drawGuest` で動くエンティティの後・プレイヤーの前に `render.entities` で描く。ゲストの `update` が `map.update` で進め、終わると既存の `FX_FINISHED` で外す

### Sounds(既存・変更)

- 既存の pub/sub 購読はそのまま(ホスト・ローカルで再生)
- `PLAYER_DEATH` で BGM を止めてゲームオーバー音を鳴らす既存処理(`gauntlet.js:1752`)は、`GAME_OVER` の購読に移す
- **`play` の分割**: 既存の `play(s)`(`gauntlet.js:1791`)は効果音と BGM(`playMenuMusic` / `playGameMusic`。`:1798-1808`)の両方から呼ばれる。これを次の2つに分ける
  - `playSfx(s)`: 効果音用。冒頭、ミュート判定の **前** で、ホストモードなら `s` の id を `SOUND` 番号表で引いて `sound` Cue を記録する(ホストがミュートでもゲストには音が届く)
  - `playMusic(s)`: BGM 用。`sound` Cue は記録しない
  - 既存の `on*` ハンドラ(`onPlayerFire` など)は `playSfx` を、`playMenuMusic` / `playGameMusic` は `playMusic` を呼ぶ
- **BGM の Cue**: `playGameMusic`(`level`)、`sounds.game.fade(3000)`(`fade`)、`stopAllMusic`(`stop`)、`playMenuMusic`(`menu`)の各操作で、ミュート判定の前に `music` Cue を記録する
- 最終レベルの勝利時に BGM を止める既存処理(`onPlayerExiting` の `this.sounds.game.stop()`、`gauntlet.js:1757`)は `stopAllMusic()` に置き換える(BGM の停止をすべて `stop` Cue に乗せ、ゲストの BGM も止める)
- ゲストの Sounds は pub/sub を購読せず、Cue だけで再生する。ゲストのミュート設定はゲスト自身のもの
- **段階4の実装**(`.steering/20261208-guest-effects/`):
  - `play` は分けず、効果音用の `playSfx(s)` を足した(BGM は既存の `play` のまま)。音声オブジェクトには読み込み後に `cueSound`(`SOUND` の番号)を付ける。別名(`fire` / `nuke`)は同じオブジェクトなので同じ番号になる
  - `music` Cue は `stopAllMusic` / `playGameMusic` の中ではなく、呼び出し元(`onStartLevel` の `level`、`onPlayerExiting` の `fade` / `stop`、`onGameOver` の `stop`)で `Sounds.music(action)` を呼んで記録する。ホストのミュートの切り替え(`toggleMusic`)でゲストの BGM が止まらないようにするため。`menu` は記録する場所がない(ロビーに戻った後の BGM は各自)
  - ゲストでは pub/sub のハンドラを `hostOnly` で包んで何もしない(ゲスト自身の `START_LEVEL` やスコアボードの `HIGH_SCORE` で二重に鳴らさない)。`onGameOver` もゲストでは何もしない(ホストの `stop` と `gameover` の Cue が `state: lost` の後に届く)
  - ゲストの `playCueSound` は、被弾の声(id に `pain` を含むもの)を、同じ id の前の音が鳴り終わるまで重ねない(ホストはプレイヤーごとに間引くが、ホストのミュート中は間引きが効かず毎回 Cue になるため)
  - `stale` の `sound` / `fx` は捨てる。`music` と `extraLife` は古くても適用する。範囲外の番号は無視する
  - オンラインのゲームを抜けたとき(`leaveGame`)は BGM を止める(部屋が閉じたときにレベルの曲が鳴り続けないように)

### HostSession(新規・フェーズ2)

**段階2の実装**(ロビーの部分。`src/client/js/coop/host-session.js`): ロビーの判定はセッションが持つ `Coop.Lobby.LobbyRoom` で行う(下のインターフェースの `onPeerJoined` / `onSelectCharacter` / `sendLobbyState` の代わりに、`onLobbyState(state)` で変化を `gauntlet.js` に知らせる)。
- `new HostSession({ url, WebSocket?, getHighScore, onLobbyState(state), onClosed(reason: 'idle' | 'connection_lost') })`
- `createRoom(name)` → `{ code }`(失敗は `code` と文言を持つエラー。接続は閉じる)、`state()`、`canStart()`、`selectCharacter(slot)`(ホスト自身。`{ ok, reason? }`)、`close()`(`leave_room`)
- ゲストの `select_character` は受けた順に判定し、本人に `select_result`、成功なら全ゲストに `lobby_state`。範囲外のスロット・種別の違うデータは無視する

**段階3の実装**(ゲームの部分):
- コールバックに `onInput(index, flags, seq)`(ゲーム中のゲストの INPUT。`gauntlet.js` が `InputManager.setRemote` に渡す)と `onPeerLeft(index)`(ゲーム中のゲストの退出)を追加
- `startGame(nlevel)` → 参加するメンバー `[{ index, slot }]`(全員が選んでいなければ・ゲーム中なら `null`)。全ゲストに `game_start {nlevel, highScore}` を送り、`lobby_state.started` を true にする。ゲーム中に入ったゲストは、段階3ではロビーで `GAME IN PROGRESS` を見て次のゲームを待った(段階4で途中参加に対応。下記)
- `net(getSource, tile)` → `HostNet`(ポート `game.net`。`docs/architecture.md`)。`getSource()` はスナップショットの元(tick・nlevel・viewport・lives・players・entities・ackSeq と、勝敗の演出中かを表す `slow`)を返す
- `endGame()`: `lobby_state.started` を false に戻す(ゲームの後、ホストが `backtolobby` したとき)
- レベルの待ち合わせ(`HostNet.onLevelLoaded`): `level_load` を送り、`startGame` の時点のゲストのうち部屋に残っている全員の `level_ready`(`nlevel` が一致するもの)か15秒(`config.NET.LEVEL_READY_TIMEOUT_MS`)を待つ
- INPUT はゲームに参加しているゲストからのものだけを受け付ける
- `sendGameStartTo` / `sendLobbyState` / `addCue` / `sendSnapshotIfDue` は個別のメソッドにせず、`HostNet` と `onLobbyState` で行う

**段階4の実装**(ゲーム中の途中参加。`.steering/20261208-mid-game-join/`):
- コールバックに `onGuestJoin(index, slot)`(途中参加のゲストが今のレベルを読み込んだ)を追加(退出の通知の名前は、`gauntlet.js` がスロット → 名前の表から引く)
- ゲーム中の `select_character` が成功したら、スロットを予約(`joiners`: ピア番号 → スロット)し、そのゲストにだけ `game_start`(今のレベル・ハイスコア)と今のレベルの `level_load` を送る。最初のレベルの読み込み中(`HostNet` がまだレベルを知らない)なら `level_load` は送らず、`waitLevelReady` の全員宛ての `level_load` を待たせる
- ゲーム中のメンバー・予約中のゲストの `select_character` は無視する(ゲーム中に選び直させない)
- 予約中のゲストの `level_ready` は、`nlevel` が今のレベルなら予約を解いて INPUT を受け付けるメンバーに加え、`onGuestJoin` を呼ぶ。違うレベルなら無視する(UC4 の「`level_load` を送り直す」の代わり。レベルが変わると `waitLevelReady` が全員宛てに新しい `level_load` を送るため、ゲストは読み込み直して再び `level_ready` を返す)。途中参加のゲストはレベルの待ち合わせ(`pending`)に入らない
- 予約は、そのゲストの退出・`endGame`・`close` で解く
- `HostNet.currentLevel()` → `{ nlevel, statics }`。`statics` は今のエンティティから作る(開いた扉・取った宝は含まない)。`SnapshotBuilder.currentStatics` を使う(`levelStatics` は前回値の表を作り直すため、ゲーム中に呼ぶと参加中のゲストへまだ送っていない変化が失われる)
- `gauntlet.js` の `onGuestJoin(index, slot)`: `Coop.Join.decide` が受け付けなら `joinPlayer(controller, slot)`、保留なら `pendingJoins` に入れて受け付けられる最初のフレームで参加させ、拒否(`lost` / `won`)なら何もしない(全員がロビーに戻る)。予約スロットは `online.joinSlots[peerIndex]` に持つ。保留中に退出したら `pendingJoins` から外す。参加済みのスロットには入れない
- 割り切り:
  - 予約に期限はない。`level_ready` を返さないゲスト(読み込みの失敗など)のスロットは、そのゲストが退出するまで塞がる(ゲストがタブを閉じれば解ける)
  - ゲームオーバー・クリアの演出中に選んだゲストも予約され、読み込みの後に参加は拒否されて、演出の後に全員とロビーへ戻る(演出は数秒)
  - 通知の欄は1つで、2秒以内に次の通知(参加・退出・EXTRA LIFE!)が来たら上書きする
  - 予約したスロットがすでに参加中なら(セッションが防ぐため起きない)、`joinPlayer` は警告を出して参加させない
- リモートのプレイヤーが `joinPlayer` したら `state: playing`(ゲストは `loading` で待っている)と `notice {joined}` の Cue を記録する。ゲーム中の退出では `notice {left}` を記録する。ホスト自身も同じ通知を表示する

**責務**:
- 中継サーバーとの接続、部屋の作成
- ゲストの参加・離脱をゲームの `joinPlayer` / `leavePlayer` に変換
- ゲストの入力を InputManager に登録
- スナップショットの生成(SnapshotBuilder)と送信、Cue の蓄積
- レベル読み込みの待ち合わせ(UC6)
- メンバー情報の配信: ゲストの参加・退出・キャラクター選択のたびに、ゲーム開始前・開始後を問わず `lobby_state` を全ゲストに送る

**インターフェース**:
```typescript
class HostSession {
  constructor(callbacks: {
    onPeerJoined(index: number, name: string): void;   // 部屋に接続した時点(キャラクター選択前)。joinPlayer はまだ呼ばない
    onPeerLeft(index: number): void;
    onSelectCharacter(index: number, slot: number): void;
    onLevelReady(index: number, nlevel: number): void;
    onClosed(reason: string): void;               // 中継サーバーとの接続が切れた
  });
  createRoom(name: string): Promise<{ code: string; url: string }>;
  sendLobbyState(state: LobbyState): void;
  startGame(nlevel: number, highScore: number): void;     // game_start を全員に送る
  sendGameStartTo(index: number, nlevel: number, highScore: number): void;  // 途中参加のゲストにだけ game_start を送る
  sendLevelLoad(nlevel: number, statics: StaticEntity[]): void;
  addCue(cue: Cue): void;
  sendSnapshotIfDue(frame: number): void;         // draw の後に毎回呼ぶ(送信条件は本書冒頭)
  net(): Net;                                     // ゲーム層に渡すポート game.net の実装(HostNet。docs/architecture.md)
  close(): void;                                  // 部屋を閉じる(全ゲストのゲーム終了)
}
```

### GuestSession(新規・フェーズ2)

**段階2の実装**(ロビーの部分。`src/client/js/coop/guest-session.js`):
- `new GuestSession({ url, WebSocket?, onLobbyState(state), onSelectResult({ ok, reason }), onClosed(reason) })`
- `joinRoom(code, name)` → `{ code, index }`(失敗は `code` と文言を持つエラー。接続は閉じる)、`lobbyState`(最後に受け取ったもの)、`selectCharacter(slot)`、`leave()`
- ホスト(from 0)以外からの `relay`、形の違う `lobby_state` は捨てる

**段階3の実装**(ゲームの部分):
- コールバックに `onGameStart(nlevel, highScore)`、`onLevelLoad(nlevel)`(静的エンティティの表はセッションが持つ)、`onCue(cue, stale)`(補間の描画時刻が達した Cue。`stale` は描画時刻より15フレーム以上古いもの)を追加。`now()`(補間の時計)を注入できる
- `sendLevelReady(nlevel)`、`sendInput(flags, force?)`(前回と同じなら送らない)、`interpolatedView(out)` → 描くものがあるか(`Coop.Interpolator`)、`statics()`(id → 見た目の表)
- SNAPSHOT は `level_load` を受けたレベルのものだけを使う(`statics` を表に即座に適用し、補間のバッファに入れる)。形の違う `game_start` / `level_load` は捨てる
- `GuestNet` は作らない: ゲストの `game.net` は `NullNet` のままで、`gauntlet.js` が `sendLevelReady` / `sendInput` / `interpolatedView` を直接呼ぶ

**責務**:
- 部屋への参加、キャラクター選択の送信
- 自分の入力の送信(変化があったときのみ)
- スナップショットの受信・補間(Interpolator)、Cue の処理
- レベル画像の読み込みと `level_ready` の返信

**インターフェース**:
```typescript
class GuestSession {
  constructor(callbacks: {
    onLobbyState(state: LobbyState): void;
    onGameStart(nlevel: number, highScore: number): void;
    onLevelLoad(nlevel: number, statics: StaticEntity[]): void;
    onCue(cue: Cue): void;
    onSelectResult(ok: boolean, reason?: string): void;
    onDisconnected(reason: 'host_left' | 'idle' | 'connection_lost'): void;
  });
  joinRoom(code: string, name: string): Promise<void>;
  selectCharacter(slot: number): void;
  sendInput(flags: number): void;                 // 変化したときだけ送る。seq を1増やす
  sendLevelReady(nlevel: number): void;
  interpolatedView(now: number): InterpolatedView | null;
  net(): Net;                                     // ゲーム層に渡すポート game.net の実装(GuestNet)
  leave(): void;
}
```

### Lobby(新規・フェーズ2)

**責務**: 部屋作成/参加画面、表示名入力、キャラクター選択、招待URLのコピー、開始ボタン(ホストのみ)。画面は「UI設計」を参照

**実装**(段階2):
- `Coop.Lobby`(`lobby.js`、純粋): `LobbyRoom`(ホストが持つ正。`addMember` / `removeMember` / `select(index, slot)` → `{ok}` / `{ok: false, reason: 'taken' | 'invalid'}` / `canStart` / `toState(highScore)`)、`isLobbyState`、`view(state, myIndex, cursor)`(画面の表示用データ)、`inviteUrl`、`roomFromSearch`、`codeError`、`MESSAGE`
- `Coop.LobbyView`(`lobby-view.js`、DOM): `showForm` / `formValues` / `setFormState` / `showLobby` / `flash` / `copy` / `showMessage` / `clear`。ボタンのクリックはコールバックで `gauntlet.js` に渡す
- 状態遷移・キー操作・セッションの生成は `gauntlet.js`(`submitOnlineForm` / `createSession` / `refreshLobby` / `selectCharacter` / `leaveOnline` など)。`Coop.LobbyView` とセッションは初回使用時に作る
- キャラクターの選び直しはできる(前に選んでいたものは空く)。選択を外す操作はない
- ホストが START(S キー)を押すと `HostSession.startGame` でゲームを始める(段階3)。`lobby_state.started` が true の間、ロビーの状態表示は `GAME IN PROGRESS` で、開始できない。ゲーム中に入ってまだキャラクターを選んでいないゲストには `SELECT A CHARACTER TO JOIN` と表示し、空いているキャラクターを選ぶと途中参加する(段階4)
- ゲームの後は、演出(フェード)が終わったところで全員がロビーに戻る(`backtolobby`。部屋・メンバー・選択は維持)

### RelayConnection(新規・フェーズ2)

**実装**: `src/client/js/coop/relay-connection.js`(`Coop.RelayConnection`)

**責務**: 中継サーバーとの WebSocket 接続。`open()`(10秒で `CONNECTION_FAILED`)、`request(message, okType)`(応答か `error` を待つ。`error` は `code` と `Protocol.ERROR_TEXT` の文言を持つエラーで reject)、`send` / `on(type)` / `onClose`(想定外の切断で1回だけ `'connection_lost'`)/ `close()`。10秒ごとに `ping`、最後の受信から30秒で切断扱い(`Coop.config.NET`)。WebSocket のコンストラクタとタイマーは注入できる

### RelayServer(新規・フェーズ2、Node.js)

**実装**: `src/server/`(`relay.js` / `settings.js` / `room-manager.js` / `message-router.js` / `rate-limiter.js`。構成は `docs/repository-structure.md`)

**責務**:
- 部屋の作成・参加・退出の管理
- ホスト⇔ゲスト間のメッセージ中継。中身(ペイロード)は解釈しないが、宛先と種別バイトだけは検査する(ゲストからはホスト宛の INPUT のみ通す)
- 死活確認(ping)、空室・切断の掃除

## ユースケース図

### UC1: ローカルで2人目が途中参加する(フェーズ1)

```mermaid
sequenceDiagram
    participant P2 as プレイヤー2
    participant Input as InputManager
    participant Game as game
    participant Map
    participant SB as Scoreboard

    P2->>Input: Fキーを押す(未割り当てのP2スキーム)
    Input->>Game: onJoinRequest({keyboard, P2})
    Game->>Game: canJoin() を確認、空きスロットを探す(Warrior→Valkyrie→Wizard→Elfの順)
    Game->>Map: findFreeSpot(操作可能なプレイヤーの重心)
    Map-->>Game: 空きマスの座標
    Game->>Game: player.join(type, controller) / occupy
    Game->>SB: PLAYER_JOIN イベント
    SB-->>P2: スロットがアクティブ表示になる
```

**フロー説明**:
1. 未割り当てのコントローラーで参加ボタン(キーボードP2: F、ゲームパッド: Start)が押される
2. `canJoin()` が偽なら保留する(条件は「game」節の表)。満員なら何もしない
3. 空いているキャラクターを Warrior → Valkyrie → Wizard → Elf の順に割り当てる
4. 操作可能なプレイヤーの重心付近の空きマスに出現する(体力は初期値、スコア0、鍵0、ポーション0。チーム残機は消費しない)
5. スコアボードにそのプレイヤーの情報が表示される

### UC2: プレイヤーが倒れて復活する(フェーズ1)

```mermaid
sequenceDiagram
    participant Player
    participant Rules as TeamRules
    participant Team
    participant SB as Scoreboard

    Player->>Player: hurt() で health が 0
    Player->>Rules: PLAYER_DEATH
    alt team.over または playing 以外
        Rules->>Rules: 何もしない
    else Team.lives > 0
        Rules->>Team: lives -= 1
        Rules->>Player: respawn(同じ場所) / invulnerableFrames = 120
        Rules->>SB: PLAYER_RESPAWN
    else Team.lives == 0
        Rules->>Player: spectate()
        Rules->>SB: PLAYER_SPECTATE
        Rules->>Rules: 参加中の全員が観戦中なら team.over = true、GAME_OVER
    end
```

- 復活時は鍵・ポーション・スコアを保持する

### UC3: 1人が出口に入り全員が次のレベルへ(フェーズ1)

```mermaid
sequenceDiagram
    participant P1 as 出口に入ったプレイヤー
    participant Rules as TeamRules
    participant Others as 他のプレイヤー
    participant Game as game

    P1->>P1: exit(): levelExiting を確認して true にする
    P1->>Game: PLAYER_EXITING
    Game->>P1: レベルクリアボーナス加算(+体力100 は exit 内の既存処理)
    Game->>Rules: onPlayerExiting
    Rules->>Others: frozen = true(操作不可・無敵)
    Note over P1: 出口アニメーション(約3秒)
    P1->>Game: PLAYER_EXIT
    Game->>Game: nextLevel()
    Game->>Rules: START_LEVEL
    Rules->>Others: 観戦中以外をスタート地点周辺に配置、frozen = false、levelExiting = false
```

**フロー説明**:
1. 最初に出口に触れたプレイヤーだけがボーナス(レベルクリアボーナスと、体力が初期値未満なら体力+100)を得る。`team.levelExiting` は `PLAYER_EXITING` の発行前に `true` になり、以降の出口接触は `Player.exit` の冒頭で無視される
2. 他のプレイヤーは操作不可・無敵になり、その場で待機する
3. 出口アニメーション完了後、次のレベルを読み込む。鍵は全員0に戻り、スコア・ポーションは持ち越す。`nextExtraLifeAt` もそのまま持ち越す
4. 観戦中のプレイヤーは次のレベルでも観戦のまま(`Player.onStartLevel` は `dead` を戻さない)
5. **最終レベル(Dungeon Ten)**: 既存どおり出口に触れた時点で `game.win()` を呼ぶ。同時に `TeamRules.onWin()` で `team.over = true` とし、全員を `frozen`(操作不可・無敵)にする。以後、死亡・復活・ゲームオーバーの判定は行わない
6. **出口アニメーション中に、そのプレイヤーが離脱した場合**(オンラインのみ): `TeamRules.onPlayerLeave` が `deps.completeExit` を呼び、アニメーション完了と同じ扱いで次のレベルへ進む

### UC4: オンラインで部屋を作り、友人が参加して開始する(フェーズ2)

```mermaid
sequenceDiagram
    participant Host as ホスト(ブラウザ)
    participant Relay as 中継サーバー
    participant Guest as ゲスト(ブラウザ)

    Host->>Relay: create_room {name, protocolVersion}
    Relay-->>Host: room_created {code, index: 0}
    Host->>Host: 招待URL表示(…/index.html?room=CODE)
    Note over Host,Guest: ホストが招待URLをボイスチャット等で共有
    Guest->>Relay: join_room {code, name, protocolVersion}
    Relay-->>Guest: room_joined {code, index}
    Relay->>Host: peer_joined {index, name}
    Host->>Relay: relay → lobby_state
    Relay->>Guest: lobby_state
    Guest->>Relay: relay → select_character {slot}
    Relay->>Host: select_character
    Host->>Host: 重複チェック
    Host->>Relay: relay → select_result {ok} / lobby_state(全員)
    Host->>Relay: relay → game_start {nlevel, highScore}
    Relay->>Guest: game_start
    Note over Host,Guest: UC6 のレベル読み込み待ち合わせ
    loop ボタンの状態が変わったとき
        Guest->>Relay: INPUT
        Relay->>Host: INPUT
    end
    loop 20Hz
        Host->>Relay: SNAPSHOT(宛先 = 全ゲスト)
        Relay->>Guest: SNAPSHOT
        Guest->>Guest: 補間して描画、Cue を処理
    end
```

**開始の条件**: 参加者全員(ホストを含む)がキャラクターを選んでいること。満たさない間、ホストの「開始」ボタンは無効になる

**開始レベル**: ホストのブラウザに保存されている前回の到達レベル(既存の `loadLevel()`、`gauntlet.js:553`)から始める。ローカルプレイと同じ。ゲームオーバー(`onlose`)とクリア(`onwin`)では Dungeon One(`nlevel = 8`、`DUNGEON_ONE`)に戻す(練習用レベルでのゲームオーバーは戻さない。練習を飛ばさないため)

**ゲーム開始後の途中参加(オンライン)**:
1. ゲストが招待URLを開き、表示名を入力して `join_room`
2. ホストは `lobby_state`(開始済みフラグ・空きキャラクター)を返し、ゲストは参加画面で空いているキャラクターを選ぶ(`select_character`)
3. ホストは `select_result {ok: true}` を返し、そのスロットを **予約** する(`lobby_state` の `slot` に反映し、他のゲストは選べない)。続けて、そのゲストにだけ `game_start {nlevel, highScore}`(現在のレベルとハイスコア)を送り、その後 `level_load`(現在のレベルと動かないエンティティの一覧)を送る。ゲストは通常の開始と同じく `lobby` → `starting`(`game_start`)→ `loading`(`level_load`)と遷移する(`load` は `starting` / `playing` からしか遷移できないため。`gauntlet.js:155`)
4. ゲストがレベル画像を読み込んで `level_ready` を返したら、ホストは `joinPlayer(slot, {kind:'remote', peerIndex})` を呼ぶ(参加の条件は「game」節の表に従う)。操作可能なプレイヤーの近くに初期体力・スコア0・鍵0・ポーション0で登場する(チーム残機は消費しない)

**途中参加の競合**:
- **同じスロットの取り合い**: ホストは `select_character` を受けた順に処理する。予約済み・参加中のスロットには `select_result {ok: false, reason: 'taken'}` を返す。予約は、そのゲストの退出、または `joinPlayer` の完了で解ける
- **参加処理中のレベル移動**: `level_ready` の `nlevel` が現在のレベルと違う場合は `joinPlayer` せず、現在のレベルの `level_load` を送り直す(ゲストは読み込み直して再び `level_ready` を返す)
- **基準位置**: 出現位置は「操作可能なプレイヤーの重心」の `findFreeSpot`。操作可能なプレイヤーが0人(全員が出口演出中・レベル移動待ちなど)のときは「game」節の表に従って保留し、次のレベル開始時の配置(A4)で他のプレイヤーと一緒に置く

**ゲーム終了後(オンライン)**:
- ゲームオーバー(`lost`)または最終レベルクリア(`won`)の演出が終わったら、ホストは全員の状態を `lobby` に戻し、`lobby_state` を送る
- 部屋・参加者・選択キャラクターは維持する。ホストが「開始」を押すと新しいゲーム(スコア0、チーム残機5)を始める

### UC5: 切断(フェーズ2)

- **ゲスト切断**: 中継サーバーがホストに `peer_left {index}` を通知 → ホストは `leavePlayer(slot)` → そのキャラクターはマップから消え(`unoccupy`)、スロットが空く。チーム残機は変化しない。InputManager はそのピアの入力を離した状態にする
  - 離脱者が出口アニメーション中なら、UC3 の 6 のとおり完了扱いにする
  - 離脱後、残りの参加者が全員観戦中ならゲームオーバーにする(TeamRules が判定)
  - 全員に `notice {left, slot}` の Cue を送る(「[name] left」を2秒表示)
- **ゲームが始まらない部屋の自動終了**: ゲームが一度も始まらないまま30分(`ROOM_IDLE_MINUTES`)たった部屋は、中継サーバーが閉じる。ホストと全ゲストに `room_closed {reason: 'idle'}` を送り、「The room has expired」を表示して OK でタイトルへ戻す
- **ホスト切断**: 中継サーバーが全ゲストに `room_closed {reason: 'host_left'}` を通知して部屋を破棄 → ゲストは「The host has left」を表示し、OKでタイトルへ
- **ホストが ESC で部屋を閉じる**: ホストが `leave_room` を送り、中継サーバーは全ゲストに `room_closed {reason: 'host_left'}` を通知する(ホスト切断と同じ扱い)

### UC6: レベル読み込みの待ち合わせ(フェーズ2)

```mermaid
sequenceDiagram
    participant Host as ホスト
    participant Guest as ゲスト(接続中の全員。0〜3人)

    Host->>Host: load(nlevel): 画像を読み込み、Map を生成
    Host->>Guest: level_load {nlevel, statics}
    Guest->>Guest: 画像を読み込み、背景専用 Map を生成
    Guest->>Host: level_ready {nlevel}
    Host->>Host: 接続中のゲスト全員の level_ready が揃う(または15秒経過)まで loading のまま待つ
    Host->>Host: play(map) → START_LEVEL
    Host->>Guest: SNAPSHOT(Cue: state=playing、music=level)
```

- ゲストが `loading` に入る契機は `level_load` の受信である(ホストは `loading` 中にスナップショットを送らないため、`state: loading` の Cue はない)

- 部屋に接続しているゲスト全員(0〜3人。0人なら待たずに開始)の `level_ready` が揃う、または15秒経過するまで loading のまま待つ。待っている間に切断したゲストは待つ対象から外す
- 15秒待っても揃わない場合は開始する。間に合わなかったゲストは、画像の読み込みが終わるまで読み込み中の表示を続ける
- ゲストは、自分が読み込んだレベルと `nlevel` が一致しないスナップショットを捨てる
- ホスト・ゲストとも、レベル開始時に次のレベルの画像を先読みする(待ち時間を短くする)(段階4で実装: `onplay` の `preloadNextLevel`。ローカルも同じ)
  - `loadLevelImage` は、読み込みが終わってから `level.source` を設定する(`Map` が画素を読むため)
  - 先読みの途中で次のレベルへ進んだら、同じ読み込みの完了を待つ
  - 読み込みに失敗したら、待っている読み込みがあれば1秒後にやり直す。先読みだけなら捨てる(次の読み込みで読み直す)
- ゲストは画像の読み込み中に `state: playing` の Cue を受けたら、読み込みが終わったところで `play` する

## 画面遷移図

```mermaid
stateDiagram-v2
    [*] --> booting
    booting --> menu: リソース読込完了(ready)

    menu --> starting: 1〜4キー / ゲームパッドStart(ローカル開始)
    menu --> joining: 「部屋を作る」(Hキー。host。名前を入力してから作成する)
    menu --> joining: 「部屋に参加」(Jキー)/ URLに ?room=CODE があれば onready の末尾で自動で(join)

    joining --> lobby: 作成・参加の成功(joined)
    joining --> menu: BACK / ESC(cancel。失敗は入力画面に表示し、直して再送できる)

    lobby --> starting: ホストが開始(全員キャラクター選択済み)
    lobby --> menu: 退出(ゲスト) / 部屋を閉じる(ホスト)
    lobby --> disconnected: ホスト退出(ゲスト)

    starting --> loading
    loading --> playing: 読込完了(ホストは接続中のゲスト全員の level_ready 待ち。0人なら待たない)
    playing --> help: ヘルプ表示
    help --> playing: 4秒後/キー
    playing --> loading: 誰かの出口アニメーション完了(次レベル)
    playing --> lost: 全員観戦中(ゲームオーバー。lose)
    playing --> won: 最終レベルの出口に触れる(win)
    playing --> lost: ESC→確認で終了(ローカル。quit。直後に finish で menu へ)
    playing --> menu: ESC→Y(オンライン。leave)
    playing --> disconnected: ホスト退出・接続断(ゲスト)
    lost --> menu: 演出終了(ローカル。finish)
    won --> menu: 演出終了(ローカル。finish)
    lost --> lobby: 演出終了(オンライン、部屋を維持。backtolobby)
    won --> lobby: 演出終了(オンライン、部屋を維持。backtolobby)
    disconnected --> menu: OK(dismiss)
```

- `lost` / `won` の「演出終了」(フェードとズームアウト)は `lose` / `win` で入ったときだけ起きる(`gauntlet.js:392-393`)。ローカルの `quit` は既存どおり `onquit` が即座に `finish` を呼び(`:407-409`)、演出なしでメニューに戻る

**state-machine のイベント追加**(`cfg.state.events` への差分):

state-machine.js は遷移先を「イベント × 遷移元」ごとに1つしか持てない(`src/client/js/game/vendor/state-machine.js:49-51`)。そのため、ローカルとオンラインで遷移先が違うものは別のイベントにする。

| イベント | from | to | 用途 |
|---|---|---|---|
| `host` | `menu` | `joining` | 部屋を作る(入力画面で名前を入れてから `create_room`。入力画面は参加と共通で、部屋コードの欄がない) |
| `join` | `menu` | `joining` | 部屋に参加する。招待URLで開いた場合は `onready` の末尾で自動で呼ぶ。`onmenu` の中で呼ぶと、入れ子の遷移の後に外側の `onenterstate` が画面のクラスを `menu` に戻してしまう(state-machine.js の `enterState` は `on<状態>` の後に `onenterstate` を呼ぶ)。`ready` は `booting` からのみのため、`booting` から直接 `joining` へは行かない |
| `joined` | `joining` | `lobby` | 部屋の作成・参加の成功 |
| `cancel` | `joining` / `lobby` | `menu` | 入力画面の BACK / ESC、ロビーからの退出(ホストは部屋を閉じる)。接続中に戻った場合、後から作成・参加できても、すぐに部屋を出る |
| `start` | `menu` / `lobby` | `starting` | 既存イベントの from に `lobby` を追加 |
| `quit` | `playing` | `lost` | 既存のまま(ローカルのみ) |
| `leave` | `loading` / `playing` / `help` / `lost` / `won` | `menu` | オンラインの ESC →Y(ホストは部屋を閉じる、ゲストは退出)。`onfinish` と同じ後始末をする |
| `finish` | `won` / `lost` | `menu` | 既存のまま(ローカルのみ) |
| `backtolobby` | `won` / `lost` | `lobby` | オンラインの演出終了後。`onfinish` と同じ後始末をし、部屋は維持する |
| `disconnect` | すべて(from 省略 = ワイルドカード) | `disconnected` | ゲストがホストを失った。ホスト・ゲストとも、部屋の期限切れ・接続断でも使う |
| `dismiss` | `disconnected` | `menu` | エラー表示を閉じる |

- 既存の状態(booting / menu / starting / loading / playing / help / lost / won)はそのまま使う
- `winlosefade` の終了時は、ローカルなら `finish`、オンラインなら `backtolobby` を呼ぶ
- **ゲストの状態**は、ホストから受け取る `game_start` / `level_load` と `state` / `help` Cue に従って遷移する(「Snapshot」節の表)。遷移できないイベント(順序の乱れ)は `fsm.can(event)` で確認して無視する。ゲストでは state-machine のエラー処理(`cfg.state.error`)を例外ではなくログ出力に差し替え、ゲームループを止めない
- **ESC の扱い**:
  - ローカル: 既存どおり `confirm('Quit Game?')` で確認してメニューへ
  - ホスト: `confirm()` はゲームループを止めて全員が固まるため使わない。ゲーム画面内に「Close the room? (Y/N)」を重ねて表示し、その間もゲームは進行する。Y で部屋を閉じてメニューへ(全ゲストは `disconnected`)
  - ゲスト: 同様に画面内で「Leave the game? (Y/N)」を表示し、Y で `leave_room` してメニューへ
- **help 状態**: ヘルプ表示中は既存どおりゲームが一時停止する(4秒で自動再開)。オンラインでは `help` Cue(停止)と `state: playing` Cue(再開)で全員が同時に停止・再開する
  - ローカル: 既存どおり ESC / Enter / Space(キーを離したとき)で再開できる(`gauntlet.js:262-264`)
  - オンライン(ホスト・ゲストとも): 既存の3つのキーバインドは無効にし、4秒の自動再開だけにする(1人のキー操作で全員を再開させない)。ESC は確認のオーバーレイを開く
- **段階4の実装**(`.steering/20261209-online-controls/`):
  - ESC(`starting` / `loading` / `playing` / `help` / `lost` / `won`)は `onEscape` で処理する。ローカルは既存どおり(`playing` で `quit`、`help` で再開)
  - オンラインでは確認(`online.confirm`)を開く。もう一度 ESC か N で閉じ、Y でセッションを閉じてから(`leaveOnline`。ホストは `close`、ゲストは `leave`)、新しいイベント `leaveroom`(→ `menu`)。順序が逆だと、メニューの BGM を流した後に `leaveGame` が BGM を止めてしまう
  - 確認はゲームの終わり(`leaveGame`)で閉じる
  - オンラインのヘルプは Enter / Space で再開しない(`resumeHelpByKey`)
  - ホストは `visibilitychange` で `HostSession.setHidden` を呼ぶ。ゲーム中だけ `host_visibility` を送り、途中参加のゲストにも非表示中なら送る
  - ゲストは表示に戻ったとき、通信不安定の時計を数え直す(戻った直後に「Connection is unstable」を出さない)
- **ホストのタブが背面になったとき**: ブラウザが描画ループを止めるため全員のゲームが止まる(PRD 前提)。ホストは `document.visibilitychange` を検知して `host_visibility {hidden}` を JSON で全ゲストに送る(スナップショットは止まっているため Cue ではなく JSON で送る)。ゲストは「The host's screen is hidden」を表示し、`hidden: false` を受けたら消す。ホストの画面には常時「Keep this tab in front and its window visible」を小さく表示する(ウィンドウが他のウィンドウに完全に隠れても、ブラウザが描画を止めることがある)

## API設計(中継サーバー、フェーズ2)

WebSocket エンドポイント: `wss://<relay-host>/ws`

制御メッセージはJSON、ゲーム中の `INPUT` / `SNAPSHOT` はバイナリで送る。バイナリのバイト配置は `docs/architecture.md` を参照。

### クライアント → サーバー

| type | 送信者 | ペイロード | 説明 |
|---|---|---|---|
| `create_room` | ホスト | `{ name, protocolVersion }` | 部屋を作成 |
| `join_room` | ゲスト | `{ code, name, protocolVersion }` | 部屋に参加。`code` はクライアントで大文字に変換してから送る |
| `relay` | ホスト | `{ to?: index, data }` | `to` 省略時は全ゲスト |
| `relay` | ゲスト | `{ data }` | 宛先は常にホスト(`to` は無視される) |
| `leave_room` | 全員 | `{}` | 退出(ホストなら部屋を閉じる) |
| `ping` | 全員 | `{ t }` | 死活確認・往復遅延の測定(10秒ごと) |

### サーバー → クライアント

| type | 宛先 | ペイロード |
|---|---|---|
| `room_created` | ホスト | `{ code, index: 0 }` |
| `room_joined` | ゲスト | `{ code, index }` |
| `peer_joined` | ホスト | `{ index, name }` |
| `peer_left` | ホスト | `{ index }` |
| `relay` | 宛先 | `{ from: index, data }` |
| `room_closed` | ゲスト(`idle` はホストにも) | `{ reason: 'host_left' \| 'idle' }` |
| `pong` | 送信者 | `{ t }`(受け取った値をそのまま返す) |
| `error` | 送信者 | `{ code, message }` |

### アプリケーションメッセージ(relay の data)

| 種別 | 方向 | 内容 |
|---|---|---|
| `lobby_state` | ホスト→ゲスト | `{ started, members: [{ index, name, slot }], highScore }`(slot は未選択なら null) |
| `select_character` | ゲスト→ホスト | `{ slot }` |
| `select_result` | ホスト→ゲスト | `{ ok, reason?: 'taken' }` |
| `game_start` | ホスト→ゲスト | `{ nlevel, highScore }`(ゲストは画面をゲームに切り替える。ゲーム開始時は全員へ、途中参加時はそのゲストだけへ) |
| `level_load` | ホスト→ゲスト | `{ nlevel, statics: StaticEntity[] }`(レベル開始時と途中参加時) |
| `level_ready` | ゲスト→ホスト | `{ nlevel }` |
| `host_visibility` | ホスト→ゲスト | `{ hidden }` |
| `perf_ping` / `perf_pong` | ゲスト→ホスト / ホスト→ゲスト | `{ t }`(`?perf=1` のときだけ。ホストは受け取った `t` をそのまま返す。ホストまでの往復遅延の測定用。`docs/architecture.md` の死活確認) |
| `INPUT` | ゲスト→ホスト | バイナリ(種別・ボタンの押下状態・seq) |
| `SNAPSHOT` | ホスト→ゲスト | バイナリ |

- ゲストは、`from` がホスト(0)でないメッセージを捨てる

**中継サーバーの細かな扱い**(実装で決めたもの):
- `leave_room` の後も WebSocket の接続は残る(同じ接続で別の部屋を作る・参加できる)。部屋が `room_closed` で閉じたときも同じ。ただし部屋に入らないまま10〜20秒たつと切断する(クライアントは `room_closed` を表示した後の切断を「Connection lost」として扱わない)
- 部屋が閉じた直後に届いた、その部屋宛ての `relay`・バイナリ(`room_closed` の前に送られていた INPUT など)は黙って捨てる。一度も部屋に入っていない接続からのものは `INVALID_MESSAGE`
- 違反(`INVALID_MESSAGE` / `RATE_LIMITED`)で切断するときは、相手の close を待たずにすぐ部屋から外す(ホストなら部屋を閉じる)
- 形式に合わない部屋コード(`0` / `O` を含むなど)は `ROOM_NOT_FOUND`。`ROOM_NOT_FOUND` / `ROOM_FULL` / `VERSION_MISMATCH` を部屋への参加の失敗として IP ごとに数える
- ホストの `relay` の `to` は 1〜3 の整数(省略で全ゲスト)。それ以外は `INVALID_MESSAGE`。宛先のゲストがすでに退出していたら捨てる(エラーにしない)
- 部屋は、ホストが最初の SNAPSHOT を送った時点で「ゲームが始まった」とみなし、`ROOM_IDLE_MINUTES` の対象から外す(中継サーバーは `relay` の中身を解釈しないため)。ゲストがいなくても SNAPSHOT を1回送れば対象から外れるが、IP ごとの部屋数の上限(`MAX_ROOMS_PER_IP`)で占有できる数は限られる
- ホストのバイナリは SNAPSHOT で長さ2バイト以上(中身は解釈しない)。ゲストのバイナリは INPUT で長さちょうど4バイト(宛先 + INPUT 3バイト)

### エラーコード

| code | 条件 | ユーザーへの表示 |
|---|---|---|
| `ROOM_NOT_FOUND` | 存在しない部屋コード | 「Room not found. Please check the code」 |
| `ROOM_FULL` | 4人参加済み | 「This room is full (4/4)」 |
| `ROOM_LIMIT` | 同時部屋数の上限(`MAX_ROOMS`)、または同じIPアドレスから作れる部屋数の上限(`MAX_ROOMS_PER_IP`)に達している | 「The server is busy. Please try again later」 |
| `VERSION_MISMATCH` | `protocolVersion` が部屋と異なる | 「The game version is different. Please reload the page」 |
| (エラーコードなし) | 接続数の上限(全体 `MAX_CONNECTIONS`、IP ごと `MAX_CONNECTIONS_PER_IP`)。WebSocket の接続時に HTTP 503 で拒否される | 「The server is busy. Please try again later」 |
| `INVALID_MESSAGE` | 形式不正・サイズ上限超過・許可されない宛先や種別 | (接続を切断。表示は「A communication error occurred」) |
| `RATE_LIMITED` | 送信レート上限超過、または同じIPアドレスからの部屋への参加の失敗が1分あたり20回を超えた | (接続を切断。表示は「A communication error occurred」) |

## アルゴリズム設計

### A1. 追跡対象の選択(最も近いプレイヤー)

**目的**: モンスターが最も近い操作可能なプレイヤーを狙う(PRD F1)

**計算ロジック**(`Coop.Targeting`):
- 距離は既存の nuke と同じチェビシェフ距離: `d = max(|px - mx|, |py - my|)`
- `nearestActive`: `active()` なプレイヤー(通常・無敵中)が対象。同距離の場合はスロット番号が小さい方。いなければ `null`
- `nearestVisible`: 参加中かつ観戦中でないプレイヤー(出口中・レベル移動待ちを含む)が対象。away 挙動の基準に使う

```javascript
function nearestActive(players, x, y) {
  let best = null, bestd = Infinity;
  for (let n = 0; n < players.length; n++) {
    const p = players[n];
    if (p.active()) {
      const d = Math.max(Math.abs(p.x - x), Math.abs(p.y - y));
      if (d < bestd) { bestd = d; best = p; }
    }
  }
  return best;
}
```

- 遠方スキップの後に計算するため、計算するのは画面付近のモンスターだけ。最大4人の線形探索で負荷は小さい

### A2. 共有カメラと画面外移動の制限

**目的**: 全員を同じ画面に収める(PRD F3)

**ステップ1: カメラ位置の計算**(`Camera.centroid` → `Viewport.center` → `Camera.clamp`)
- 対象: 参加中かつ観戦中でないプレイヤー(出口アニメーション中・レベル移動待ちを含む)
- 中心 = 対象プレイヤーの座標の平均(重心)。対象がいなければ直前の位置を維持
- **最後に有効だった重心**: Camera は、対象が1人以上いたときの重心を保持する。ゲームオーバー(全員観戦中)では対象がいないため、`lost` の間の `Viewport.update` は、この「最後に有効だった重心」を既存の `zoom(1/TILE, 中心, map)`(`gauntlet.js:1593-1597`)の中心として渡す。`lost` の間も `update` は続くため、ズームアウトはこの点を中心に進む
- ビューポート左上 = 中心 − 画面サイズ/2 を、既存の `Viewport.move` と同じ式でマップ端にクランプする

**ステップ2: 移動の制限**(`Camera.fitsAfterMove`)
- `Player.update` で `map.trymove` を試す方向ごとに、移動先の座標を使って重心とビューポートを計算し直し、**参加中かつ観戦中でない全員** の当たり判定(cbox)がそのビューポートに完全に収まるかを判定する
- 収まらない方向への移動は行わない。既存の `SLIDE_DIRECTIONS`(斜め入力時に収まる方向へ滑る)はそのまま働く
- 移動前の時点ですでに誰かが収まっていない場合(途中参加・ズーム直後など)は、「はみ出しの合計が増えない移動」を許可する(誰も動けなくなるのを防ぐ)
- 判定式は1つにまとまる: `overflow(移動後) <= overflow(移動前)`。はみ出しは、各対象の cbox について x・y それぞれ `max(0, 画面の左 − cbox の左) + max(0, cbox の右 − 画面の右)` の合計
- スロット順に動くため、後から動くプレイヤーは先に動いたプレイヤーの移動後の位置で判定する。フレームの最後の状態でも全員が収まる(移動前からはみ出していた救済中を除く。そのときもはみ出しは増えない)
- 出口アニメーション中・レベル移動待ちのプレイヤーは自分では動かないが、カメラの対象には含む

**ステップ3: 端の扱い**
- 2人が画面の両端にいる場合、互いに離れる方向へは移動できない。近づく方向・画面に沿う方向へは移動できる
- 3人以上でも、上の判定により「他のプレイヤーが動いたせいで、止まっている人が画面外に押し出される」ことはない
- 画面の大きさは既存どおり(`Viewport.size`:既定24タイル幅、マップの大きさに応じて18タイル以上で調整。勝敗時のズームアウトも既存どおり)

**計算量**: 1フレームあたり最大4人 × 3方向 × 4人分の判定。配列を生成しない実装にする

### A3. チーム残機と復活

**目的**: PRD F4 のチーム残機ルールを実装する

**前提**: 以下の判定はすべて `team.over === false` かつ `playing` 状態のときだけ行う

**ステップ1: 死亡時**(`PLAYER_DEATH`)
```
if team.lives > 0:
    team.lives -= 1
    player.respawn(player.x, player.y)    // 同じ場所。health = type.health、invulnerableFrames = 120。鍵・ポーションは保持
else:
    player.spectate()                      // map.unoccupy で当たり判定から外す(座標は保持)
    if 参加中の全員が観戦中:
        team.over = true
        publish(GAME_OVER)                 // game.lose()、BGM 停止・ゲームオーバー音
```

**ステップ2: スコア加算時**(`SCORE_CHANGED`。`Player.addscore` が加算のたびに発行する)
```
while player.score >= player.nextExtraLifeAt:
    player.nextExtraLifeAt += 10000
    if team.lives < 9:
        team.lives += 1
        publish(EXTRA_LIFE)                // 「EXTRA LIFE!」通知
```
- 上限(9)に達している間に閾値を越えた分は繰り越さない(取りこぼし)
- `nextExtraLifeAt` の初期値は 10000。途中参加者も 10000 から開始

**ステップ3: 観戦者の自動復活**(`TeamRules.update` で毎フレーム)
```
while team.lives > 0 and 観戦中のプレイヤーがいる and 操作可能なプレイヤーがいる:
    p = スロット番号が最小の観戦者
    team.lives -= 1
    pos = findFreeSpot(操作可能なプレイヤーの重心)
    p.respawn(pos.x, pos.y)
```
- 残機増加の通知と自動復活が同時に起きるため、観戦者がいる場合は残機表示が一瞬増えてすぐ減る(仕様どおり)
- レベル移動中(`levelExiting`)は自動復活しない(次のレベル開始後に行う)

**ステップ4: 体力の自動減少と無敵**
- 既存の `autohurt`(0.5秒ごとに1)は、`invulnerableFrames > 0` または `frozen` の間は行わない
- `invulnerableFrames` は `Player.update` の先頭で1ずつ減らす

### A4. 初期配置と空きマス探索

**目的**: 複数人がスタート地点や途中参加位置で重ならないようにする

- `findFreeSpot(x, y)`: 基準マスから、チェビシェフ距離 0, 1, 2, ... の順にマスを調べ、壁・エンティティ・他プレイヤーと重ならない最初のマスを返す。最大距離は `TEAM.SPAWN_SEARCH_RADIUS`(10タイル)
- 見つからなかった場合は基準位置を返す。重なって出現しても、`Map.occupied` の「すでに重なっている相手とは衝突しない」規則により、互いに離れる方向へ動ける
- レベル開始時: 観戦中でないプレイヤーをスロット順に `findFreeSpot(map.start)` で配置する

### A5. スナップショットの補間(ゲスト、フェーズ2)

- **時間軸**: 受信時刻ではなくスナップショットの `tick`(ホストのフレーム番号)を使う。ゲストは「最新に受信した tick − 6フレーム(100ms)」を描画時刻とし、受信間隔のゆらぎに応じて 6〜9フレーム(100〜150ms)の範囲で遅延を広げる。勝敗時のズームアウト中(10Hz。間隔6フレーム)は、前後2つのスナップショットで挟めるよう遅延を 9〜12フレーム(150〜200ms)にする(操作はできない場面のため、遅れは問題にならない)
- **受信したスナップショットの扱い**: 補間に使うもの・`statics` と Cue をいつ適用するかは `docs/architecture.md` の「ゲストの受信処理」に従う(古いスナップショットでも `statics` と `sound` / `fx` 以外の Cue は捨てない)
- **補間対象**: 描画時刻を挟む2つのスナップショット A, B について、同じ `id` かつ同じ `gen` のエンティティ、同じ `slot` のプレイヤー、ビューポート(`x`、`y`、`w`)を線形補間する
- **補間しない場合**(B の値をそのまま使う):
  - `id` が同じでも `gen` が違う(プールから別のモンスターとして再利用された)
  - 移動量が 96 ピクセルを超える(復活・途中参加・配置換え。自然な最大移動量は1スナップショットあたり約33ピクセル)
  - A にしかないものは描画しない。B にしかないものはそのまま描画する
- **レベルの切り替え**: `nlevel` が変わったら補間用のバッファを捨てる
- スプライト(sx, sy)は補間せず新しい方(B)の値を使う
- 2つの間が30フレームを超える場合も補間しない(B の値を使う)
- **実装**(`Coop.Interpolator`): 遅延は「基本6フレーム(受信間隔が6フレーム以上なら9)+ 直近20件の到着の揺らぎ(フレーム単位で四捨五入)の最大値(上限3)」。描画時刻は戻さず、最新を超えない。Cue は描画時刻がそのスナップショットの `tick` に達したときに渡し、リングバッファ(16件)から上書きされるものとレベルの切り替えで捨てるものは `stale` として渡す
- 250ms以上新しいスナップショットが届かない場合は最後の状態で静止させ、2秒届かなければ「Connection is unstable」を表示する(ホストのタブが非表示の通知を受けている間は表示しない)
  - 段階4の実装: `GuestSession.stalled()` は、最後のスナップショットから(まだなければ `level_load` から)2秒(`config.NET.UNSTABLE_MS`)以上たったとき真になる
  - 表示するのは `playing` / `help` の間だけ。`loading` ではホストが他のゲストの読み込みを待つ間(最大15秒)スナップショットを送らないため、表示しない
- 補間は使い回しのバッファで行い、フレームごとに配列・オブジェクトを生成しない

## UI設計

画面に出す短い表示は英語、エラーや確認のメッセージは日本語にする(PRD)。

### タイトルメニュー(既存を拡張)

```
┌──────────────────────────────────────┐
│            GAUNTLET(既存のロゴ)          │
│                                      │
│  PRESS 1-4 TO START (LOCAL)           │
│  PRESS H TO HOST AN ONLINE GAME       │
│  PRESS J TO JOIN AN ONLINE GAME       │
└──────────────────────────────────────┘
```

- 中継サーバーの接続先が設定されていない、または接続できない場合も、ローカルプレイは使える

### 参加画面(joining)

```
┌──────────────────────────────────────┐
│  JOIN GAME                            │
│  ROOM CODE: [K7MPQ2]                  │
│  NAME:      [ゆうこ      ] (最大12文字)   │
│                      [JOIN] [BACK]    │
└──────────────────────────────────────┘
```

- 招待URLから開いた場合は部屋コードが入力済み
- 部屋コードは入力時に大文字へ変換し、`^[2-9A-HJKMNP-Z]{6}$` に合わない場合は「The room code is 6 letters or digits」と表示する
- 表示名は前回の値(localStorage)を初期値にする
- 部屋を作る(H)ときも同じ画面を使い、部屋コードの欄を出さない(見出しは HOST AN ONLINE GAME、ボタンは [HOST])
- Enter で送信、ESC で戻る。送信中は「CONNECTING...」を表示し、二重に送らない。IME の変換の確定・取り消しの Enter / ESC は送信・戻るにしない
- 招待URLをクリップボードにコピーできない環境(http の LAN 配信など)では、URL の欄を選択して「PRESS CTRL+C (CMD+C) TO COPY THE URL」を表示する
- 作成・参加の失敗(接続できない・部屋が見つからない・満員・混雑・バージョン違い)は、この画面に理由を表示して留まる(直して再送できる)

### ロビー画面(lobby)

```
┌──────────────────────────────────────┐
│  ROOM: K7MPQ2   [COPY INVITE URL]     │
│                                      │
│  [WARRIOR ] けんた (HOST)             │
│  [VALKYRIE] ゆうこ                    │
│  [WIZARD  ] ---                       │
│  [ELF     ] ---                       │
│  NOT SELECTED: たかし                  │
│                                      │
│  ← → SELECT / ENTER CONFIRM           │
│                [START](ホストのみ)      │
└──────────────────────────────────────┘
```

- ホストもロビーでキャラクターを選ぶ
- 操作: ← → でキャラクターを選び、Enter で確定する。ESC でロビーを出る(ホストは部屋を閉じる)。ホストは S キーでも「START」を押せる
- 「START」は、参加者全員がキャラクターを選んでいるときだけ押せる(押せないときは「WAITING FOR PLAYERS」と表示)
- ゲーム開始後に参加したゲストには、同じ画面で空いているキャラクターだけを表示し、選んだら即座にゲームに入る
- 「COPY INVITE URL」を押したら「COPIED!」を2秒表示する

### ゲーム画面の重ね表示

| 表示 | 条件 | 文言 |
|---|---|---|
| 確認(ホスト) | ESC | 「Close the room? (Y/N)」 |
| 確認(ゲスト) | ESC | 「Leave the game? (Y/N)」 |
| 通信不安定 | スナップショットが2秒届かない | 「Connection is unstable」 |
| ホスト非表示 | `host_visibility {hidden: true}` | 「The host's screen is hidden」 |
| 退出通知 | `notice {left}` | 「[name] left」(2秒) |
| 参加通知 | `notice {joined}`(途中参加の `joinPlayer` 完了時) | 「[name] joined」(2秒) |
| 残機増加 | `EXTRA_LIFE` | 「EXTRA LIFE!」(画面中央、2秒) |
| ホストへの注意 | ホストのゲーム中は常時 | 「Keep this tab in front and its window visible」(画面端に小さく) |
| 切断(disconnected) | ホスト退出・接続断・部屋の自動終了 | 「The host has left」/「Connection lost」/「The room has expired」+ [OK] |

### スコアボード

既存の右側スコアボード(4枠)を使う。

| 項目 | 説明 | フォーマット |
|---|---|---|
| キャラクター名 | 枠の見出し(既存) | WARRIOR / VALKYRIE / WIZARD / ELF |
| 表示名 | オンライン時のみ | 最大12文字。`textContent` で表示 |
| 体力 | 既存 | 整数 |
| スコア | 既存 | 6桁ゼロ埋め |
| 鍵・ポーション | 既存 | アイコン個数 |
| 状態 | 新規(`.status`。「Scoreboard」節の表) | 未参加:「PRESS START」(ローカル)/「WAITING」(オンライン)、観戦中:「SPECTATING」 |
| チーム残機 | 新規(レベル名の下、`#lives`) | `images/life.png` × 残機数(最大9) |

- **段階4の実装(表示名)**:
  - 各枠の `.name` の下に `.who` を置き、`Scoreboard.refreshNames(names)` で `textContent` を書く。名前はスロット → 名前の表(`online.names`)から引く
  - 表示するのはオンライン(`#scoreboard.online`)の参加中・観戦中の枠だけ。オンラインでは枠の高さを 6.9em にする
  - ローカルとゲームの後は `refreshNames(null)` で消す
- **段階4の実装(重ね表示)**:
  - `#overlay`(画面の上寄りの帯)と `#hostwarn`(画面下端に小さく)を置き、`Coop.Overlay` の判定を `refreshOverlay` で毎フレーム反映する(変わったときだけ `textContent` を書く)

### カラーコーディング

既存の4キャラクターの色(`src/client/css/gauntlet.css` のスコアボード)をそのまま使う:
- Warrior: 赤 / Valkyrie: 青 / Wizard: 黄 / Elf: 緑

### 入力割り当て

| 入力元 | 移動 | 射撃 | ポーション(離したとき発動) | 参加 |
|---|---|---|---|---|
| キーボードP1 | 矢印キー | Space | Enter | (メニューで1〜4) |
| キーボードP2 | W/A/S/D | F | G | F |
| ゲームパッド(標準配置) | 左スティック / 十字キー(ボタン12-15) | A(ボタン0) | B(ボタン1) | Start(ボタン9) |

- ゲームパッドのスティックは不感帯 0.5
- オンラインのゲストは、自分のブラウザのキーボードP1またはゲームパッド1台で操作する
- キーボード P1 は、メニューの 1〜4 キーで開始したときだけ割り当てる(「game」節)

**`cfg.keys` に追加するキーバインド**(既存の `state` 指定の形式で追加する):

| 状態 | キー | 動作 |
|---|---|---|
| `menu` | H | 部屋を作る(`host`) |
| `menu` | J | 部屋に参加(`join`) |
| `lobby` | ← / → | キャラクターの選択を移動 |
| `lobby` | Enter | 選択を確定(`select_character`) |
| `lobby` | S | 開始(ホストのみ。条件を満たすときだけ) |
| `lobby` | ESC | 退出(`cancel`) |
| `playing` / `help` / `lost` / `won`(オンライン) | ESC | 確認のオーバーレイを開く |
| オーバーレイ表示中 | Y / N | Y: `leave`、N: オーバーレイを閉じる |
| `disconnected` | Enter | OK(`dismiss`) |

- 参加画面(joining)の部屋コード・表示名は `<input>` 要素で入力するため、`cfg.keys` ではなく DOM のイベントで扱う(入力中は `Game.Key` の処理を止める)

### 表示名

- 長さは書記素(見た目の1文字)で数え、最大12とする。`Intl.Segmenter` で分割して切り詰める
- 制御文字(Unicode の Cc)と書式制御文字(Cf。文字の向きを変える U+202E など)を取り除く
- 空のときは「Player N」(N = ピア番号 + 1。ホストは Player 1)
- 表示は常に `textContent` で行う

## パフォーマンス最適化

- **追跡対象の計算**: 遠方スキップ後のモンスターだけ、最大4人の線形探索
- **既存のGC削減方針の維持**: プール(pool)・使い回し配列(`_overlappingCells` 等)の方針を、新規コードでも守る(フレームごとに配列・オブジェクトを生成しない)
- **スナップショット**: 動くエンティティだけを毎回送り、動かないエンティティは変化分だけを送る。FX は Cue で送る。目標値と見積もりは `docs/architecture.md` を参照(ゲスト1人あたり平均500kbps以下)
- **ホストの上り**: ホストはスナップショットを宛先「全ゲスト」で1回だけ送り、中継サーバーが各ゲストに複製する。ホストの上りは1ゲスト分と同じ
- **入力送信**: ボタンの状態が変わったときだけ送る。WebSocket は TCP 上で動くため、メッセージは失われない(再送は不要)

## セキュリティ考慮事項

- **表示名のXSS**: 表示名は `textContent` で設定し、HTMLとして解釈しない。12書記素を超える分と制御文字・書式制御文字は除去する
- **部屋コードの推測**: 紛らわしい文字を除いた31文字から、偏りのない暗号学的乱数(`crypto.randomInt`)で6文字を選ぶ
- **中継サーバーの濫用**: 接続数・部屋数・メッセージサイズ・送信レートに上限を設ける(値は `docs/architecture.md`)
- **なりすまし**: ゲストのメッセージは中継サーバーが常にホスト宛にする。ゲストが送れるバイナリは INPUT だけ。ゲストは `from` がホストでないメッセージを捨てる
- **不正なメッセージ**: ホストはゲストからの入力をボタンのフラグとしてのみ解釈する。ゲストが送れるのは自分の入力・キャラクター選択・`level_ready` のみで、ゲーム状態を直接変更できない
- **通信の暗号化**: 本番は wss://(TLS)

## エラーハンドリング

### エラーの分類

| エラー種別 | 処理 | ユーザーへの表示 |
|-----------|------|-----------------|
| 中継サーバーに接続できない | 部屋作成/参加を中止し、入力画面に表示(BACK でメニューへ) | 「Cannot connect to the server. Please try again later」 |
| 部屋が見つからない | 参加を中止し、入力画面に表示 | 「Room not found. Please check the code」 |
| 部屋が満員 | 参加を中止し、入力画面に表示 | 「This room is full (4/4)」 |
| 部屋数の上限 | 部屋作成を中止し、入力画面に表示 | 「The server is busy. Please try again later」 |
| バージョン違い | 参加を中止し、入力画面に表示 | 「The game version is different. Please reload the page」 |
| 選択したキャラクターが使用中 | 選択を取り消す | 「That character is already taken」 |
| ゲストの切断 | ホストで leavePlayer。ゲームは続行 | ホスト・他ゲスト: 「[name] left」(2秒) |
| ホストの切断 | 部屋を破棄、ゲストはゲーム終了 | 「The host has left」→ OKでタイトルへ |
| スナップショット途絶(2秒以上) | 最後の状態で静止 | 「Connection is unstable」 |
| WebSocket の想定外の切断・ping の応答なし(30秒) | ゲスト: ホスト切断と同じ扱い / ホスト: 部屋を閉じる | 「Connection lost」 |
| レベル画像の読み込み失敗 | 既存どおり(読込中表示) | 既存の loading 表示 |
| ゲームパッドの切断 | そのコントローラーのプレイヤーは入力なし扱い(離脱はしない) | なし |

## テスト戦略

テストフレームワークは `docs/architecture.md` で定める(`node:test`)。既存コードには自動テストがないため、新規に追加するロジックを中心にテストする。

### ユニットテスト

- **TeamRules**:
  - 死亡時の残機消費/観戦、復活時に鍵・ポーションを保持すること
  - 残機増加(閾値・上限・繰り越しなし)
  - 全員観戦でゲームオーバー。`GAME_OVER` が1回だけ発行され、`team.over` 後や `playing` 以外では判定しないこと
  - 観戦者の自動復活順。レベル移動中は復活しないこと
  - 出口アニメーション中のプレイヤーの離脱で `completeExit` が呼ばれること
  - 離脱後に残りが全員観戦中ならゲームオーバー
  - 最終レベルのクリア後(`onWin`)に死亡しても何も起きないこと
  - レベル開始時に観戦者が観戦のままであること
- **出口**: 2人が同じフレームに出口に触れても `PLAYER_EXITING` が1回だけ発行されること(Player.exit の判定を純粋関数に切り出してテスト)
- **Targeting**: 距離計算、同距離のタイブレーク、対象なし(`nearestActive` が null、`nearestVisible` で away の基準)
- **Camera**: 重心とクランプ、`fitsAfterMove` の境界。3〜4人の偏った配置で止まっている人が押し出されないこと。移動前からはみ出しているときの救済
- **findFreeSpot**: 探索順と上限、見つからない場合
- **InputState**: nuke が離したときに1回だけ発動すること、`reset()`(blur)ではポーションを押していても発動しないこと、`playing` 復帰の最初のフレームで発動しないこと、キーボード2スキームの分離、ゲームパッドの不感帯
- **衝突の除外条件**(`Coop.Collision.skipPlayer(mover, ignore, target)`): プレイヤーの武器(`mover` = 武器、`ignore` = 撃った本人)が全プレイヤーをすり抜けること、モンスターの武器は当たること。観戦者・未参加・出口中は判定対象外。重なっている相手からは離れられること(cbox どうしで判定)。`mover` 省略時に `ignore` と同じ扱いになること
- **Map.unoccupy**(gauntlet.js のため手動確認、または `Map` のセル操作を切り出してテスト): 観戦 → 同じ座標で復活したプレイヤーにモンスターが衝突すること。2回呼んでも他のエンティティがセルから消えないこと
- **ゲームの判定表**: `canJoin()` の表(状態ごとの受付・保留・拒否)、射撃によるアイテム破壊(`shootable` の宝だけが壊れ、モンスターの武器では壊れない)、無敵中・レベル移動待ちのプレイヤーに触れたモンスターが `selfharm` を受けないこと。いずれも判定部分を `Coop` の純粋関数に切り出してテストする
- **状態遷移**: `cfg.state.events` の定義を state-machine.js に読み込み、追加したイベントがすべての想定経路で遷移でき(`leave` / `backtolobby` / `disconnect` を含む)、`booting` から `join` できないことを確認する(state-machine.js は `this` を `window` として受け取って `StateMachine` を登録するだけなので、Node.js の `vm` で用意したオブジェクトに読み込める)
- **Cue の上限**: 255件を超えたとき、`sound` の統合 → `fx` の破棄 → `sound` の破棄の順に減らし、`state` などは次回へ繰り越すこと
- **静的エンティティの変化検出**: 金貨のアニメーションだけでは変化として送られないこと、削除・追加が `active` の変化として検出されること
- **Protocol**: スナップショット・INPUT のエンコード/デコード(往復で一致)、エンティティ上限と優先順位、Cue の繰り越しと重複排除
- **Interpolator**: `gen` が変わったとき・移動量が閾値を超えたときに補間しないこと、`nlevel` 変更でバッファを捨てること
- **表示名**: 書記素での切り詰め、制御文字・書式制御文字の除去、空のときの既定名
- **中継サーバー**: 部屋作成・参加・満員・部屋数上限・バージョン違い・ホスト退出時の破棄・サイズ/レート上限・ゲストの宛先の強制

### 統合テスト

- 中継サーバーを起動し、テスト用クライアント2〜4つで部屋作成→参加→relay→切断の一連の流れ
- ゲストからの SNAPSHOT 種別の送信・他ゲスト宛の送信が拒否されること
- ホストのシミュレーション数フレーム分のスナップショットを生成し、ゲスト側の補間結果を検証

### E2Eテスト(手動)

- ローカル: キーボード2人+ゲームパッド2台で4人プレイし、途中参加・死亡→復活・観戦→自動復活・出口での全員移動・ゲームオーバーを確認
- 1人プレイの回帰: 既存と同じ操作感であること(ポーションはEnterを離したときに発動)
- 射撃によるアイテム破壊: 食料・毒・ポーションは壊れ、鍵・金貨は壊れないこと。モンスターの射撃では壊れないこと
- オンライン: 異なるPC/ブラウザ4台で、部屋作成→招待URLで参加→キャラクター選択→開始→プレイ
- 切断: ゲストのタブを閉じる(出口アニメーション中も含む)/ホストのタブを閉じる/ホストのタブを背面にする

### PRD の機能要件との対応

| PRD | 本書の主な節 |
|---|---|
| F1 マルチプレイヤー基盤 | データモデル(Player・Team)、Map(衝突の除外・`unoccupy`)、Monster、A1、射撃によるアイテム破壊、モンスターの数を人数で変えない(Player の制約) |
| F2 ローカル複数人プレイ | InputManager、game(`canJoin`・開始時の参加)、UC1、入力割り当て |
| F3 共有カメラ | Camera と Viewport、A2 |
| F4 協力プレイ用ルール(出口・チーム残機・復活) | Player の状態表、TeamRules、UC2、UC3、A3、A4 |
| F5 マルチプレイ用UI | Scoreboard、ハイスコア、UI設計 |
| F6 オンライン協力プレイ | システム構成、Snapshot、HostSession / GuestSession、API設計、A5、UC5、UC6 |
| F7 ロビー | UC4、画面遷移図、ロビー画面、エラーハンドリング |

### KPI の測定手順(PRD の成功指標との対応)

| KPI(PRD) | 測定手順 | 記録 |
|---|---|---|
| オンライン4人の完走率 | 4人で30分プレイを5セッション行い、中断(PRD の定義)の有無を記録する | 5回中4回以上で達成 |
| 参加までの時間 | 初参加者3人以上に招待URLを送り、リソースの読み込みが終わって参加画面が表示されてから、ロビーに表示されるまでをストップウォッチで測る。読み込み時間(URLを開いてから参加画面まで)は別に記録する | 平均60秒以内(読み込み時間を除く) |
| フレームレート | `?perf=1` 有効時、Dungeon Five 以降のレベルで4人プレイ中、ホスト・ゲストそれぞれで1秒ごとの描画回数を1分間記録する(測定方法は `docs/architecture.md`)。測定したPCごとに CPU・メモリ・OS・ブラウザとそのバージョン・画面のリフレッシュレートを記録する | 平均55以上 |
| ゲームバランス | 下記の手順 | 到達レベルの平均が Dungeon Three 以上 |
| 操作の遅れ(体感) | 下記の手順 | 150ms: 5人中4人以上が「気にならない」。250ms: 5人中4人以上が「遅れは感じるが遊び続けられる」以上(PRD F6) |
| 入力反映の遅延(計測) | `docs/architecture.md` の測定方法(INPUT の seq と ackSeq) | p95 が往復遅延 + 200ms 以内(最大値は記録のみ) |
| 再プレイ意向 | テストプレイ参加者8人以上に、プレイ後「このゲームをまた遊びたいですか」(はい / いいえ の二択)を聞く | 「はい」が75%以上 |

**操作の遅れ(体感)の測定手順**:
1. 中継サーバーを `LATENCY_MS` 付きで起動する。`LATENCY_MS` は片道の遅延なので、目標の往復遅延の半分から、測定前の実際の往復遅延(`?perf=1` の `perf_ping` の中央値)の半分を引いた値にする(例: 実測の往復遅延が20msで、往復150msを再現するなら `LATENCY_MS=65`。250msなら `LATENCY_MS=115`)
2. 再現後の往復遅延を `perf_ping` で確認し、目標から ±10ms 以内であることを記録する
3. 各条件(150ms / 250ms)で、5人以上がそれぞれゲストとして10分以上プレイする(ホストは同じ部屋の別の人)
4. プレイ直後に「操作の遅れについて、最も近いものを選んでください」を聞く。選択肢: 「気にならない」/「遅れは感じるが遊び続けられる」/「遅れが気になって遊びにくい」/「遊べない」
5. 測定環境(回線の種類、PC、ブラウザ)を記録する

**ゲームバランスの測定手順**:
1. 各プレイの前に、開発者ツールで `localStorage['gauntlet.nlevel'] = 8`(Dungeon One)にする。新しいゲームは保存されたレベルから始まり(`gauntlet.js:367`)、`onplay` ごとに保存され(`:385`)、ゲームオーバー・クリア時は8に戻る(`onlose` / `onwin`)ため、前回のプレイの到達レベルを引き継がないようにする
2. `?balance=1` を付けて開く(新規のデバッグフラグ。既存の `DEBUG` に `BALANCE: Game.qsBool("balance")` を追加。`Game.qsBool` は `名前=値` の形しか読まないため、`=1` が必要。一覧は `docs/architecture.md` の「デバッグフラグ」)。`?level=` は1人用の自動開始のため使わない
3. メニューで 1 キーを押して1人目を開始し、残りの3人は P2 キーボードの F とゲームパッドの Start で途中参加する(Dungeon One の開始直後)
4. `?balance=1` 有効時、次の時点で1行ずつコンソールに出力する: レベル開始(レベル番号・チーム残機・各プレイヤーのスコア)、プレイヤーの死亡(スロット・残機)、残機増加(残機)、自動復活(スロット・残機)、ゲームオーバー(レベル番号)
5. 3回プレイし、ログを保存して到達レベルとチーム残機の推移を集計する
