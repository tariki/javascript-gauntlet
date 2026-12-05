# 設計書

## アーキテクチャ概要

ゲーム本体(`src/client/`)の実行には影響しない、開発用のツール一式をリポジトリ直下と `scripts/` / `tests/` に追加する。ゲームは引き続き静的配信だけで動く。

```
package.json ──┬─ npm test ──────────── node --test "tests/**/*.test.js"
               │                           └─ tests/unit/scripts/build-assets.test.js
               │                                └─ require('scripts/build-assets.js').buildAll()
               ├─ npm run test:coverage ─ node --test --experimental-test-coverage ...
               ├─ npm run lint ──────── eslint .(eslint.config.js)
               └─ npm run build:assets ─ node scripts/build-assets.js [--check]
```

## コンポーネント設計

### 1. scripts/build-assets.js

**責務**:
- 結合の対象と順序を配列で持つ(旧 `Rakefile` の順序)
- 生成(書き込み)と比較(`--check`)

**実装の要点**:
- CommonJS。関数を `module.exports` で公開し、`require.main === module` のときだけ CLI として動く(テストから読み込めるようにする)
- 公開する関数:
  - `TARGETS`: `[{ output, sources }]`(パスはリポジトリ直下からの相対)
  - `concatSources(target, rootDir)`: 各ソースを `Buffer` で読み `Buffer.concat` で連結する(区切り文字は入れない。既存の生成物が単純連結と一致することを確認済み)
  - `buildAll({ rootDir, check })`: 各ターゲットについて、`check` なら比較して不一致の出力パスを返す。そうでなければ書き込む
- 文字コードの変換を避けるため `Buffer` のまま扱う(バイト単位で一致させる)
- `rootDir` の既定値は `path.resolve(__dirname, '..')`(実行時のカレントディレクトリに依存しない)

### 2. eslint.config.js

**責務**: 新規コードの静的解析

**実装の要点**:
- `docs/architecture.md` の設定例をそのまま使う
- `.steering/` や `.claude/` に JS ファイルはないが、念のため対象外は設定例どおりとし、追加しない(必要になったときに設定例と同時に更新する)

### 3. package.json

**実装の要点**:
- scripts は `docs/development-guidelines.md` の表から `test` / `test:coverage` / `lint` / `build:assets` を写す
- `test:coverage` の除外パターンの波括弧が効くかを実行して確認する。現時点では `src/client/js/coop/` も `src/server/` も存在しないため、集計対象が0件のときの挙動(失敗するかどうか)も確認する

### 4. tests/unit/scripts/build-assets.test.js

**実装の要点**:
- `buildAll({ check: true })` が空配列を返すこと(コミット済みの生成物と一致)
- `--check` の不一致検出: 一時ディレクトリ(`fs.mkdtempSync(os.tmpdir())`)に小さなソースと古い出力を作り、`buildAll({ rootDir, check: true, targets })` が不一致を返し、ファイルを書き換えないこと
- 書き込みモード: 一時ディレクトリで生成した内容が連結結果と一致すること
- そのため `buildAll` は `targets` も引数で受け取れるようにする(既定値は `TARGETS`)

## データフロー

### 生成物の再生成忘れの検出
```
1. 開発者が js/game/key.js を変更
2. npm test → build-assets.test.js が buildAll({ check: true }) を呼ぶ
3. 結合結果と js/game.js が異なる → テスト失敗(再生成を促すメッセージ)
4. npm run build:assets → js/game.js を書き換え → npm test が通る
```

## エラーハンドリング戦略

- ソースファイルがない場合: `fs.readFileSync` の例外をそのまま投げ、CLI では終了コード1でパス付きのメッセージを出す
- `--check` の不一致: 不一致のファイル名と「`npm run build:assets` で再生成してください」を標準エラーに出し、終了コード1
- 未知の引数: 使い方を表示して終了コード1(打ち間違いで書き込みモードになるのを防ぐ)

## テスト戦略

### ユニットテスト
- `buildAll` の比較・書き込み・コミット済み生成物との一致

### 統合テスト
- なし(CLI の動作は手動で `--check` / 書き込み後の `git diff` を確認する)

## 依存ライブラリ

```json
{
  "devDependencies": {
    "@eslint/js": "^9.39.0",
    "eslint": "^9.39.0",
    "globals": "^17.0.0"
  }
}
```

## ディレクトリ構造

```
javascript-gauntlet/
├── package.json            # 新規
├── package-lock.json       # 新規
├── eslint.config.js        # 新規
├── .gitignore              # 新規
├── .devcontainer/devcontainer.json   # 変更(postCreateCommand)
├── scripts/
│   └── build-assets.js     # 新規
└── tests/
    └── unit/scripts/
        └── build-assets.test.js      # 新規
```

## 実装の順序

1. `.gitignore`(`node_modules/` を先に除外する)
2. `package.json` と依存のインストール(`package-lock.json`)
3. `scripts/build-assets.js`
4. テスト
5. `eslint.config.js` と Lint
6. devcontainer
7. 永続ドキュメントの「導入予定」の更新

## セキュリティ考慮事項

- 依存は devDependencies のみで、ブラウザに配信されない(`src/client/` の外)
- `package-lock.json` をコミットし、`npm ci` で固定したバージョンを入れる

## パフォーマンス考慮事項

- 特になし(開発時のみ実行)

## 将来の拡張性

- 中継サーバーの実装時に `ws`、`start` / `relay` / `relay:slow`、ポート 8787 を追加する
- `js/coop/` の追加時は `test:coverage` の集計対象が自動的に入る(`--test-coverage-include`)
