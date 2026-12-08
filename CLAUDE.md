# プロジェクトメモリ

## 技術スタック

- 開発環境: devcontainer
- 言語: 素のJavaScript(トランスパイル・バンドラーなし) + HTML5 Canvas + CSS
  - 既存コード(`src/client/js/gauntlet.js`、`src/client/js/game/`): ES5。周囲の書き方に合わせ、`class` やアロー関数を混ぜない
  - 新規コード(`src/client/js/coop/`、`src/server/`、`scripts/`、`tests/`): ES2017(`class` / `const` / `async` など)。ES Modules は使わない(`docs/architecture.md` のモジュール形式)
- 実行環境: ブラウザのみ(100%クライアントサイド)。任意の静的Webサーバーで動作する
- パッケージマネージャー: npm(開発用の依存と、中継サーバーの `ws`。`package.json` / `package-lock.json`)。ブラウザ用のサードパーティライブラリは npm で入れず `src/client/js/game/vendor/` に同梱する(`docs/architecture.md`)
- テスト: `node:test`(`npm test`)と ESLint(`npm run lint`)。ゲーム本体はブラウザでの動作確認

詳細な技術選定・ディレクトリ構成は `docs/architecture.md` と `docs/repository-structure.md` を参照。

### 主なファイル構成

- `src/client/` - ブラウザに配信するゲーム本体(静的配信のルート。外のファイルを参照しない)
  - `index.html` - エントリーポイント
  - `js/gauntlet.js` - ゲーム本体(直接編集してよい。リロードで即反映)
  - `js/game/*.js` - 汎用ゲームエンジンの分割ソース → `js/game.js` に結合
  - `js/game/vendor/*.js` - サードパーティライブラリ → `js/vendor.js` に結合
  - `css/` `images/` `sounds/` `levels/` - アセット(リロードで即反映)
- `src/server/` - 中継サーバー(Node.js + `ws`。`npm run relay` で `ws://localhost:8787/ws`。`src/client/js/coop/protocol.js` と `config.js` だけを共有する)

### 開発サーバーと結合ファイルの再生成

```bash
# 開発サーバー起動(devcontainerでは8000番ポートを転送済み)
npm run dev

# 中継サーバー起動(オンライン用。8787番ポートを転送済み。relay:slow は往復遅延を約150ms 増やす)
npm run relay
```

- オンラインの確認: 両方を起動し、タブを2つ開いて一方で H(部屋を作る)、もう一方で J か招待URL(`?room=CODE`)で参加する。全員がキャラクターを選んだら、ホストが S で開始する。localhost で開いたときだけ `?relay=ws://...` で接続先を変えられる(`src/client/js/coop/relay-url.js`)

- `npm run dev`(`scripts/dev-server.js`)は `src/client/` を配信し、すべての応答に `Cache-Control: no-store` を付ける。`<script>` の `?v=` は `PROTOCOL_VERSION` を上げるまで変えないため、キャッシュする静的サーバー(`python3 -m http.server` など)では書き換えた JS が反映されないことがある

- `src/client/js/game/` や `src/client/js/game/vendor/` を変更した場合、`js/game.js` / `js/vendor.js` の再生成が必要
- 再生成は `npm run build:assets`(`scripts/build-assets.js`)で行う。以下の順序で単純に連結する(旧 `Rakefile` の定義)。再生成忘れは `npm test` で検出される
  - `vendor.js`: stats.js → sizzle.js → animator.js → audio-fx.js → state-machine.js
  - `game.js`: base.js → game.js → pubsub.js → dom.js → key.js → math.js
- `js/game.js` / `js/vendor.js` は生成物のため直接編集しない

## スペック駆動開発の基本原則

### 基本フロー

1. **ドキュメント作成**: 永続ドキュメント(`docs/`)で「何を作るか」を定義
2. **作業計画**: ステアリングファイル(`.steering/`)で「今回何をするか」を計画
3. **実装**: tasklist.mdに従って実装し、進捗を随時更新
4. **検証**: テストと動作確認
5. **更新**: 必要に応じてドキュメント更新

### 重要なルール

#### ドキュメント作成時

**1ファイルずつ作成し、必ずユーザーの承認を得てから次に進む**

承認待ちの際は、明確に伝える:
```
「[ドキュメント名]の作成が完了しました。内容を確認してください。
承認いただけたら次のドキュメントに進みます。」
```

#### 実装前の確認

新しい実装を始める前に、必ず以下を確認:

1. CLAUDE.mdを読む
2. 関連する永続ドキュメント(`docs/`)を読む
3. Grepで既存の類似実装を検索
4. 既存パターンを理解してから実装開始

#### ステアリングファイル管理

作業ごとに `.steering/[YYYYMMDD]-[タスク名]/` を作成:

- `requirements.md`: 今回の要求内容
- `design.md`: 実装アプローチ
- `tasklist.md`: 具体的なタスクリスト

命名規則: `20250115-add-user-profile` 形式

#### ステアリングファイルの管理

**作業計画・実装・検証時は`steering`スキルを使用してください。**

- **作業計画時**: `Skill('steering')`でモード1(ステアリングファイル作成)
- **実装時**: `Skill('steering')`でモード2(実装とtasklist.md更新管理)
- **検証時**: `Skill('steering')`でモード3(振り返り)

詳細な手順と更新管理のルールはsteeringスキル内に定義されています。

## ディレクトリ構造

### 永続的ドキュメント(`docs/`)

アプリケーション全体の「何を作るか」「どう作るか」を定義:

#### 下書き・アイデア（`docs/ideas/`）
- 壁打ち・ブレインストーミングの成果物
- 技術調査メモ
- 自由形式（構造化は最小限）
- `/setup-project`実行時に自動的に読み込まれる

#### 正式版ドキュメント
- **product-requirements.md** - プロダクト要求定義書
- **functional-design.md** - 機能設計書
- **architecture.md** - 技術仕様書
- **repository-structure.md** - リポジトリ構造定義書
- **development-guidelines.md** - 開発ガイドライン
- **glossary.md** - ユビキタス言語定義

### 作業単位のドキュメント(`.steering/`)

特定の開発作業における「今回何をするか」を定義:

- `requirements.md`: 今回の作業の要求内容
- `design.md`: 変更内容の設計
- `tasklist.md`: タスクリスト

## 開発プロセス

### 初回セットアップ

1. このテンプレートを使用
2. `/setup-project` で永続的ドキュメント作成(対話的に6つ作成)
3. `/add-feature [機能]` で機能実装

### 日常的な使い方

**基本は普通に会話で依頼してください:**

```bash
# ドキュメントの編集
> PRDに新機能を追加してください
> architecture.mdのパフォーマンス要件を見直して
> glossary.mdに新しいドメイン用語を追加

# 機能追加(定型フローはコマンド)
> /add-feature ユーザープロフィール編集

# 詳細レビュー(詳細なレポートが必要なとき)
> /review-docs docs/product-requirements.md
```

**ポイント**: スペック駆動開発の詳細を意識する必要はありません。Claude Codeが適切なスキルを判断してロードします。

## ドキュメント管理の原則

### 永続的ドキュメント(`docs/`)

- 基本設計を記述
- 頻繁に更新されない
- プロジェクト全体の「北極星」

### 作業単位のドキュメント(`.steering/`)

- 特定の作業に特化
- 作業ごとに新規作成
- 履歴として保持