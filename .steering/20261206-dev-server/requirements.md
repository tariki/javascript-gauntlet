# 要求内容

## 概要

ブラウザにキャッシュさせない開発サーバーを `scripts/dev-server.js` として追加し、`npm run dev` で起動できるようにする。

## 背景

- F3 のブラウザ確認で、古い `gauntlet.js` がブラウザのキャッシュから使われ、F3 前の動き(カメラが1人目だけを追う)を不具合と誤認した
- `<script>` の `?v=` は `PROTOCOL_VERSION` を上げるまで変えない決まりのため、開発中にファイルを書き換えても古い版が残りやすい
- 既存の `python3 -m http.server` はキャッシュを止めるヘッダーを返さない

## 受け入れ条件

- [ ] `npm run dev` で `src/client/` を 8000番ポートで配信する(ポートは引数で変えられる)
- [ ] すべての応答に `Cache-Control: no-store` を付ける
- [ ] ゲームのアセット(html / js / css / png / ogg / mp3 / json など)を正しい Content-Type で返す
- [ ] `src/client/` の外のファイルは返さない(`..` やエンコードした `%2e%2e` を含むパス)
- [ ] `/` は `index.html` を返し、存在しないファイルは 404
- [ ] 依存パッケージを追加しない(Node.js の標準モジュールのみ)
- [ ] CLAUDE.md・README・永続ドキュメント・devcontainer のポート転送の表示名を新しい起動方法に合わせる

## スコープ外

- 本番配信(任意の静的ホスティング。既存どおり)
- ファイル変更の自動再読み込み(ライブリロード)
- devcontainer からの `python3` の削除(任意の静的サーバーで動く方針のまま。`python3 -m http.server` も使える)
