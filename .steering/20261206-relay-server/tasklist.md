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

## フェーズ1: 共有の定義

- [x] `protocol.js` と `tests/unit/coop/protocol.test.js`、`index.html` への追加と `index-html.test.js` の `?v=` の検査

## フェーズ2: 中継サーバーの部品

- [x] `settings.js` と `tests/unit/server/settings.test.js`
- [x] `rate-limiter.js` と `tests/unit/server/rate-limiter.test.js`
- [x] `room-manager.js` と `tests/unit/server/room-manager.test.js`
- [x] `message-router.js` と `tests/unit/server/message-router.test.js`(偽の接続 `tests/helpers/fake-connection.js`)

## フェーズ3: サーバー本体と起動

- [x] `relay.js`(HTTP・upgrade・ping・タイマー・直接実行)
- [x] `package.json` の `ws` と `start` / `relay` / `relay:slow`、devcontainer の 8787 番ポート

## フェーズ4: 統合テスト

- [x] `tests/integration/relay.test.js`: 部屋の作成から破棄までの流れ、エラー、濫用対策、死活確認、空室の自動終了、`TRUSTED_PROXY_HOPS`
- [x] 10部屋 × 4接続・20Hz の中継遅延(p95 10ms 以内)
- [x] 手動で `npm run relay` を起動し、`/healthz` とログを確認する

## フェーズ5: 品質チェックと修正

- [x] すべてのテストが通ることを確認
  - [x] `npm test`
  - [x] `npm run test:coverage`(80% 以上。全体で行 98.77%、src/server/ は relay.js を含めすべて 100%、protocol.js 97.83%)
- [x] リントエラーがないことを確認
  - [x] `npm run lint`
- [x] ~~型エラーがないことを確認(`npm run typecheck`)~~(アーキテクチャにより不要: TypeScript を使わず型は JSDoc で残す方針のため、typecheck スクリプトは存在しない)
- [x] ~~ビルドが成功することを確認(`npm run build`)~~(アーキテクチャにより不要: バンドラーを使わない方針。`js/game/` は変更しないため `build:assets` も不要)

## フェーズ6: ドキュメント更新

- [x] 永続ドキュメントを更新する(CLAUDE.md・README の中継サーバー、`protocol.js` の現在の範囲、npm スクリプト、設計との差分)
- [x] PRD のチェック(F6・F7 はブラウザ側が揃うまでチェックしないことを確認)
- [x] 実装後の振り返り（このファイルの下部に記録）

---

## 実装後の振り返り

### 実装完了日
2026-12-06

### 計画と実績の差分

**計画と異なった点**:
- `ROOM_IDLE_MINUTES` は分単位の整数のため、統合テストで短くできるよう `ROOM_IDLE_MS`(`createRelayServer(options)` でだけ上書きできる)を足した
- 部屋の「ゲーム開始」は中継サーバーから見えない(`relay` の中身を解釈しない)ため、ホストの最初の SNAPSHOT で始まったとみなした
- `ws` を `^8.23.0`(`docs/architecture.md` の依存関係管理の書き方)で dependencies に入れた
- ESLint の `ecmaVersion: 2017` では Unicode プロパティのエスケープ(`\p{Cc}`)を正規表現リテラルで書けないため、`new RegExp` の文字列で書いた。`catch` の引数も省略できないため、使わない引数は `eslint-disable-next-line` にした
- 統合テストの待ちに上限がなく、安全策を壊すとテストが失敗せずに止まった → 切断待ち(`waitClosed`)に上限を付け、describe に timeout を付けた

**新たに必要になったタスク**(implementation-validator の指摘で追加・修正):
- [高] 不正なハンドシェイク(`Sec-WebSocket-Key` の誤りなど)で、IP ごとの接続数の枠が戻らず、以後その IP は 503 になった(ws はコールバックも close イベントも出さない) → アップグレードが完了しなかったソケットの close で枠を戻す
- 参加の失敗の上限を超えても、正しいコードなら参加できた(切断するだけ) → 上限に達した IP の `join_room` は部屋を探さずに `RATE_LIMITED`
- 部屋が閉じた直後に届くゲストの INPUT・relay で、ゲストが `INVALID_MESSAGE` で切断された → 一度部屋に入った接続からのものは黙って捨てる
- 違反で切断するとき、相手が close を返すまで(最大約30秒)部屋に残った → すぐに部屋から外す
- 部屋を出た後の接続が枠を占有し続けた → 部屋に入らないまま 10〜20秒で切断
- `reject` を `socket.end`、起動時の listen の失敗と SIGTERM の強制終了、ドキュメント(`protocol.js` の行の重複、ping の最悪約60秒、ログに部屋コードが出ること)
- 回帰テスト: 不正なハンドシェイク、上限後の正しいコード、閉じた部屋への INPUT、違反時の即時退出、部屋を出た接続の切断

**技術的理由でスキップしたタスク**:
- typecheck / build(フェーズ5に理由を記載)

**対応を見送った指摘**:
- ping / pong の制御フレームがレート制限の対象外(1フレーム最大125バイトで、`ws` が応答するだけ)
- `LATENCY_MS` の遅延送信が `room_closed` などに追い越される(開発・テスト専用)
- 負荷テストはクライアントとサーバーが同じプロセス(devcontainer で安定して p95 は数 ms。CI で不安定になったら閾値か実行条件を見直す)

### 学んだこと

**技術的な学び**:
- `ws` の `handleUpgrade` は、ハンドシェイクが不正なときに何も通知せずソケットを閉じる。upgrade の前に数えた資源は、ソケットの close で戻す必要がある
- 総当たり対策は「失敗したら切断」では足りず、「上限に達したら試させない」にする必要がある(切断しても接続し直せる)
- 非同期の切断を待つテストには必ず上限を付ける(壊したときにテストが止まって気づけない)

**プロセス上の改善点**:
- 安全策をわざと壊す確認(初回15か所 + 修正後5か所)で、すべてテストが検出することを確かめた

### 次回への改善提案
- 段階2(ロビー、F7): `relay-url.js`(`?relay=` は localhost のときだけ)、部屋の作成・参加の画面、`lobby_state` / `select_character`。クライアントは `room_closed` の後の切断を「接続が切れました」と表示しない
- 段階3(F6): `protocol.js` に SNAPSHOT / INPUT のエンコード・デコードと `SOUND` / `FX` の番号表を追加する(`PROTOCOL_VERSION` は最初のブラウザ実装までは 1 のまま)
- 段階5: ホスティング先を `docs/architecture.md` の選定基準で決め、`TRUSTED_PROXY_HOPS` と `ALLOWED_ORIGINS` を本番用に設定する。本番の PaaS で中継遅延と参加の応答時間を1回測る
