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
      COPIED_MS: 2000,                   // 招待URLのコピー後に「COPIED!」を表示する時間(ミリ秒)
    }),
    NET: Object.freeze({
      PING_INTERVAL_MS: 10000,           // クライアントの ping の間隔(docs/architecture.md の死活確認)
      RECEIVE_TIMEOUT_MS: 30000,         // 最後の受信からこの時間たったら「接続が切れました」
      REQUEST_TIMEOUT_MS: 10000,         // 接続・部屋の作成/参加の応答を待つ時間
      LEVEL_READY_TIMEOUT_MS: 15000,     // ホストがゲストのレベルの読み込み(level_ready)を待つ上限(UC6)
      SNAPSHOT_INTERVAL_FRAMES: 3,       // スナップショットの送信間隔(20Hz)
      SLOW_SNAPSHOT_INTERVAL_FRAMES: 6,  // 勝敗の演出中(lost / won)の送信間隔(10Hz)
      UNSTABLE_MS: 2000,                 // ゲストにスナップショットがこの時間届かなければ「通信が不安定です」(機能設計書 A5)
      PERF_PING_INTERVAL_MS: 5000,       // ?perf=1 のゲストがホストまでの往復遅延を測る間隔(perf_ping)
      PERF_REPORT_MS: 60000,             // ?perf=1 の集計をコンソールに出す間隔(docs/architecture.md の性能要件は1分間)
    }),
    MAX_PLAYERS: 4,
  });
});
