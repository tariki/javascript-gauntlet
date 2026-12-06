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

## フェーズ1: ロジック層

- [x] `config.js` に `UI.NOTICE_FRAMES`、`scoreboard-state.js` と `tests/unit/coop/scoreboard-state.test.js`

## フェーズ2: HTML / CSS / 画像

- [x] `images/life.png` を作る
- [x] `index.html`: `.status` / `#lives` / `#notice` の追加、`.multi` の削除、`scoreboard-state.js` の読み込み(`index-html.test.js` に確認を追加)
- [x] `gauntlet.css`: `.status` / `#lives` / `#notice` の規則、`.multi` の削除

## フェーズ3: gauntlet.js

- [x] `Scoreboard`: `refreshSlots` / `refreshLives` / `onExtraLife` / `update`、観戦中の点滅なし、ハイスコア点滅の停止条件
- [x] game: `draw` / `update` / `onfinish` からの呼び出し、`checkCoopConfig`、vm ハーネスの読み込み

## フェーズ4: 統合テスト

- [x] スロットの状態・残機の表示・「EXTRA LIFE!」・ハイスコアの点滅のシナリオを追加する

## フェーズ5: 品質チェックと修正

- [x] すべてのテストが通ることを確認
  - [x] `npm test`
  - [x] `npm run test:coverage`(80% 以上。coop 全体で行 97.72%、scoreboard-state.js 97.30%)
- [x] リントエラーがないことを確認
  - [x] `npm run lint`
- [x] ~~型エラーがないことを確認(`npm run typecheck`)~~(アーキテクチャにより不要: TypeScript を使わず型は JSDoc で残す方針のため、typecheck スクリプトは存在しない)
- [x] ~~ビルドが成功することを確認(`npm run build`)~~(アーキテクチャにより不要: バンドラーを使わない方針。`js/game/` は変更しないため `build:assets` も不要)

## フェーズ6: ドキュメント更新

- [x] 永続ドキュメントを更新する(`scoreboard-state.js` の追加、Scoreboard のインターフェース、`#overlay` と「WAITING」は F6)
- [x] PRD の受け入れ条件のチェックを更新する(F5、および F4 の「SPECTATING」の項目)
- [x] 実装後の振り返り（このファイルの下部に記録）

---

## 実装後の振り返り

### 実装完了日
2026-12-06

### 計画と実績の差分

**計画と異なった点**:
- 未参加のスロットにはキャラクター(`type`)がないため、枠の要素は `player.type.dom` ではなく `PLAYERS[slot].dom` で引く必要があった(メニューに戻るテストで発覚)
- vm の DOM はスタブで、統合テストは `game.update` しか呼ばないため、`game.draw` を呼ぶ `draw(game)` ヘルパーをハーネスに追加し、Scoreboard のキャッシュ値(`slots` / `vlives` / `vnotice` / `high`)で表示を確かめた
- 観戦中は体力0のため `weak()` が真になり、体力低下の点滅が続く問題があった → 観戦中は点滅しない
- 観戦中の枠は固定の高さに「SPECTATING」を収めるため、鍵・ポーションを隠した(鍵は次のレベルでリセットされる)
- `#overlay` は F6 の通知用のため今回は追加せず、`#notice` だけ追加した
- 「EXTRA LIFE!」の効果音は、専用の音源がなく PRD F5 にもないため付けなかった

**新たに必要になったタスク**(implementation-validator の指摘で追加・修正):
- 開始直後(最初のレベルの読み込み中)は描画されないため、枠が空の暗い表示になっていた(以前は `onPlayerJoin` で `active` が付いた) → `onstart` と `PLAYER_JOIN` / `PLAYER_LEAVE` でも `refreshSlots` を呼ぶ。2回目のゲーム開始も含めてテストを追加
- `#lives` を loading 中に `display: none` にしていたため、レベル移動のたびに下の枠がずれた → `visibility` で高さを常に確保し、starting / loading も表示
- PRD の「残機を常に表示」の文言を、ゲーム中(読み込み中を含む)と明記
- loading・help の間は「EXTRA LIFE!」を隠す(残り時間が止まり、ヘルプの文と重なるため)
- 文言を `Coop.ScoreboardState.NOTICE` に、`onExtraLife` の未使用の引数と空行の整理

**技術的理由でスキップしたタスク**:
- typecheck / build(フェーズ5に理由を記載)

**対応を見送った指摘**:
- CSS の規則の静的な検証: 表示の見た目はブラウザでの手動確認で行う

### 学んだこと

**技術的な学び**:
- 毎フレームの描画で表示を揃える方式は、描画されない状態(starting / loading)で表示が古いまま残る。状態が変わるイベントの時点でも反映する必要がある
- `display: none` での出し入れは、固定の高さのレイアウトでは下の要素を動かす。常に場所を取る要素は `visibility` で隠す

**プロセス上の改善点**:
- 安全策をわざと壊す確認(7か所)で、全てテストが検出することを確かめた

### 次回への改善提案
- F6(オンライン): `refreshSlots(players, 'online')` で「WAITING」を表示する(PRD F5 の参加方法の項目は F6 でチェック)。参加・退出などの通知は `Coop.ScoreboardState.Notice` と `NOTICE` に文言を足し、`#overlay` を追加する。表示名は枠の見出しの下に `textContent` で
- ブラウザでの手動確認: 最小の画面サイズ(512×384)で、スコアボードの縦方向の収まり(`#lives` の追加分)、観戦中・PRESS START の枠、「EXTRA LIFE!」の位置(`?lives=8` で 10,000 点を取る)
