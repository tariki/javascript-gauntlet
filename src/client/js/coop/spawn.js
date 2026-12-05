/**
 * Coop.Spawn: 初期配置・途中参加の空きマス探索(機能設計 A4)。
 * 盤面の知識は持たず、マスが空いているかは呼び出し側の isFree で判定する。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory();
  else
    (root.Coop = root.Coop || {}).Spawn = factory();
})(this, function() {
  'use strict';

  /**
   * 基準タイルから、チェビシェフ距離 0, 1, ..., radius の順に空きタイルを探す。
   * 同じ距離のタイル(リング)は、上の行から順に、各行は左から右に調べる。
   *
   * @param {number} tx - 基準タイルの x
   * @param {number} ty - 基準タイルの y
   * @param {number} radius - 最大距離(タイル)
   * @param {function(number, number): boolean} isFree - タイル (tx, ty) が空いているか。
   *   範囲外のタイルでも呼ばれるため、範囲外なら false を返すこと
   * @returns {{ tx: number, ty: number }} 見つからなければ基準タイル
   */
  function findFreeSpot(tx, ty, radius, isFree) {
    for (let d = 0; d <= radius; d++) {
      for (let dy = -d; dy <= d; dy++) {
        // リングの上下の行は全マス、それ以外の行は左右の端の2マスだけ
        const step = (dy === -d || dy === d) ? 1 : Math.max(1, 2 * d);
        for (let dx = -d; dx <= d; dx += step) {
          if (isFree(tx + dx, ty + dy))
            return { tx: tx + dx, ty: ty + dy };
        }
      }
    }
    return { tx, ty };
  }

  return { findFreeSpot };
});
