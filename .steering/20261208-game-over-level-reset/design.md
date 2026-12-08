# 設計: ゲームオーバー時に開始レベルを Dungeon One に戻す

## 変更内容

- `gauntlet.js`
  - 定数 `DUNGEON_ONE = 8` を追加する(`onwin` の `saveLevel(8)` もこれを使う)
  - `onlose`: ゲスト以外で、`this.map.nlevel > DUNGEON_ONE` なら `saveLevel(DUNGEON_ONE)`。Dungeon One 自体は保存済みの値が8なので保存し直さない。練習用レベルは条件から外れる

## テスト

- `tests/integration/gauntlet.test.js`: Dungeon Two(nlevel 9)でのゲームオーバーで8になる。Training Three(nlevel 3)では3のまま
- `tests/integration/gauntlet-online.test.js`: ゲームオーバーでホストは8、ゲストは9のまま。再開始は nlevel 8 から
  - Dungeon One は開始時にヘルプが出るため、テストの `start` ヘルパーでヘルプを閉じる(vm では `setTimeout` がスタブで自動再開しない)

## ドキュメント

- PRD F7 の開始レベルの下に受け入れ条件を追加
- functional-design(開始レベル、ゲームバランスの確認手順)、architecture(ゲスト・ホストの差の表の `saveLevel`)
