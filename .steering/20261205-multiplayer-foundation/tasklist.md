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

## フェーズ1: ロジック層(src/client/js/coop/)

- [x] `config.js` と `tests/unit/coop/config.test.js`
- [x] `targeting.js` と `tests/unit/coop/targeting.test.js`
- [x] `collision.js` と `tests/unit/coop/collision.test.js`
- [x] `spawn.js` と `tests/unit/coop/spawn.test.js`
- [x] `index.html` に coop の `<script>` と `?v=1` を追加し、`tests/unit/coop/index-html.test.js` を作る

## フェーズ2: gauntlet.js の複数プレイヤー対応

- [x] 起動時の定数確認、`DEBUG.PLAYERS`、`TREASURE` の `shootable`
- [x] Map: `trymove` / `occupied`(全プレイヤー・`skipPlayer`)、`unoccupy`、`findFreeSpot`
- [x] Monster: `target` による追跡・射撃
- [x] Player: `slot` / `joined` / `spectating`、`active()`、`leave()`、`spectate()`、`START_LEVEL` 購読の削除、`exit` の二重処理防止
- [x] game: `team`、`onstart`(`?players=`)、`placePlayers`、`update` / `draw` / `cameraTarget`、`onPlayerDeath`(暫定)、`onlose` の音、`onfinish`、`saveHighScore`、`onWeaponCollide`
- [x] Sounds: `onPlayerDeath` の購読をやめ、`onGameOver` を `onlose` から呼ぶ

## フェーズ3: 検証

- [x] Node.js 上のスモークテスト(スクラッチパッド。DOM・Canvas をスタブにして `gauntlet.js` を起動し、4人の配置・追跡・衝突・射撃のすり抜け・アイテム破壊・出口の二重処理防止・全員観戦でのゲームオーバーを確認。13項目すべて成功。プレイヤー同士の衝突で `onPlayerCollide` が `Player.exit`(メソッド)を出口と誤認してレベル移動するバグを検出し修正)

## フェーズ4: 品質チェックと修正

- [x] すべてのテストが通ることを確認
  - [x] `npm test`(46件成功)
  - [x] `npm run test:coverage`(80% 以上。行 96.17%)
- [x] リントエラーがないことを確認
  - [x] `npm run lint`(エラー0)
- [x] ~~型エラーがないことを確認(`npm run typecheck`)~~(アーキテクチャにより不要: TypeScript を使わず型は JSDoc で残す方針のため、typecheck スクリプトは存在しない)
- [x] ~~ビルドが成功することを確認(`npm run build`)~~(アーキテクチャにより不要: バンドラーを使わない方針。`js/game/` は変更しないため `build:assets` も不要。`npm test` の `build-assets` テストで生成物の一致を確認する)

## フェーズ5: ドキュメント更新

- [x] 永続ドキュメントを更新する(デバッグフラグ `?players=`、`collision.js` の `destroysTreasure`、`skipPlayer` のマップ外条件、`?v=` の暫定値、`placePlayers` と `onPlayerCollide` の注意点)
- [x] 実装後の振り返り（このファイルの下部に記録）

---

## 実装後の振り返り

### 実装完了日
2026-12-05

### 計画と実績の差分

**計画と異なった点**:
- ブラウザでの手動確認の代わりに、Node.js の vm でスタブ(DOM・Canvas・Audio)と合成したレベルを使い、本物の `gauntlet.js` を動かすスモークテスト(スクラッチパッド、13項目)で確認した。devcontainer に chromium を入れてヘッドレスで確認しようとしたが、許可されなかったため。その後、ユーザーがブラウザで1人プレイの回帰と `?players=` の確認を行い、問題なしを確認した(音が出ないと見えたのはミュート設定によるもので、不具合ではなかった)
- `skipPlayer` に「マップ外(`x == null`)」の条件を加えた。レベル開始時に配置前のプレイヤーが前のレベルの座標を持ち、空きマス探索で誤って衝突するため。同様に、配置中の mover(`x == null`)とは重なり判定をしない
- `Player.nuke` に「参加中かつ倒れていない」条件を加えた。キーボードの1人目が観戦中でも Enter でポーションを使えてしまうため
- `checkCoopConfig` で、`js/coop/` が読み込まれていなければ原因の分かるエラーを投げるようにした(実装検証の推奨)

**新たに必要になったタスク**:
- `onPlayerCollide` の修正: `Player` が `exit` メソッドを持つため、プレイヤー同士がぶつかると `entity.exit` の判定に当たり、出口に入ったことになってレベルが進んでいた(スモークテストで検出)。冒頭で相手がプレイヤーなら return する
- `tests/helpers/factories.js`(テスト用プレイヤーの生成)
- スモークテストのリポジトリへの取り込み(ユーザーの依頼): `tests/integration/gauntlet.test.js`(12件)と `tests/helpers/gauntlet-vm.js`。シナリオごとに新しいゲームを起動する形に書き直した。`onPlayerCollide` の修正を一時的に外すと該当テストが失敗することを確認済み。`gauntlet.js` にテストを書かない方針の例外として、architecture.md・repository-structure.md・development-guidelines.md を更新

**技術的理由でスキップしたタスク**:
- `npm run typecheck` / `npm run build`
  - スキップ理由: TypeScript もバンドラーも使わない方針のため、スクリプトが存在しない
  - 代替実装: 型は JSDoc。`js/game/` は変更していないため `build:assets` も不要(`npm test` で生成物の一致を確認)

### 学んだこと

**技術的な学び**:
- 既存コードはプロパティの有無(`entity.exit`、`entity.player` など)で種類を見分けるため、メソッド名とフラグ名が衝突するとプレイヤーが別の種類に誤認される。新しい種類の相手(プレイヤー同士)が増えるときは、`on*Collide` の分岐を全て見直す
- `gauntlet.js` は Node.js の vm にスタブを入れれば読み込んで動かせる(`Game.renderToCanvas` を差し替えて合成ピクセルを渡すと、レベルの解析も本物のコードで行える)
- vm の別レルムの配列は `assert.deepStrictEqual` で一致しない(プロトタイプが違う)。JSON 経由で比較する

**プロセス上の改善点**:
- 単体テストできない `gauntlet.js` の変更も、スモークテストで実際に動かすと、目視のレビューでは見落としやすいバグ(上記の出口の誤認)が見つかる

### 次回への改善提案
- F2(入力)の着手前に、`game.player`(キーボードの1人目)の参照をどこで InputManager に置き換えるかを design.md で先に決める
- F3 / F4 への引き継ぎは design.md の「後続の作業への引き継ぎ」を参照
