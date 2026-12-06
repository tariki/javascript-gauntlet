/**
 * Coop.Camera: 共有カメラ(機能設計 A2、PRD F3)。
 * ビューポートを参加プレイヤー(観戦中を除く)の重心に追従させ、誰かが画面外に出てしまう移動を判定する。
 * 毎フレーム呼ばれるため、結果は引数の out か作業用オブジェクトに書き込み、配列・オブジェクトを作らない。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory();
  else
    (root.Coop = root.Coop || {}).Camera = factory();
})(this, function() {
  'use strict';

  const work = { center: { x: 0, y: 0 }, view: { x: 0, y: 0 } };   // 作業用(関数の中だけで使う)

  /**
   * カメラの対象か。参加中かつ観戦中でない(出口アニメーション中・レベル移動待ちも含む)。
   * 配置前(x == null、マップ外)は除く。
   */
  function isTarget(p) {
    return Boolean(p.joined && !p.spectating && p.x != null);
  }

  /**
   * 対象の座標の平均(重心)。
   * @param {Array<object>} players - スロット順
   * @param {number} idx - (nx, ny) にいるとみなすプレイヤーの添字。-1 なら全員が現在位置
   * @param {number} nx
   * @param {number} ny
   * @param {{ x: number, y: number }} out
   * @returns {boolean} 対象がいなければ false(out は変えない)
   */
  function centroid(players, idx, nx, ny, out) {
    let x = 0;
    let y = 0;
    let count = 0;
    for (let n = 0; n < players.length; n++) {
      const p = players[n];
      if (isTarget(p)) {
        x += (n === idx) ? nx : p.x;
        y += (n === idx) ? ny : p.y;
        count++;
      }
    }
    if (count === 0) return false;
    out.x = x / count;
    out.y = y / count;
    return true;
  }

  /**
   * ビューポートの左上をマップ端にクランプする(既存の Viewport.move と同じ式)。
   * @returns {{ x: number, y: number }} out
   */
  function clamp(x, y, mapW, mapH, viewW, viewH, out) {
    out.x = Math.max(0, Math.min(mapW - viewW - 1, x));
    out.y = Math.max(0, Math.min(mapH - viewH - 1, y));
    return out;
  }

  /** players[idx] を (nx, ny) に動かしたときのビューポートの左上(重心を中心にし、マップ端でクランプ)。対象がいなければ false */
  function viewAfterMove(players, idx, nx, ny, mapW, mapH, viewW, viewH, out) {
    if (!centroid(players, idx, nx, ny, work.center)) return false;
    clamp(work.center.x - viewW / 2, work.center.y - viewH / 2, mapW, mapH, viewW, viewH, out);
    return true;
  }

  /** 区間 [a, a + len) が [v, v + vlen) からはみ出す長さ */
  function outside(a, len, v, vlen) {
    return Math.max(0, v - a) + Math.max(0, (a + len) - (v + vlen));
  }

  /**
   * players[idx] を (nx, ny) に動かしたときのビューポートに対し、対象全員の当たり判定(cbox)がはみ出すピクセル数の合計。
   * @returns {number} 対象がいなければ 0
   */
  function overflow(players, idx, nx, ny, mapW, mapH, viewW, viewH) {
    const view = work.view;
    if (!viewAfterMove(players, idx, nx, ny, mapW, mapH, viewW, viewH, view)) return 0;
    let total = 0;
    for (let n = 0; n < players.length; n++) {
      const p = players[n];
      if (isTarget(p)) {
        const x = (n === idx) ? nx : p.x;
        const y = (n === idx) ? ny : p.y;
        total += outside(x + p.cbox.x, p.cbox.w, view.x, viewW) +
                 outside(y + p.cbox.y, p.cbox.h, view.y, viewH);
      }
    }
    return total;
  }

  /**
   * players[idx] を (nx, ny) に動かしてよいか(誰かを画面外に出さないか)。
   * 移動前に全員が収まっていれば、移動後も全員が収まるときだけ真。
   * 移動前から誰かがはみ出していれば(途中参加の直後など)、はみ出しの合計が増えない移動を許す(誰も動けなくなるのを防ぐ)。
   *
   * @param {Array<object>} players - スロット順(x, y, cbox, joined, spectating を持つ)
   * @param {number} idx - 動くプレイヤーの添字
   * @param {number} nx - 移動先の x(ピクセル)
   * @param {number} ny - 移動先の y(ピクセル)
   * @param {number} mapW - マップの幅(ピクセル)
   * @param {number} mapH - マップの高さ(ピクセル)
   * @param {number} viewW - ビューポートの幅(ピクセル。ズームで小数になりうる)
   * @param {number} viewH - ビューポートの高さ(ピクセル)
   * @returns {boolean}
   */
  function fitsAfterMove(players, idx, nx, ny, mapW, mapH, viewW, viewH) {
    const after = overflow(players, idx, nx, ny, mapW, mapH, viewW, viewH);
    if (after === 0) return true;
    return after <= overflow(players, -1, 0, 0, mapW, mapH, viewW, viewH);
  }

  return { isTarget, centroid, clamp, overflow, fitsAfterMove };
});
