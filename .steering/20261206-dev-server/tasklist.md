# タスクリスト

## フェーズ1: 実装

- [x] `scripts/dev-server.js` と `tests/unit/scripts/dev-server.test.js`
- [x] `package.json` に `dev` を追加する

## フェーズ2: 品質チェック

- [x] `npm test`
- [x] `npm run lint`
- [x] `npm run dev` で起動し、curl でヘッダーと配信内容を確かめる

## フェーズ3: ドキュメント

- [x] CLAUDE.md・README・永続ドキュメント・devcontainer の表示名を更新する
- [x] 実装後の振り返り(このファイルの下部に記録)

---

## 実装後の振り返り

### 実装完了日
2026-12-06

### 計画と実績の差分
- 計画では `npm start` で起動する予定だったが、`npm start` は永続ドキュメントで中継サーバー(PaaS の起動コマンド)に予約済みだったため `npm run dev` にした。ドキュメントの更新中に気づいたので、計画時に npm スクリプト表を確認すべきだった
- パストラバーサルのテストで、`fetch` も `new URL` も `..` と `%2e%2e` を送る前・解釈時に正規化することが分かった。実際に root の外を指しうるのは `..%2f`(正規化の後にデコードされる)で、これを生の HTTP リクエストでテストした

### 学んだこと
- WHATWG URL の正規化で `%2e%2e` は `..` と同じに扱われ、取り除かれる。`%2f` は正規化の対象外のため、デコード後のパスを root と比較する確認が必要
- `startsWith(root)` だけでは隣のディレクトリ(`client-other`)を通してしまうため、`root + path.sep` と比べる

### 次回への改善提案
- ブラウザ確認では `npm run dev` を使う。古い JS が使われていないかは `Gauntlet.toString().includes('<新しい関数名>')` で確かめる(開発ガイドラインの手動回帰チェックに記載)
- devcontainer のポート転送の表示名を変えたため、次に devcontainer を作り直したときに反映される(作り直さなくても動作には影響しない)

