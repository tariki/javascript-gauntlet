/**
 * Coop.config: マルチプレイ用の定数。
 * FPS / TILE / VIEWPORT は gauntlet.js の定数の複製で、起動時に一致を確認する
 * (gauntlet.js の定数はクロージャ内にあり、ロジック層から参照できないため)。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory();
  else
    (root.Coop = root.Coop || {}).config = factory();
})(this, function() {
  'use strict';

  const FPS = 60;

  return Object.freeze({
    FPS,
    TILE: 32,
    VIEWPORT: Object.freeze({ TW: 24, TH: 24 }),
    TEAM: Object.freeze({
      INITIAL_LIVES: 5,
      MAX_LIVES: 9,
      EXTRA_LIFE_SCORE: 10000,
      RESPAWN_INVULNERABLE_FRAMES: 2 * FPS,
      SPAWN_SEARCH_RADIUS: 10,           // 空きマス探索の最大距離(タイル。機能設計 A4)
    }),
    UI: Object.freeze({
      NOTICE_FRAMES: 2 * FPS,            // 「EXTRA LIFE!」などの通知を表示するフレーム数(PRD F5)
    }),
    MAX_PLAYERS: 4,
  });
});
