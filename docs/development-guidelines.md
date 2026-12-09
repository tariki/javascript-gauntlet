# 開発ガイドライン (Development Guidelines)

本書は `docs/architecture.md` と `docs/repository-structure.md` を前提に、コードの書き方と開発の進め方を定める。

## 基本方針

1. **既存コードはそのスタイルのまま、新規コードは新しいスタイルで**: `src/client/js/gauntlet.js` などの既存ファイルを直すときは周囲の書き方に合わせる。`src/client/js/coop/` や `src/server/` の新規ファイルは本書の「新規コードの規約」に従う
2. **ロジックは純粋関数に切り出してテストする**: ルールや計算は `src/client/js/coop/` に置き、Node.js でテストできるようにする(`src/client/js/gauntlet.js` にはテストを書かない)
3. **1人プレイを壊さない**: すべての変更で「1人プレイが既存どおり動く」ことを確認する
4. **フレームごとにゴミを作らない**: 毎フレーム実行されるコードで配列・オブジェクトを新規作成しない(既存の GC 削減方針)

## コーディング規約

### 既存コード(src/client/js/gauntlet.js, src/client/js/game/)を変更するとき

既存のスタイルに合わせる。新しいスタイルを混ぜない。

```javascript
// ✅ 良い例: 既存と同じ Class.create・プロパティ整列・function 式
var TeamHud = Class.create({

  initialize: function(dom) {
    this.dom   = dom;
    this.lives = null;
  },

  refresh: function(lives) {
    if (lives != this.lives)
      this.dom.update(to.string(this.lives = lives));
  }

});

// ❌ 悪い例: 既存ファイルの中に class 構文やアロー関数を混ぜる
class TeamHud {
  refresh(lives) { [lives].forEach((n) => this.dom.update(n)); }
}
```

- インデント2スペース、`=` や `:` の縦位置揃え、1行の `if` で波括弧を省略する書き方など、周囲のコードに合わせる
- 新しいルール・計算を `src/client/js/gauntlet.js` に直接書かない。`Coop.*` を呼ぶ形にする

```javascript
// ✅ 良い例: ルールは Coop.TeamRules に置き、gauntlet.js からは呼ぶだけ
onPlayerDeath: function(player) { this.rules.onPlayerDeath(player); },

// ❌ 悪い例: gauntlet.js にルールを直接書く
onPlayerDeath: function(player) {
  if (this.team.lives > 0) { this.team.lives--; player.respawn(player.x, player.y); }
  else { ... }
},
```

### 新規コードの規約(src/client/js/coop/, src/server/, scripts/, tests/)

#### 言語機能

- ES2017 まで(`class`、`const` / `let`、アロー関数、テンプレート文字列、`async` / `await`)。ES2018 以降の構文(オブジェクトのスプレッド、`?.`、クラスフィールドなど)は使わない(ESLint の `ecmaVersion: 2017` で検出される)
- ES Modules(`import` / `export`)は使わない
- ファイル先頭(またはクロージャ内)で `'use strict';`
- `var` は使わない。再代入しない変数は `const`

#### モジュール形式

置き場所によって書き方が異なる。詳細と雛形は `docs/architecture.md` の「モジュール形式」。

| 置き場所 | 形式 | 依存の読み込み | 公開のしかた |
|---|---|---|---|
| `src/client/js/coop/` | 即時関数で包む UMD 風の形式(ブラウザと Node.js の両方で読める) | Node.js では `require`、ブラウザでは `root.Coop.*` | Node.js では `module.exports`、ブラウザでは `Coop.<公開名>` に登録 |
| `src/server/` / `scripts/` / `tests/` | CommonJS | `require` | `module.exports` |

- `js/coop/` のファイルの公開名は `docs/repository-structure.md` の公開名の表に従う
- `js/coop/` から `require` してよいのは `config.js` / `protocol.js` だけ。それ以外はコンストラクタか引数で受け取る(「依存の受け取り方」)

#### 命名規則

```javascript
// ✅ 良い例
const EXTRA_LIFE_SCORE = 10000;            // モジュールの定数
function nearestActive(players, x, y) { }
class TeamRules { }
const TEAM = { INITIAL_LIVES: 5, MAX_LIVES: 9 };
const isSpectating = player.spectating;

// ❌ 悪い例
const s = 10000;
function find(arr, a, b) { }
```

