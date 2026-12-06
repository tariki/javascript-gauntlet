/**
 * Coop.Join: 途中参加の判定(機能設計書の game「途中参加を受け付ける条件」、UC1、PRD F2)。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory();
  else
    (root.Coop = root.Coop || {}).Join = factory();
})(this, function() {
  'use strict';

  const DECISION = Object.freeze({ ACCEPT: 'accept', HOLD: 'hold', REJECT: 'reject' });

  /**
   * ローカルでの途中参加を、受け付ける・保留する・拒否するのいずれにするか。
   * 保留した参加は、受け付けられる状態(playing かつレベル移動中でない)になったときに参加させる。
   *
   * @param {string} state - ゲームの状態(state-machine の current)
   * @param {boolean} levelExiting - 誰かが出口に入り、レベル移動中か
   * @returns {'accept'|'hold'|'reject'}
   */
  function decide(state, levelExiting) {
    if (state === 'playing')
      return levelExiting ? DECISION.HOLD : DECISION.ACCEPT;   // 出口演出中に無防備なプレイヤーを出さない
    if (state === 'starting' || state === 'loading' || state === 'help')
      return DECISION.HOLD;
    return DECISION.REJECT;                                    // menu / booting / lost / won
  }

  /**
   * 空いている最初のスロット(Warrior → Valkyrie → Wizard → Elf の順)。
   * @param {Array<{ joined: boolean }>} players - スロット順
   * @returns {number} 満員なら -1
   */
  function nextFreeSlot(players) {
    for (let n = 0; n < players.length; n++) {
      if (!players[n].joined) return n;
    }
    return -1;
  }

  function centroid(players, isCandidate) {
    let x = 0;
    let y = 0;
    let count = 0;
    for (let n = 0; n < players.length; n++) {
      const p = players[n];
      if (isCandidate(p)) {
        x += p.x;
        y += p.y;
        count++;
      }
    }
    return count > 0 ? { x: x / count, y: y / count } : null;
  }

  /**
   * 途中参加したプレイヤーを出現させる基準位置(ピクセル)。操作可能なプレイヤーの重心、
   * いなければ表示中(参加中かつ観戦中でない)のプレイヤーの重心。
   *
   * @param {Array<{ x: number, y: number, joined: boolean, spectating: boolean, active: function(): boolean }>} players
   * @returns {{ x: number, y: number }|null} どちらもいなければ null
   */
  function joinOrigin(players) {
    return centroid(players, (p) => p.active()) ||
           centroid(players, (p) => p.joined && !p.spectating);
  }

  return { DECISION, decide, nextFreeSlot, joinOrigin };
});
