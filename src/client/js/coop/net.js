/**
 * Coop.NullNet: ポート game.net のローカル用の実装(docs/architecture.md の「ポート game.net」)。
 * 何も送らず、レベルの読み込みも待たない。ホスト・ゲストの実装は HostSession / GuestSession が提供する。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory();
  else
    (root.Coop = root.Coop || {}).NullNet = factory();
})(this, function() {
  'use strict';

  return Object.freeze({
    addCue() {},
    onLevelLoaded(map, proceed) { proceed(); },
    afterDraw() {},
  });
});
