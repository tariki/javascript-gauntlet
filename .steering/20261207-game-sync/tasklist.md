# タスクリスト

## 🚨 タスク完全完了の原則

**このファイルの全タスクが完了するまで作業を継続すること**

### 必須ルール
- **全てのタスクを`[x]`にすること**
- 「時間の都合により別タスクとして実施予定」は禁止
- 「実装が複雑すぎるため後回し」は禁止
- 未完了タスク（`[ ]`）を残したまま作業を終了しない

### タスクスキップが許可される唯一のケース
以下の技術的理由に該当する場合のみスキップ可能:
- 実装方針の変更により、機能自体が不要になった
- アーキテクチャ変更により、別の実装方法に置き換わった
- 依存関係の変更により、タスクが実行不可能になった

スキップ時は必ず理由を明記:
```markdown
- [x] ~~タスク名~~（実装方針変更により不要: 具体的な技術的理由）
```

---

## フェーズ1: 純粋なモジュール

- [x] `protocol.js`: INPUT・SNAPSHOT・Cue の読み書き、番号表、サイズ定数(とテスト)
- [x] `input-state.js`: `toFlags` / `fromFlags`(とテスト)
- [x] `cue-buffer.js`(とテスト)
- [x] `net.js`(とテスト)
- [x] `snapshot-builder.js`(とテスト)
- [x] `interpolator.js`(とテスト)
- [x] `player-view-adapter.js`(とテスト)

## フェーズ2: ネットワーク

- [x] `relay-connection.js`: バイナリの送受信と `bufferedAmount`(とテスト)
- [x] `input-manager.js`: リモート入力と `localFlags`
- [x] `host-session.js`: 開始・HostNet(待ち合わせ・スナップショット送信・見送り)・INPUT・ゲーム中の退出・終了
- [x] `guest-session.js`: game_start・level_load・SNAPSHOT の受信(statics と補間)・入力・level_ready
- [x] `tests/integration/game-sync.test.js`(本物の中継サーバー)

## フェーズ3: ゲームへの組み込み

- [x] `index.html` に新しい `<script>`、vm ハーネスの読み込み
- [x] `gauntlet.js`: mode / net、状態遷移(lobby → starting、backtolobby)、ホストの開始とメンバーの参加
- [x] `gauntlet.js`: レベルの読み込み(ホストの待ち合わせ、ゲストの背景だけの Map)と Cue(state / help)
- [x] `gauntlet.js`: ホストのスナップショット送信(`rendered`・`gen`)とリモート入力の適用、ゲーム中の退出
- [x] `gauntlet.js`: ゲストの update(入力の送信)と draw(`render.snapshot`・スコアボード・ビューポート)
- [x] `gauntlet.js`: 終了(backtolobby)、オンライン中の ESC・途中参加の無効化、ゲストの state-machine のエラー、起動時の番号表の確認
- [x] `tests/integration/gauntlet-online.test.js`(ホストとゲストの gauntlet.js をメモリ上の中継でつなぐ)

## フェーズ4: 品質チェック

- [x] `npm test`
- [x] `npm run lint`
- [x] `npm run test:coverage`(行 98.87%)
- [x] ~~`npm run typecheck`~~(技術的理由で不要: 素の JavaScript でトランスパイル・型検査のツールを入れない方針(`docs/architecture.md`)。`package.json` に typecheck はない)
- [x] ~~`npm run build`~~(技術的理由で不要: バンドラーを使わない。`js/game/` を変更しないため `build:assets` も不要)
- [x] 安全策をわざと壊してテストが失敗することを確認
- [x] 開発サーバーと中継サーバーを起動して確認(ブラウザの確認はユーザーに依頼)

## フェーズ5: ドキュメント

- [x] `docs/functional-design.md` / `docs/architecture.md`(実装で決めたこと、段階4に回したもの)
- [x] `docs/repository-structure.md`(テストの一覧)
- [x] README / CLAUDE.md(と glossary)
- [x] PRD F6 / F7 のチェック(F3 のオンラインの画面範囲も)

