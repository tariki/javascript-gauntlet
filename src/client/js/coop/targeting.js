/**
 * Coop.Targeting: モンスターが追跡するプレイヤーの選択(機能設計 A1、PRD F1)。
 * 画面付近のモンスターごとに毎フレーム呼ばれるため、配列を作らない。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory();
  else
    (root.Coop = root.Coop || {}).Targeting = factory();
})(this, function() {
  'use strict';

  /**
   * 条件を満たすプレイヤーのうち、(x, y) からのチェビシェフ距離が最小のものを返す。
   * 距離は既存の nuke と同じ max(|dx|, |dy|)。同距離なら配列の先頭(スロット番号の小さい方)。
   *
   * @param {Array<object>} players - スロット順のプレイヤー
   * @param {number} x
   * @param {number} y
   * @param {function(object): boolean} isCandidate
   * @returns {object|null}
   */
  function nearest(players, x, y, isCandidate) {
    let best = null;
    let bestDistance = Infinity;
    for (let n = 0; n < players.length; n++) {
      const p = players[n];
      if (isCandidate(p)) {
        const distance = Math.max(Math.abs(p.x - x), Math.abs(p.y - y));
        if (distance < bestDistance) {
          bestDistance = distance;
          best = p;
        }
      }
    }
    return best;
  }

  function isActive(p)  { return p.active(); }
  function isVisible(p) { return p.joined && !p.spectating; }

  /**
   * 最も近い操作可能なプレイヤー(追跡・攻撃の対象)。
   * @param {Array<{ x: number, y: number, active: function(): boolean }>} players
   * @param {number} x
   * @param {number} y
   * @returns {object|null} いなければ null
   */
  function nearestActive(players, x, y) {
    return nearest(players, x, y, isActive);
  }

  /**
   * 最も近い表示中のプレイヤー(参加中かつ観戦中でない。出口中を含む)。
   * 操作可能なプレイヤーがいないとき、モンスターが離れる(away)基準に使う。
   * @param {Array<{ x: number, y: number, joined: boolean, spectating: boolean }>} players
   * @param {number} x
   * @param {number} y
   * @returns {object|null} いなければ null
   */
  function nearestVisible(players, x, y) {
    return nearest(players, x, y, isVisible);
  }

  return { nearestActive, nearestVisible };
});
