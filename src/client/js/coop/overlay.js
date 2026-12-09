/**
 * Coop.Overlay: オンラインのゲーム画面に重ねる表示の判定(機能設計書の「ゲーム画面の重ね表示」)。
 * DOM には触れない。gauntlet.js が結果を #overlay / #hostwarn に textContent で書く。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./config.js'));
  else
    (root.Coop = root.Coop || {}).Overlay = factory(root.Coop.config);
})(this, function(config) {
  'use strict';

  const TEXT = Object.freeze({
    CONFIRM_CLOSE: 'Close the room? (Y/N)',   // ホストの ESC
    CONFIRM_LEAVE: 'Leave the game? (Y/N)',   // ゲストの ESC
    HOST_HIDDEN: 'The host\'s screen is hidden',
    UNSTABLE: 'Connection is unstable',
    HOST_WARNING: 'Keep this tab in front and its window visible',
  });

  /**
   * 重ね表示の文言。優先順: 確認 > ホスト非表示 > 通信不安定(ホスト非表示の間はスナップショットが止まるのが当然なので、通信不安定は出さない)。
   * @param {{ mode: 'local'|'host'|'guest', confirm: boolean, hostHidden: boolean, unstable: boolean }} state
   * @returns {string|null}
   */
  function text(state) {
    if (state.mode === 'local') return null;
    if (state.confirm) return state.mode === 'host' ? TEXT.CONFIRM_CLOSE : TEXT.CONFIRM_LEAVE;
    if (state.mode !== 'guest') return null;
    if (state.hostHidden) return TEXT.HOST_HIDDEN;
    if (state.unstable) return TEXT.UNSTABLE;
    return null;
  }

  /**
   * @param {number|null} lastAt - 最後にスナップショット(なければ level_load)を受けた時刻(ミリ秒)。null なら判定しない
   * @param {number} now
   * @returns {boolean} 通信が不安定(スナップショットが config.NET.UNSTABLE_MS 以上届いていない)
   */
  function stalled(lastAt, now) {
    return lastAt !== null && now - lastAt >= config.NET.UNSTABLE_MS;
  }

  return { TEXT, text, stalled };
});