| 対象 | 規則 | 例 |
|---|---|---|
| 変数・関数 | camelCase。関数は動詞で始める | `teamLives`, `findFreeSpot()` |
| クラス | PascalCase、名詞 | `TeamRules`, `RoomManager` |
| モジュールの定数・定数オブジェクト・列挙 | UPPER_SNAKE_CASE(既存の `PLAYER` `EVENT` に合わせる) | `TEAM.MAX_LIVES`, `MSG.SNAPSHOT`, `EXTRA_LIFE_SCORE` |
| 関数内の定数(`const` で宣言した計算結果など) | camelCase(`const` でも定数扱いにしない) | `const nearest = ...` |
| 公開名の例外 | 設定オブジェクトそのものは小文字の `Coop.config`(中身は `Coop.config.TEAM` など UPPER_SNAKE_CASE)。中継サーバーの接続先は `Coop.RELAY_URL` | `docs/repository-structure.md` の「公開名」 |
| 通信メッセージの種別名・JSON のキー | snake_case(機能設計書の API 定義に合わせる) | `create_room`, `level_load`, `perf_ping` |
| Boolean | `is` / `has` / `can` / `should` で始める(既存のプロパティ名 `dead` `exiting` 等はそのまま使う) | `isFull`, `hasSpectators` |
| ファイル | kebab-case | `team-rules.js` |
| 単位を持つ値 | 単位を名前に含める | `invulnerableFrames`, `timeoutMs`, `sizeBytes` |

#### フォーマット

- インデント: 2スペース
- 行の長さ: 最大100文字
- セミコロン: 付ける
- 文字列: シングルクォート

**検査の分担**:

| 内容 | 検査のしかた |
|---|---|
| 推奨ルール(未使用変数・未定義の参照など)、`no-var`、`prefer-const`、`eqeqeq`(`== null` は許可)、ES2018 以降の構文 | ESLint(`npm run lint`)。設定は `docs/architecture.md` の `eslint.config.js` |
| インデント・行の長さ・セミコロン・クォート | レビューで確認する(ESLint 9 では書式のルールが本体から外れたため、ESLint では検査しない。整形ツールは導入しない) |

- ESLint の指摘はすべて解消してからコミットする
- 既存コード(`gauntlet.js`、`js/game/`)は ESLint の対象外(`ignores`)。既存の `==` などはそのままにする

#### コメント規約

公開するクラス・関数には JSDoc で型と意味を書く(TypeScript を使わない代わりに、型情報をここで残す):

```javascript
/**
 * プレイヤーが倒れたときの処理。チーム残機があれば消費してその場で復活させ、
 * なければ観戦状態にする。参加中の全員が観戦中になったらゲームオーバーにする。
 * 結果は戻り値ではなくイベント(PLAYER_RESPAWN / PLAYER_SPECTATE / GAME_OVER)で通知する。
 *
 * @param {Player} player - 倒れたプレイヤー(health === 0)
 * @returns {void}
 */
onPlayerDeath(player) { ... }
```

インラインコメントは「なぜ」を書く:

```javascript
// ✅ 良い例: 理由を説明
// 上限9の間に越えた閾値は、残機を増やさず閾値だけ進める(PRD F4: 残機を溜めすぎない)
player.nextExtraLifeAt += TEAM.EXTRA_LIFE_SCORE;

// ❌ 悪い例: コードを読めば分かることを書く
// nextExtraLifeAt に 10000 を足す
player.nextExtraLifeAt += TEAM.EXTRA_LIFE_SCORE;
```

- PRD・機能設計書の項目に対応する処理には、`PRD F4` や `機能設計 A3` のように出典を書いてよい

#### 依存の受け取り方(テスト容易性)

ロジック層のモジュールは、グローバルや他モジュールを直接参照せず、引数かコンストラクタで受け取る:

```javascript
// ✅ 良い例: 依存を注入する(テストでは偽物を渡せる)
class TeamRules {
  /**
   * @param {Team} team
   * @param {{ findFreeSpot: Function, isPlaying: Function, publish: Function, completeExit: Function }} deps
   */
  constructor(team, deps) {
    this.team = team;
    this.deps = deps;   // 機能設計書「TeamRules」のコンストラクタと同じ形
  }
}

// ❌ 悪い例: ゲームのグローバルを直接触る(Node.js でテストできない)
class TeamRules {
  onPlayerDeath(player) {
    if (allSpectating) game.lose();
  }
}
```

