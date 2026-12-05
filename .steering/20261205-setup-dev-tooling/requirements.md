# 要求内容

## 概要

フェーズ1の実装に入る前に、npm・テスト(`node:test`)・Lint(ESLint)・結合スクリプト(`scripts/build-assets.js`)の開発基盤を整える。永続ドキュメントで「導入予定」としている項目のうち、中継サーバーに依存しないものを導入する。

## 背景

- `package.json` がなく、`npm test` / `npm run lint` を実行できない。フェーズ1で追加する `src/client/js/coop/` のロジックをテストする土台がない
- `js/game.js` / `js/vendor.js` の再生成は手作業の連結で、再生成忘れを検出できない
- devcontainer の作成時に依存がインストールされない

## 実装対象の機能

### 1. npm パッケージ定義(`package.json` / `package-lock.json`)
- `private: true`、`engines.node: ">=24"`、`"type": "module"` は入れない
- devDependencies: `eslint`(^9)、`@eslint/js`(^9)、`globals`(最新メジャー)
- npm scripts: `test` / `test:coverage` / `lint` / `build:assets`(内容は `docs/development-guidelines.md` の「npm スクリプト」)

### 2. ESLint 設定(`eslint.config.js`)
- `docs/architecture.md` の「モジュール形式」にある設定例のとおり
- 既存コード(`gauntlet.js`、`js/game/`)と生成物は対象外

### 3. 結合スクリプト(`scripts/build-assets.js`)
- 旧 `Rakefile` と同じ順序で `js/game.js` / `js/vendor.js` を生成する
- `--check` で書き込まずに比較し、不一致なら終了コード1

### 4. テスト(`tests/unit/scripts/build-assets.test.js`)
- 結合結果がコミットされている生成物と一致することを `npm test` で検査する

### 5. 除外設定(`.gitignore`)と devcontainer
- `.gitignore` は `docs/repository-structure.md` の「除外設定」のとおり
- `.devcontainer/devcontainer.json` に `postCreateCommand: "npm ci"` を追加する

## 受け入れ条件

### npm パッケージ定義
- [ ] `npm ci` が成功する
- [ ] `package.json` に `"type"` がなく、`private: true`、`engines.node: ">=24"` がある

### ESLint
- [ ] `npm run lint` がエラー0で終わる
- [ ] 既存コード(`gauntlet.js`、`js/game/`、`game.js`、`vendor.js`)は検査されない
- [ ] `tests/` 等で ES2018 以降の構文(オブジェクトのスプレッドなど)を使うとエラーになる

### 結合スクリプト
- [ ] `npm run build:assets` を実行しても `git diff` が空(既存の生成物と一致)
- [ ] `node scripts/build-assets.js --check` は一致時に終了コード0、不一致時に1を返し、ファイルを書き換えない

### テスト
- [ ] `npm test` が成功する
- [ ] `npm run test:coverage` が実行でき、除外パターンの波括弧が解釈されることを確認する

### devcontainer / .gitignore
- [ ] `devcontainer.json` に `postCreateCommand: "npm ci"` がある
- [ ] `node_modules/` と `coverage/` が Git の追跡対象にならない

## 成功指標

- 以後の作業で `npm test` / `npm run lint` を品質チェックとして使える
- `js/game/` を変更したときの再生成忘れを `npm test` で検出できる

## スコープ外

以下はこの作業では実装しません(中継サーバーの実装時に追加する):

- `ws` の依存追加
- npm scripts の `start` / `relay` / `relay:slow`(`src/server/relay.js` が存在しないため)
- devcontainer のポート 8787 の転送
- `typecheck` / `build` スクリプト(本プロジェクトは TypeScript もバンドラーも使わない。型は JSDoc で残す方針)

## 参照ドキュメント

- `docs/architecture.md` - 技術スタック、モジュール形式(ESLint 設定)、テスト戦略、依存関係管理
- `docs/repository-structure.md` - scripts/、tests/、package.json、.devcontainer/、除外設定
- `docs/development-guidelines.md` - npm スクリプト、開発環境セットアップ
