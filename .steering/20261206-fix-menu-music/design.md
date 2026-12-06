# 設計書

## 方針

`Sounds`(`gauntlet.js`、ES5)の `initialize` で、`document` の `keydown` / `mousedown` / `touchstart` を購読し、`onUserGesture` を呼ぶ。

```javascript
onUserGesture: function() { // browsers block audio until the user interacts - start the menu music on the first key/click/tap
  if (game.is('menu') && this.sounds.menu.audio.paused)
    this.playMenuMusic(); // (play does nothing while muted)
}
```

- ミュートの判定は書かない(`playMenuMusic` が使う `Sounds.play` がミュート中は何もしない)

- `audio.paused` で「鳴っていない」を判定する(拒否された `play()` の後は paused のまま。鳴っていれば何もしない)
- リスナーは外さない(判定は軽く、ミュート解除やゲームオーバー後の復帰も同じ条件で扱える)
- ミュートボタンのクリック: `mousedown` が先に届く。ミュート中なら何もせず、`click` の `onClickMute` が解除と再生を行う。鳴っている状態でミュートにするクリックは、`mousedown` では何もしない(paused でない)
- メニューの 1〜4 キー: `keydown` で BGM が始まり、`keyup` でゲームが始まってゲームの BGM に切り替わる(既存の `playGameMusic` が `stopAllMusic` する)

## テスト

- `tests/integration/gauntlet.test.js`: メニューのキー入力で再生、鳴っていれば再生し直さない、ミュート中・プレイ中は再生しない