## 実装後の振り返り

- [x] 実装後の振り返り

### 実装完了日
2026-12-07

### 計画と実績の差分

**計画と異なった点**:
- `GuestNet` は作らなかった。ゲストはシミュレーションしないため `onLevelLoaded` / `afterDraw` を通らず、`gauntlet.js` が `GuestSession` を直接呼ぶ方が単純だった(`game.net` は `NullNet` のまま)
- ゲーム中のゲストの退出は `TeamRules.onPlayerLeave` ではなく `gauntlet.js` の `onGuestLeft` で扱った(出口アニメーション中なら次のレベル、残りが全員観戦ならゲームオーバー)
- `LobbyRoom` に `started` を持たせ、ゲーム中はロビーの状態表示を `GAME IN PROGRESS` にした(ゲーム中に入ったゲストは次のゲームを待つ)
- `InputManager` はブラウザ専用だが、リモート入力の部分は偽のイベントで単体テストした(`tests/unit/coop/input-manager.test.js`)。ポーションの「押す → 離す」が同じフレームの間に届く場合のラッチを追加
- validator の指摘で `PROTOCOL_VERSION` を 1 → 2 に上げた(ロビー版(段階2)と互換がないため)。`index.html` の `?v=` も 2

**新たに必要になったタスク**:
- validator の指摘への対応:
  - フェード中に部屋が閉じたときの `finish` の再入(`Animator.stop` が `onComplete` を呼ぶ)
  - ゲストのフェード中に次の `game_start` が来たときの取りこぼし(すぐロビーに戻してから開始)
  - ゲストのハイスコア欄(`game_start` の値。ゲームの後は自分の値に戻す)
  - 画像読み込みの世代番号(`loadToken`)
  - `Interpolator.delay` の配列生成
  - 違うレベルのスナップショットはリングバッファに読む前に捨てる
  - `game_start` の前の `level_load` を無視
  - 初期化漏れ

**技術的理由でスキップしたタスク**: なし(typecheck / build は理由を記載済み)

### 学んだこと

**技術的な学び**:
- vm でホストとゲストの `gauntlet.js` を2つ動かし、本物の中継サーバーでつなぐと、状態遷移の競合(Cue の到着順・フェード中の切断・次のゲームの開始)をブラウザなしで再現できる。偽物は `LobbyView` だけで済み、`Animator` もサンドボックスのグローバルを差し替えて本物と同じ振る舞い(stop で onComplete)にできる
- `Animator.stop()` が `onComplete` を呼ぶなど、既存ライブラリのコールバックは後始末の中で再入しうる。参照を先に外してから止める
- 補間の Cue は「描画時刻が達したとき」に渡すため、ゲストは `canDraw` でない状態(loading)でも毎フレーム `sample` を呼ぶ必要がある(呼ばないと `state: playing` が届かず止まる)

**プロセス上の改善点**:
- 改変テスト(安全策を壊してテストが落ちるか)で3件の見逃しを見つけ、テストを補った。validator の指摘(M1・M2)も改変テストで検出できることを確かめた

### 次回への改善提案
- 段階4: 効果音・BGM・FX・EXTRA LIFE・通知の Cue(記録と再生。`stale` の sound / fx は捨てる)、オンラインの ESC(画面内の確認)、ゲーム中の途中参加、「通信が不安定です」と `host_visibility`、`?perf=1` の計測、次のレベルの画像の先読み、切断時のレベル BGM の停止、スコアボードの表示名
- validator の低優先の指摘のうち未対応: 負の座標の扱いの統一(L7。現状は負にならない)、遅延の切り替えに勝敗の状態を使うか(L3 後半)、ローカルの画像読み込みの競合のテスト(L1。vm で画像の非同期読み込みを再現する仕組みがない)
- ブラウザでの確認(ユーザーに依頼): タブ2つで開始・移動・射撃・レベル移動・ゲームオーバー → ロビー → 再開始