### パフォーマンス規約(ゲームループ内のコード)

毎フレーム呼ばれる処理(update / draw / スナップショット生成 / 補間)では:

```javascript
// ✅ 良い例: 結果用の配列をモジュール内で1つ確保して使い回す
const activeBuffer = [];
function activePlayers(players) {
  activeBuffer.length = 0;
  for (let n = 0; n < players.length; n++)
    if (players[n].joined && players[n].active()) activeBuffer.push(players[n]);
  return activeBuffer;   // 呼び出し側は即座に使い、参照を保持しない
}

// ❌ 悪い例: 毎フレーム新しい配列とクロージャを作る
const active = players.filter((p) => p.joined && p.active());
```

- `filter` / `map` / スプレッド構文 / オブジェクトリテラルの生成をフレーム処理内で避ける(ロビーや初期化など、フレーム外の処理では使ってよい)
- スナップショットのエンコードは事前に確保した `ArrayBuffer` に書き込む

### エラーハンドリング

**原則**:
- **ゲームループ内では例外を投げない**: 想定内の異常(対象プレイヤーがいない等)は戻り値(`null` 等)で表す。ゲームループで例外が起きると全員のゲームが止まるため
- **通信まわりの異常はユーザーに伝える**: `docs/functional-design.md` のエラー表に従い、定型メッセージを表示する。生のエラー内容は `console.error` にのみ出す
- **中継サーバーは不正な入力で落ちない**: 検証に失敗したら `error` を返すか切断し、プロセスは継続する
- **エラーを握りつぶさない**: `catch` したら必ずログを出すか、上位に伝える

```javascript
// エラーコードの定義(protocol.js)
const ERROR = {
  ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
  ROOM_FULL: 'ROOM_FULL',
  ROOM_LIMIT: 'ROOM_LIMIT',
  VERSION_MISMATCH: 'VERSION_MISMATCH',
  INVALID_MESSAGE: 'INVALID_MESSAGE',
  RATE_LIMITED: 'RATE_LIMITED',
};

// 中継サーバー: 検証失敗時
function handleText(peer, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch (err) {
    console.warn(`invalid JSON from peer ${peer.index}: ${err.message}`);
    return closeWithError(peer, ERROR.INVALID_MESSAGE);   // 内部情報は返さない
  }
  ...
}

// クライアント: ユーザー向け表示はコードから定型文に変換する
const MESSAGES = {
  ROOM_NOT_FOUND: 'Room not found. Please check the code',
  ROOM_FULL: 'This room is full (4/4)',
  ROOM_LIMIT: 'The server is busy. Please try again later',
  VERSION_MISMATCH: 'The game version is different. Please reload the page',
  INVALID_MESSAGE: 'A communication error occurred',
  RATE_LIMITED: 'A communication error occurred',
};
```

- 表示文言の正は `docs/functional-design.md` のエラー表。上の例と食い違ったらエラー表に合わせる
- 接続数の上限による拒否(HTTP 503)はエラーコードを持たない。WebSocket が開く前に閉じた場合は `ROOM_LIMIT` と同じ「サーバーが混み合っています。…」を表示する
- 一覧にないコードを受け取ったら「A communication error occurred」を表示し、コードは `console.error` に出す

### セキュリティ規約

- 他人が入力した文字列(表示名など)は `textContent` / `update()` にエスケープ済みの文字列として渡す。`innerHTML` に連結しない
- 受信したメッセージは必ず型と範囲を検証してから使う(slot は 0〜3、文字列は長さ上限など)
- 秘密情報(トークン等)をコードやリポジトリに置かない。中継サーバーの設定は環境変数

## Git運用ルール

### ブランチ戦略

個人〜少人数の開発のため、Git Flow ではなく簡略化した運用とする。

- `master`: 常に遊べる状態。直接コミットしない
- `feature/[機能名]`: 新機能(例: `feature/multiplayer-foundation`)
- `fix/[修正内容]`: バグ修正(例: `fix/exit-double-bonus`)
- `refactor/[対象]` / `docs/[対象]` / `chore/[対象]`: それぞれの種類の変更

```
master
  ├─ feature/multiplayer-foundation   (フェーズ1)
  ├─ feature/local-input
  └─ feature/online-relay             (フェーズ2)
```

