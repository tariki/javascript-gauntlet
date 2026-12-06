# 設計書

## `scripts/dev-server.js`(ES2017・CommonJS)

```javascript
createServer({ root })  // http.Server を返す(listen は呼び出し側。テストではポート 0)
resolvePath(root, urlPath)  // 配信するファイルの絶対パス。root の外なら null
main(args)  // `--port N`(既定 8000)で listen し、URL を表示する
```

- URL のパス部分だけを使う(クエリの `?v=1` は無視)。`decodeURIComponent` に失敗したら 400
- `path.resolve(root, '.' + パス)` が `root` 自身か `root + path.sep` で始まらなければ null(→ 403)。`/` で終わるパスは `index.html` を足す
- ディレクトリは `index.html` を探す。ファイルがなければ 404
- Content-Type は拡張子の表(`.html` `.js` `.css` `.png` `.jpg` `.gif` `.ico` `.svg` `.ogg` `.mp3` `.wav` `.json` `.txt`)、それ以外は `application/octet-stream`
- すべての応答(エラーを含む)に `Cache-Control: no-store`
- GET / HEAD 以外は 405
- 1行のアクセスログ(`GET /js/gauntlet.js 200`)を標準出力に出す
- 待ち受けは全インターフェース(`0.0.0.0` 相当、devcontainer のポート転送のため。python の `http.server` と同じ)

## `package.json`

- `npm start` は中継サーバー用に予約済み(`docs/development-guidelines.md` の npm スクリプト表。PaaS の起動コマンド)のため、`npm run dev` にする

- `"dev": "node scripts/dev-server.js"`

## テスト(`tests/unit/scripts/dev-server.test.js`)

- `resolvePath`: `/` → index.html、クエリ付き、`..` と `%2e%2e` は null
- サーバー(ポート 0 で起動し `fetch`): 200 と Content-Type と `Cache-Control: no-store`、404、403(エンコードした `..`)、405、`?v=1` 付き
- `main`: `--port` の解釈

## ドキュメント

- CLAUDE.md、README.md、`docs/development-guidelines.md`、`docs/architecture.md`、`docs/repository-structure.md` の起動コマンドを `npm run dev` にし、キャッシュしない理由を書く
- `.devcontainer/devcontainer.json` のポート 8000 の表示名を `Game (npm run dev)` に
