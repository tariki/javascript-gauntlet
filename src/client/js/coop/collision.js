/**
 * Coop.Collision: プレイヤーが関わる衝突の判定(機能設計書の「Map」「射撃によるアイテム破壊」、PRD F1)。
 * gauntlet.js の Map.occupied / onWeaponCollide から呼ばれる。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory();
  else
    (root.Coop = root.Coop || {}).Collision = factory();
})(this, function() {
  'use strict';

  /**
   * 2つの矩形が重なるか。Game.Math.overlap(src/client/js/game/math.js)と同じ式
   * (Node.js でテストできるよう、ブラウザ専用の Game には依存しない)。
   * @returns {boolean}
   */
  function overlap(x1, y1, w1, h1, x2, y2, w2, h2) {
    return !(((x1 + w1 - 1) < x2) ||
             ((x2 + w2 - 1) < x1) ||
             ((y1 + h1 - 1) < y2) ||
             ((y2 + h2 - 1) < y1));
  }

  /**
   * 2つのエンティティの当たり判定(現在位置 + cbox)が重なるか。
   * @param {{ x: number, y: number, cbox: { x: number, y: number, w: number, h: number } }} a
   * @param {{ x: number, y: number, cbox: { x: number, y: number, w: number, h: number } }} b
   * @returns {boolean}
   */
  function overlapCbox(a, b) {
    return overlap(a.x + a.cbox.x, a.y + a.cbox.y, a.cbox.w, a.cbox.h,
                   b.x + b.cbox.x, b.y + b.cbox.y, b.cbox.w, b.cbox.h);
  }

  /**
   * Map.occupied で、プレイヤー p との判定を飛ばすか。
   *
   * @param {object|undefined} mover - 動いている物(武器なら武器自身)。省略時は ignore と同じ扱い
   * @param {object|undefined} ignore - 判定から除く物(武器なら撃ったプレイヤー)
   * @param {object} p - 判定するプレイヤー
   * @returns {boolean} true なら p とは衝突しない
   */
  function skipPlayer(mover, ignore, p) {
    mover = mover || ignore;
    // 判定対象外の状態。x == null はマップ上にいない(レベル開始時の配置前)
    if (!p.joined || p.spectating || p.exiting || p.x == null) return true;
    // 自分自身(武器なら撃った本人)
    if (p === ignore || p === mover) return true;
    // プレイヤーの武器は全プレイヤーをすり抜ける(PRD F1)
    if (mover && mover.weapon && mover.type.player) return true;
    // すでに重なっている相手とは衝突しない(重なって出現しても離れられるようにする。機能設計 A4)。
    // 配置前(マップ外)の mover は重なりようがないため比べない
    if (mover && mover.player && mover.x != null && overlapCbox(mover, p)) return true;
    return false;
  }

  /**
   * 武器が当たった宝が壊れるか。プレイヤーの武器が、壊せる宝(食料・毒・ポーション)に
   * 当たったときだけ壊れる。鍵・金貨とモンスターの武器では壊れない(PRD F1)。
   *
   * @param {{ type: { player?: boolean } }} weapon
   * @param {{ treasure?: boolean, type?: { shootable?: boolean } }} entity
   * @returns {boolean}
   */
  function destroysTreasure(weapon, entity) {
    return Boolean(weapon.type.player && entity.treasure && entity.type.shootable);
  }

  return { overlap, overlapCbox, skipPlayer, destroysTreasure };
});