- ブランチは `.steering/` の作業単位と対応させる(1ステアリング = 1ブランチ = 1PR を基本とする)
- master へは PR を作ってマージする。マージ方法は squash マージとし、マージ後に作業ブランチを削除する
- この運用はドキュメント初期整備のコミット(`docs/initial-setup` ブランチを想定)から適用する。それ以前の master への直接コミットは対象外
- Claude Code に作業させる場合、コミット・プッシュ・PR 作成はユーザーが指示したときだけ行う

### コミットメッセージ規約

[Conventional Commits](https://www.conventionalcommits.org/) 形式。件名は日本語でよい。

```
<type>(<scope>): <subject>

<body>
```

**type**: `feat` / `fix` / `docs` / `style` / `refactor` / `test` / `chore` / `perf`

**scope**(任意): `coop` / `game` / `relay` / `lobby` / `input` / `build` / `docs` など

**例**:
```
feat(coop): チーム共有残機と復活処理を追加

PRD F4 のチーム残機ルールを TeamRules として実装した。
- 体力0で残機を消費し、その場で無敵2秒つきで復活
- 残機0で倒れたら観戦状態、全員観戦でゲームオーバー
- 個人スコア10,000点ごとに残機+1(上限9)
```

### プルリクエストプロセス

**作成前のチェック**:
- [ ] `npm test` がすべてパス
- [ ] `npm run test:coverage` で行カバレッジ 80% 以上(`src/client/js/coop/` / `src/server/` を変更した場合)
- [ ] `npm run lint` でエラーがない
- [ ] `npm run build:assets -- --check` が成功する(`src/client/js/game/` を変更した場合は、先に `npm run build:assets` で生成物を更新する)
- [ ] 1人プレイの回帰確認(下記「手動回帰チェック」)を実施
- [ ] 新しい `js/coop/` のモジュールを足した場合、下記「新しいモジュールを追加するとき」のチェックリストを満たす
- [ ] 関連ドキュメント(`docs/`)を更新済み

**PRテンプレート**:
```markdown
## 概要
[変更内容の簡潔な説明]

## 関連
- PRD: F[番号]
- ステアリング: .steering/[YYYYMMDD]-[タスク名]/

## 変更内容
- [変更点1]
- [変更点2]

## テスト
- [ ] ユニットテスト追加・更新
- [ ] 1人プレイの回帰確認
- [ ] 複数人プレイの確認(ローカル / オンライン)

## スクリーンショット・動画(画面の変更がある場合)
```

**レビュープロセス**:
1. セルフレビュー(差分を読み直し、本書の規約と照合)
2. `npm test` / `npm run test:coverage` / `npm run lint` / `npm run build:assets -- --check`
3. 必要に応じて `implementation-validator` サブエージェントでスペックとの整合性を確認
4. 指摘対応後にマージ

## テスト戦略

### テストの種類

| 種類 | 対象 | ツール | 目標 |
|---|---|---|---|
| ユニットテスト | `src/client/js/coop/` の純粋モジュール、`src/server/` の部屋管理・検証 | `node:test` + `node:assert/strict` | 行カバレッジ 80% 以上 |
| 統合テスト | 中継サーバー + 複数クライアントの通信シナリオ。`gauntlet.js` を vm で動かすゲームの振る舞い(`tests/integration/gauntlet.test.js`) | `node:test` + `ws` クライアント / `vm` | 主要シナリオ(機能設計書のテスト戦略)を網羅 |
| 手動テスト | ゲーム本体(`src/client/js/gauntlet.js`)、ゲームパッド、音、体感遅延 | ブラウザ | 手動回帰チェック + フェーズごとのE2Eシナリオ |

### テストの配置と命名

- テストは `tests/` の下に、対象のパスに対応させて置く: `src/client/js/coop/team-rules.js` → `tests/unit/coop/team-rules.test.js`、`src/server/room-manager.js` → `tests/unit/server/room-manager.test.js`。中継サーバーとクライアントを組み合わせるテストは `tests/integration/[機能].test.js`
- ファイル名は `[テスト対象ファイル名].test.js`。`npm test` は `tests/**/*.test.js` だけを実行する(`tests/helpers/` のファクトリなどは `.test.js` を付けない)
- `src/client/js/gauntlet.js` のロジックにはユニットテストを書かない(ルールは `js/coop/` に切り出してテストする)。例外は次の3つ(詳細は `docs/repository-structure.md` の「tests/」節):
  - `tests/integration/gauntlet.test.js`: 本物の `gauntlet.js` を `vm` で動かし(DOM・Canvas・音はスタブ、レベルは合成したピクセル。`tests/helpers/gauntlet-vm.js`)、複数プレイヤーの配置・衝突・追跡・射撃・出口・死亡、偽のキーイベントとゲームパッドによる入力と途中参加(`input-manager.js` もここで動かす)、共有カメラ(`startGame` の `tw` / `th` で画面より広いマップを作る)、チーム残機・復活・出口演出中の待機(`?lives=N` で残機を指定する)、1人プレイの回帰を確かめる。`gauntlet.js` の振る舞いを変えたらここにシナリオを足す。見た目・音・操作感は確かめられないため、手動回帰チェックは引き続き行う
  - `tests/unit/coop/state-machine.test.js`: `gauntlet.js` の `cfg.state`(状態遷移の定義)を `vm` で読み出し、遷移表どおりかを検査する
  - `tests/unit/coop/index-html.test.js`: `index.html` の `src` を持つ全 `<script>` に `?v=<PROTOCOL_VERSION>` が付いているか、`js/coop/` のファイルの読み込み漏れがないかを検査する
- `scripts/build-assets.js` のテストは `tests/unit/scripts/build-assets.test.js`

### 新しいモジュールを追加するとき(src/client/js/coop/)

- [ ] 本書の「モジュール形式」で書き、公開名を `docs/repository-structure.md` の表に追加した
- [ ] `src/client/index.html` に `<script src="js/coop/<ファイル名>.js?v=<PROTOCOL_VERSION>">` を、依存される側から順に、`gauntlet.js` より前に追加した(順序は `docs/repository-structure.md`)
- [ ] テストを `tests/unit/coop/<ファイル名>.test.js` に追加した
- [ ] DOM・WebSocket・Gamepad API に依存してテストしないモジュールなら、`package.json` の `test:coverage` の除外リスト(`--test-coverage-exclude`)と `docs/architecture.md` のテスト戦略に追加した
- [ ] `docs/repository-structure.md` の「src/client/js/coop/」節の表(役割・テスト対象か)を更新した

### ユニットテストの書き方

```javascript
'use strict';
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const TeamRules = require('../../../src/client/js/coop/team-rules.js');
const { createTeam, createPlayer } = require('../../helpers/factories.js');

describe('TeamRules', () => {
  let team, events, rules;

  beforeEach(() => {
    team = createTeam({ lives: 1 });
    events = [];
    rules = new TeamRules(team, {
      findFreeSpot: (x, y) => ({ x, y }),
      isPlaying: () => true,
      publish: (event, ...args) => events.push(event),
      completeExit: () => {},
    });
  });

  describe('onPlayerDeath', () => {
    it('残機が1以上なら残機を1消費してその場で復活する', () => {
      const player = createPlayer({ x: 64, y: 96, health: 0, keys: 2, potions: 1 });
      rules.onPlayerDeath(player);
      assert.equal(team.lives, 0);
      assert.deepEqual([player.x, player.y], [64, 96]);
      assert.equal(player.invulnerableFrames, 120);
      assert.deepEqual([player.keys, player.potions], [2, 1]);   // 鍵・ポーションは保持する
    });

    it('残機が0なら観戦状態になる', () => { ... });

    it('残機0で最後の1人が倒れると GAME_OVER を1回だけ発行する', () => { ... });
  });
});
```

**テスト名**: `describe` に対象(クラス・メソッド)、`it` に「条件 + 期待結果」を日本語で書く

```javascript
// ✅ 良い例
it('上限9の状態で閾値を越えても残機は増えず、次の閾値に進む', ...);

// ❌ 悪い例
it('test1', ...);
it('works', ...);
```

**モックの方針**:
- 偽物にするもの: ソケット、時刻(`Date.now` は引数で渡す)、乱数、ゲーム層へのコールバック
- 本物を使うもの: `src/client/js/coop/` のロジック、`protocol.js` のエンコード/デコード
- テスト用データの生成は `tests/helpers/` のファクトリ関数にまとめる

### 手動回帰チェック(src/client/js/gauntlet.js を変更したとき)

`npm run dev` で起動し、ブラウザで以下を確認する(キャッシュさせない開発サーバーを使う。古い JS が使われていないかは、Console で `Gauntlet.toString().includes('<今回追加した関数名>')` を実行して確かめられる):

- [ ] メニューで 1〜4 キーを押すと各キャラクターで1人プレイが始まる
- [ ] 移動・射撃・ポーション(Enter)・鍵で扉を開ける・宝を取る、が既存どおり動く
- [ ] 出口に入ると次のレベルに進み、スコアとポーションが持ち越される
- [ ] 倒れたときの挙動が仕様どおり(チーム残機導入後は復活/ゲームオーバー)
- [ ] ESC で終了確認が出てメニューに戻る
- [ ] ブラウザのコンソールにエラーが出ていない
- [ ] 4人プレイの性能確認が必要な変更では、`?perf=1` で1分間の平均描画回数が 55 以上(`docs/architecture.md` の性能要件)

デバッグ用クエリを活用する(一覧は `docs/architecture.md` のデバッグフラグの表)。真偽のフラグは `=1` を付けないと有効にならない(`Game.qsBool` が `name=値` の形しか読まないため):

- 既存: `?level=8`(レベル指定)、`?player=elf`、`?nomonsters=1`、`?nodamage=1`、`?noautohurt=1`、`?potions=5`、`?keys=5`
- 追加: `?perf=1`(性能の計測)、`?balance=1`(ゲームバランスのログ)

## コードレビュー基準

### レビューポイント

**機能性**:
- [ ] PRD・機能設計書の受け入れ条件を満たしているか
- [ ] 1人プレイ・ローカル複数人・オンラインのどのモードでも破綻しないか
- [ ] 途中参加・離脱・全員観戦・出口移動中などの境界状態を考慮しているか

**可読性**:
- [ ] 既存コードの変更は既存スタイル、新規コードは本書の規約に従っているか
- [ ] 命名が明確か、JSDoc に型と意味があるか

**保守性**:
- [ ] ルール・計算が `src/client/js/coop/` に切り出され、テストされているか
- [ ] 層の依存ルール(`docs/repository-structure.md`)を破っていないか

**パフォーマンス**:
- [ ] フレーム処理内で配列・オブジェクトを生成していないか
- [ ] スナップショットのサイズ・送信頻度が想定内か

**セキュリティ**:
- [ ] 受信データの検証、表示名のエスケープができているか

### レビューコメントの書き方

優先度を先頭に付ける: `[必須]` 修正必須 / `[推奨]` 修正推奨 / `[提案]` 検討してほしい / `[質問]` 理解のための質問

```markdown
✅ [推奨] ここで毎フレーム `players.filter()` を呼ぶと配列が生成されるので、
   使い回しの配列に入れる形にしませんか(開発ガイドライン「パフォーマンス規約」)

❌ この書き方は良くないです。
```

## 開発環境セットアップ

### 必要なツール

現在の devcontainer(`.devcontainer/devcontainer.json`)は、元イメージ `base:bookworm`、Node.js LTS(feature)、Claude Code(feature)、ポート 8000 の転送を定義している。作成時(`postCreateCommand`)に `python3` パッケージのインストールと `npm ci` を行う。ポート 8787 の転送は **導入予定**(中継サーバーの実装時に足す。`docs/repository-structure.md` の「.devcontainer/」節)。

| ツール | バージョン | 用途 | 現状 |
|--------|-----------|------|------|
| Node.js / npm | LTS(v24 以上) | 中継サーバー・テスト・Lint・結合スクリプト | devcontainer に導入済み(feature `node:1`、`lts`)。v26 で動作確認済み |
| Python 3 | 3.x | 静的ファイル配信の代替(`python3 -m http.server`。通常は `npm run dev` を使う) | 元イメージ `base:bookworm` には `python3-minimal` しかなく `http.server` が使えないため、devcontainer の作成時に `python3` パッケージを入れる(`postCreateCommand`) |
| ブラウザ | 最新版 Chrome 推奨 | 動作確認(遅延の再現は開発者ツールではなく中継サーバーの `LATENCY_MS` を使う) | ホスト側 |

### セットアップ手順

```bash
# 1. devcontainer で開く(VS Code: "Reopen in Container")
#    作成時に python3 のインストールと npm ci が実行される

# 2. ゲームを起動(ポート 8000。ブラウザにキャッシュさせない)
npm run dev
# → http://localhost:8000/ を開く

# 3. 中継サーバーを起動(フェーズ2以降、ポート 8787。転送設定は導入予定)
npm run relay

# 4. テスト・Lint
npm test
npm run lint
```

### npm スクリプト(package.json に定義する)

| スクリプト | 内容 |
|---|---|
| `npm test` | `node --test "tests/**/*.test.js"` |
| `npm run test:coverage` | `node --test --experimental-test-coverage --test-coverage-lines=80 --test-coverage-include="src/client/js/coop/**" --test-coverage-include="src/server/**" --test-coverage-exclude="tests/**" --test-coverage-exclude="src/client/js/coop/{input-manager,host-session,guest-session,lobby-view,relay-url}.js" "tests/**/*.test.js"`(行カバレッジが80%未満なら失敗する。`docs/architecture.md` のテスト戦略) |
| `npm run lint` | `eslint .`(対象と対象外は `eslint.config.js` の `ignores` で決める。`eslint.config.js` 自身も検査する) |
| `npm run dev` | `node scripts/dev-server.js`(ゲームの開発サーバー。`src/client/` をポート 8000 で配信し、すべての応答に `Cache-Control: no-store` を付ける。`--port N` でポートを変えられる) |
| `npm start` / `npm run relay` | `node src/server/relay.js` |
| `npm run relay:slow` | `LATENCY_MS=75 node src/server/relay.js`(往復遅延を約150ms 増やす。テストプレイ用。環境変数の書き方は Linux / macOS のシェル(devcontainer を含む)を前提とし、Windows のコマンドプロンプトでは動かない) |
| `npm run build:assets` | `node scripts/build-assets.js`(`--check` を付けると書き込まずに比較だけ行い、生成物が古ければ失敗する) |

- `test:coverage` の除外パターンの波括弧(`{input-manager,...}`)は Node.js のグロブで展開される(Node.js v26 で、除外したファイルがカバレッジ表に出ないことを確認済み)
- `start` と `relay` は同じ(`start` は本番の PaaS が既定で使う名前)

### よく使うコマンド

```bash
# 1ファイルだけテストする
node --test tests/unit/coop/team-rules.test.js

# テスト名で絞り込む
node --test --test-name-pattern="観戦" "tests/**/*.test.js"

# Lint の自動修正(修正できるルールだけ)
npx eslint . --fix
```

### 依存パッケージの方針

- 実行時の依存は中継サーバーの `ws` だけにする。クライアントは npm パッケージに依存しない(`src/client/` の外を参照しない)
- 開発用の依存(`eslint` など)は `devDependencies` に入れ、バージョンの範囲は `docs/architecture.md` の依存の表に従う
- 追加するときは `package-lock.json` もコミットし、`docs/architecture.md` の表を更新する

### オンラインプレイを1台で試す

- 同じブラウザの別ウィンドウで招待URLを開くと、ホストとゲストを1台で試せる
- 同じブラウザのウィンドウ同士は `localStorage`(ハイスコア・`gauntlet.nlevel` など)を共有する。保存値の影響を避けたいときは、ゲスト側をシークレットウィンドウか別のブラウザで開く
- 背面のウィンドウやタブは `requestAnimationFrame` が間引かれ、ゲームが遅くなったり止まったりする。ホストのウィンドウは前面に出しておき、ウィンドウを左右に並べて試す。性能の計測(`?perf=1`)は1台での試験では行わない
- ゲームパッドは Chrome の場合、フォーカスのあるウィンドウでのみ入力が取れる点に注意

### トラブルシューティング

| 症状 | 確認すること |
|---|---|
| 変更が反映されない | ブラウザのキャッシュ。開発者ツールの「キャッシュを無効化」を使うか、強制再読み込みする |
| `js/game/` の変更が反映されない | `npm run build:assets` で `js/game.js` / `js/vendor.js` を再生成したか |
| 「ゲームのバージョンが異なります」と出る | ホストとゲストで読み込んだファイルが違う。両方を再読み込みする |
| 中継サーバーに接続できない | `npm run relay` が起動しているか、`?relay=` の URL、`ALLOWED_ORIGINS` に開いているページのオリジンが含まれるか |
| `?perf=1` などが効かない | `=1` を付けているか(`?perf` だけでは有効にならない) |
