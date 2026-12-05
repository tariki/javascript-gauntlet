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

## フェーズ1: npm と除外設定

- [x] `.gitignore` を作成する(`docs/repository-structure.md` の「除外設定」)
- [x] `package.json` を作成する
  - [x] `private` / `engines` / scripts(`test` / `test:coverage` / `lint` / `build:assets`)
  - [x] devDependencies をインストールし、`package-lock.json` を生成する(`eslint@^9` / `@eslint/js@^9` / `globals`)

## フェーズ2: 結合スクリプトとテスト

- [x] `scripts/build-assets.js` を実装する
  - [x] `TARGETS` / `concatSources` / `buildAll` と CLI(`--check`、未知の引数のエラー)
  - [x] `npm run build:assets` 後に `git diff` が空であることを確認する
  - [x] `--check` が一致時0・不一致時1を返すことを確認する
- [x] `tests/unit/scripts/build-assets.test.js` を実装する
  - [x] コミット済みの生成物と一致するテスト
  - [x] 一時ディレクトリでの比較(不一致検出・書き換えないこと)と書き込みのテスト
- [x] `npm test` が通ることを確認する
- [x] `npm run test:coverage` を実行し、波括弧の除外パターンと集計対象0件のときの挙動を確認する(波括弧の除外は有効。集計対象0件でも成功する。ただしテストから読み込まれないファイルは集計に入らないことが判明 → フェーズ5でドキュメントを訂正)

## フェーズ3: ESLint と devcontainer

- [x] `eslint.config.js` を作成する(`docs/architecture.md` の設定例)
- [x] `npm run lint` がエラー0で終わり、既存コードを検査しないことを確認する
- [x] ES2018 の構文(オブジェクトのスプレッド)が `tests/` でエラーになることを確認する
- [x] `.devcontainer/devcontainer.json` に `postCreateCommand: "npm ci"` を追加する
- [x] (追加)devcontainer に `python3` パッケージを導入する(元イメージは `python3-minimal` のみで `http.server` が動かないことが判明したため。`postCreateCommand` で `apt-get install python3` を実行し、開発サーバーが 200 を返すことを確認)

## フェーズ4: 品質チェックと修正

- [x] すべてのテストが通ることを確認
  - [x] `npm test`(9件すべて成功)
- [x] リントエラーがないことを確認
  - [x] `npm run lint`(エラー0)
- [x] ~~型エラーがないことを確認(`npm run typecheck`)~~(アーキテクチャにより不要: 本プロジェクトは TypeScript を使わず、型は JSDoc で残す方針(`docs/architecture.md`・開発ガイドライン)のため typecheck スクリプトは存在しない)
- [x] ~~ビルドが成功することを確認(`npm run build`)~~(アーキテクチャにより不要: バンドラーを使わない方針。生成物の結合は `npm run build:assets` で行い、`--check` とテストで一致を確認済み)

## フェーズ5: ドキュメント更新

- [x] 永続ドキュメントと CLAUDE.md の「導入予定」の記述を、導入済みに更新する(あわせて Python の記述とカバレッジ集計の前提を訂正)
- [x] 実装後の振り返り（このファイルの下部に記録）

---

## 実装後の振り返り

### 実装完了日
2026-12-05

### 計画と実績の差分

**計画と異なった点**:
- devcontainer の `postCreateCommand` を `npm ci` だけでなく `sudo apt-get update && sudo apt-get install -y --no-install-recommends python3 && npm ci` にした。元イメージ `base:bookworm` には `python3-minimal` しかなく、`http` / `json` モジュールがないため `python3 -m http.server` が動かなかった(`ModuleNotFoundError: No module named 'http'`)。この環境で `python3` を入れたあと、開発サーバーが 200 を返すことを確認した
- `main(args, options)` で `rootDir` / `targets` を受け取れるようにした(検証サブエージェントの推奨。`main` の全分岐を一時ディレクトリでテストするため)

**新たに必要になったタスク**:
- devcontainer への `python3` パッケージの導入(上記)
- ドキュメントの訂正: Python の「追加インストール不要」(architecture.md、development-guidelines.md。後者は PR #2 で「確認済み」と書いたが、`--version` しか確かめておらず誤りだった)と、カバレッジ集計の前提(下記)

**技術的理由でスキップしたタスク**:
- `npm run typecheck` / `npm run build`
  - スキップ理由: TypeScript もバンドラーも使わない方針(`docs/architecture.md`)のため、スクリプト自体が存在しない
  - 代替実装: 型は JSDoc。生成物の結合は `npm run build:assets`(`--check` とテストで一致を検査)

### 学んだこと

**技術的な学び**:
- Node.js v26 の `--test-coverage-include` は、テストから一度も読み込まれないファイルを集計に入れない(ドキュメントの「0%として集計に入る」は誤り)。波括弧の除外パターンは有効で、集計対象0件では成功扱いになる
- `cmp` で既存の `game.js` / `vendor.js` が単純連結とバイト単位で一致することを確認し、`Buffer.concat` で文字コード変換なしに再現できた
- ESLint の `ecmaVersion: 2017` は、オブジェクトのスプレッドを構文エラー(Parsing error)として検出する

**プロセス上の改善点**:
- 「ツールが入っている」ことはバージョン表示ではなく、実際に使うコマンド(`python3 -m http.server`)で確認する
- ドキュメントの前提(カバレッジの挙動など)は、導入時に一時ファイルで実験して確かめると誤りを早く見つけられる

### 次回への改善提案
- `src/client/js/coop/` の最初のモジュールを追加するとき、「Node.jsでテスト可」が ○ のファイルに対応するテストがあるかを機械的に検査するテスト(例: `tests/unit/coop/` のファイル名との突き合わせ)を検討する。読み込まれないファイルがカバレッジから漏れる問題への対策になる
- 中継サーバーの実装時に `ws`、`start` / `relay` / `relay:slow`、ポート 8787 の転送を追加する
- devcontainer を作り直したときに `postCreateCommand` が通ることを、次回のコンテナ再作成時に確認する(今回はコンテナの再作成までは検証していない)
