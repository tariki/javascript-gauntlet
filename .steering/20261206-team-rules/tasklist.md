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

- [x] `team-rules.js` と `tests/unit/coop/team-rules.test.js`

## フェーズ2: gauntlet.js

- [x] `index.html` と vm のハーネスに `team-rules.js` を追加し、`checkCoopConfig` に追加する
- [x] イベント(`SCORE_CHANGED` 〜 `GAME_OVER`)、`DEBUG.LIVES`、`run` / `onstart` での TeamRules の生成と初期化
- [x] Player: `join` の初期値、`active` / `vulnerable`、`respawn` / `spectate`、`update`(frozen・無敵のカウントダウン)、`hurt`、`nuke`、`addscore`、`onrender`(点滅)、`startLevel`
- [x] game: `onPlayerDeath`、`onPlayerExiting`、`update` での `teamRules.update()`、`placePlayers` の鍵リセット、`onMonsterCollide`、`GAME_OVER` → `lose`

## フェーズ3: 統合テスト

- [x] 既存の観戦・ゲームオーバーのテストを `team.lives = 0` で始めるように合わせる
- [x] 復活・無敵・観戦・ゲームオーバー・残機の増加・自動復活・出口演出中の待機・鍵のリセットのシナリオを追加する

## フェーズ4: 品質チェックと修正

- [x] すべてのテストが通ることを確認
  - [x] `npm test`
  - [x] `npm run test:coverage`(80% 以上。coop 全体で行 97.76%、team-rules.js 98.57%)
- [x] リントエラーがないことを確認
  - [x] `npm run lint`
- [x] ~~型エラーがないことを確認(`npm run typecheck`)~~(アーキテクチャにより不要: TypeScript を使わず型は JSDoc で残す方針のため、typecheck スクリプトは存在しない)
- [x] ~~ビルドが成功することを確認(`npm run build`)~~(アーキテクチャにより不要: バンドラーを使わない方針。`js/game/` は変更しないため `build:assets` も不要)

## フェーズ5: ドキュメント更新

- [x] 永続ドキュメントを更新する(TeamRules のインターフェース、配置は game.placePlayers、`?lives=`、ゲームオーバーの表示)
- [x] PRD の受け入れ条件のチェックを更新する(F5 の表示に関わる「SPECTATING」は残す)
- [x] 実装後の振り返り（このファイルの下部に記録）

---

## 実装後の振り返り

### 実装完了日
2026-12-06

### 計画と実績の差分

**計画と異なった点**:
- 機能設計書の `TeamRules.onStartLevel` は持たず、F1 の `game.placePlayers` に配置を任せた(鍵のリセットも観戦者を含めてここで行う)。`deps` は `findFreeSpot` / `completeExit` の代わりに `spawnPosition` を受け取る(`completeExit` は F6 の離脱で追加する)
- `publish` はイベント名で受け取り、`gauntlet.js` が EVENT 番号に変換する(TeamRules が EVENT 表を知らずに済む)。名前の打ち間違いを防ぐため、ユニットテストで EVENT のキーとの一致を確かめる
- 1人プレイの最後の死に姿は残らず観戦になる(PRD F4 の観戦の定義どおり)。既存の観戦・ゲームオーバーのテスト7件を `?lives=0` で始めるように直した。ズームアウトのテストは、1人目が観戦になった後にカメラの重心が更新されるよう1フレーム進める必要があった
- 確認用に `?lives=N` を追加した

**新たに必要になったタスク**(implementation-validator の指摘で追加・修正):
- 待機中・観戦中も入力で向きが変わり歩行アニメが動いた → `applyInput` で入力を空にする
- 待機中に被弾の発光が残る → frozen 中も `hurting` / `healing` のカウントダウンは進める
- 最終ボーナスで勝利の直前に残機が増えうる → `onWin` をボーナスの加算より先に呼ぶ
- `respawn` で `frozen=false` も戻す、`game.team` に `lives` / `over` の初期値を置く(防御的)
- 統合テストの追加: 同じフレームの2人の死亡、自動復活後の当たり判定、出口演出中に増えた残機での次レベルでの復活、観戦者がいるときの途中参加、最終レベルのクリア後
- 機能設計書に、同じフレームの死亡の処理順・待機中のモンスターの挙動・`onWin` の順序を追記

**技術的理由でスキップしたタスク**:
- typecheck / build(フェーズ4に理由を記載)

**対応を見送った指摘**(仕様どおり・影響が小さいもの):
- 待機中のプレイヤーからモンスターが離れる(away): 無敵で害がなく、約3秒で次のレベルになる。設計書に記載
- 復活直後に別の人が出口に入ると、次のレベルで無敵が残らない(`startLevel` で 0。仕様として許容)
- 死亡・復活・残機増加の音と表示(F5 の Scoreboard で扱う)

### 学んだこと

**技術的な学び**:
- `active()` に条件を足すと、追跡・自動復活・カメラなど `active()` を使う全箇所に効く。無敵は `active()` に入れず `vulnerable()` に分けたことで、無敵中もモンスターに追われ、カメラにも映る
- `addscore` → `SCORE_CHANGED` が同期的に流れるため、勝利の判定より先にボーナスを加算すると「勝利後は増やさない」が破れる。同期イベントでは呼び出し順が仕様になる

**プロセス上の改善点**:
- 安全策をわざと壊す確認(8か所)を、テストが最初から通ったときに必ず行った。全て検出できた

### 次回への改善提案
- F5(スコアボード): `team.lives` の表示、観戦中の「SPECTATING」、`EXTRA_LIFE` での「EXTRA LIFE!」と効果音。`PLAYER_RESPAWN` / `PLAYER_SPECTATE` / `EXTRA_LIFE` は購読者がいない状態で発行済み。PRD F4 の「SPECTATING」表示の項目は F5 でチェックする
- F6(オンライン): `TeamRules.onPlayerLeave` と `deps.completeExit`(出口演出中の離脱)。残機・frozen・invulnerableFrames は同期する状態に含める
- ブラウザでの手動確認: `?lives=0`(観戦とゲームオーバー)、`?players=2`(出口演出中の待機、復活の点滅)
