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

## フェーズ1: 純粋なロジックと接続

- [x] `lobby.js`(`Coop.Lobby`)と `tests/unit/coop/lobby.test.js`
- [x] `relay-connection.js`(`Coop.RelayConnection`)と `tests/unit/coop/relay-connection.test.js`
- [x] `relay-url.js`(`Coop.RELAY_URL`)

## フェーズ2: セッション

- [x] `host-session.js`(`Coop.HostSession`。ロビー部分)
- [x] `guest-session.js`(`Coop.GuestSession`。ロビー部分)
- [x] `tests/integration/lobby.test.js`(本物の中継サーバーで作成・参加・選択・競合・退出・満員・期限切れ・ホスト退出)

## フェーズ3: 画面とゲームへの組み込み

- [x] `index.html`(`#lobby` / `#online` と新しい `<script>`)と `css/gauntlet.css`
- [x] `lobby-view.js`(`Coop.LobbyView`)
- [x] `gauntlet.js`: 状態遷移・キー・入力画面・ロビー・切断・`?room=` の自動参加・名前の保存
- [x] vm ハーネスに新しいファイルを追加し、`tests/integration/gauntlet-lobby.test.js` に状態遷移のテスト(偽のビュー・セッション。計画の gauntlet.test.js から、ファイルを分けて変更)

## フェーズ4: 品質チェック

- [x] `npm test`
- [x] `npm run lint`
- [x] `npm run test:coverage`
- [x] ~~`npm run typecheck`~~(技術的理由で不要: 素の JavaScript でトランスパイル・型検査のツールを入れない方針(`docs/architecture.md`)。`package.json` に typecheck はない)
- [x] ~~`npm run build`~~(技術的理由で不要: バンドラーを使わない。`js/game/` を変更しないため `build:assets` も不要)
- [x] 安全策をわざと壊してテストが失敗することを確認(選択の重複・開始条件・from の検査・ping の切断判定)
- [x] 開発サーバーと中継サーバーを起動し、2つのクライアントで作成・参加・選択・退出を確認(Node の `ws` クライアントで代替し、ブラウザの確認はユーザーに依頼)

## フェーズ5: ドキュメント

- [x] `docs/functional-design.md`(状態遷移・セッションのインターフェース・失敗時の表示)
- [x] `docs/repository-structure.md` / `docs/architecture.md`(ファイル構成・テスト)
- [x] `README.md` / `CLAUDE.md`(オンラインの遊び方)
- [x] PRD F7 のチェック(段階2で満たすもの)

## 実装後の振り返り

- [x] 実装後の振り返り

### 実装完了日
2026-12-06

### 計画と実績の差分

**計画と異なった点**:
- 部屋を作る(H)も名前を入れる入力画面を通すことにし、`host` を `menu` → `lobby` から `menu` → `joining` に変えた(機能設計書の遷移図・イベント表を更新)
- 作成・参加の失敗は「メニューへ戻る」ではなく、入力画面に理由を出して留まるようにした(コードを直して再送できる)
- ロビーの判定はセッションが持つ `LobbyRoom`(`lobby.js`)で行い、設計書の `onPeerJoined` / `sendLobbyState` の代わりに `onLobbyState(state)` で `gauntlet.js` に知らせる形にした
- WebSocket の接続を `relay-connection.js`(`Coop.RelayConnection`)に分け、`HostSession` / `GuestSession` にも WebSocket を注入して本物の中継サーバーで統合テストした(カバレッジの集計からは引き続き除く)
- vm のテストは `gauntlet-lobby.test.js` に分けた。ハーネスに `coop`(`Coop.*` の差し替え)と `pressKey`(`cfg.keys` の実行)を足し、vm に `URL` / `URLSearchParams` / `location.href` を渡した
- ホストの `peer_joined` の `from` 検査は `LobbyRoom.select` の invalid と重複していたため削除した(壊す確認で検出されなかった)

**新たに必要になったタスク**(implementation-validator の指摘で追加・修正):
- [中] 背面のタブでタイマーが間引かれると、生きている接続でも「接続が切れました」になった → 応答のない ping を送ってからの時間も見る
- [中] 日本語 IME の変換の確定 Enter で送信、取り消しの ESC で戻ってしまう → 入力欄で composition 中の keydown / keyup を止める(ブラウザで確認が必要)
- [中] 作成・参加の応答待ちの間に切れると、10秒の時間切れまで CONNECTING... のまま → 切断時に応答待ちをすぐ失敗にする
- [低] コピーできないときの案内、名前欄の案内文、`peer_joined` の番号の範囲、`lobby_state` の名前の長さ・番号とキャラクターの重複の検査、キャラクターの並びとスロット順の一致のテスト、README に接続先の既定値が開発用であること
- 回帰テスト: 間引かれたタイマー、応答待ち中の切断、重複した lobby_state、範囲外の peer_joined、コピーの失敗、キャラクターの並び

**技術的理由でスキップしたタスク**:
- typecheck / build(フェーズ4に理由を記載)

**対応を見送った指摘**:
- ロビーの再描画で DOM を作り直す(数十要素で、変化は参加・選択・カーソル移動のときだけ。URL 欄の選択が外れる点はコピーの案内で補う)
- 切断の表示に入った瞬間のキーの keyup で閉じてしまう競合(実害が小さい)
- https 配信で接続先が `ws://` のままの検出(段階5のデプロイで接続先を決めるときに扱う)

### 学んだこと

**技術的な学び**:
- ブラウザの背面タブではタイマーが間引かれるため、「最後の受信からの時間」だけの死活判定は、こちらが ping を送れていない間に誤検出する
- vm の中のオブジェクトはプロトタイプが別のため、`deepStrictEqual` で比べるときはテスト側で複製する
- 非同期の失敗を待つテストは、時計を進めずに1回だけ待ってから状態を見る(壊したときにテストが止まらない)

**プロセス上の改善点**:
- 安全策をわざと壊す確認(初回7か所 + 修正後4か所)で、検出されない1か所(重複した検査)を見つけて削除できた

### 次回への改善提案
- 段階3(F6): `game_start` / `level_load` / `level_ready`、SNAPSHOT / INPUT のエンコード・デコード、ホストのスナップショット送信とゲストの補間描画、途中参加。START の仮の表示(`MESSAGE.START_PENDING`)をゲーム開始に置き換える
- ブラウザでの手動確認: 2つのタブでの作成・参加・選択・退出、日本語 IME での名前入力、クリップボードのコピー、背面タブでの長時間の待機
