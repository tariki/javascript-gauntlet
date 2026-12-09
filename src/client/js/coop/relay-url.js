/**
 * Coop.RELAY_URL: 中継サーバーの接続先(docs/architecture.md の「中継サーバーの接続先」)。
 * 本番配信時はこのファイルの DEFAULT_URL だけを書き換える(src/server/ からは読み込まない)。
 * - localhost / 127.0.0.1 で開いたときだけ、?relay=ws://... で上書きできる(開発用)
 * - DEFAULT_URL が localhost のままで、ページを別のホスト(LAN の IP アドレスなど)から開いたときは、
 *   ページと同じホストにつなぐ(LAN で遊ぶため。README の「Playing on a local network」)
 */
(function(root) {
  'use strict';

  const DEFAULT_URL = 'ws://localhost:8787/ws';

  function isLocal(hostname) {
    return hostname === 'localhost' || hostname === '127.0.0.1';
  }

  /**
   * @param {{hostname: string, search: string}} [location] - ページの location(なければ既定値)
   * @param {string} [defaultUrl] - 既定の接続先
   * @returns {string} 接続先の URL
   */
  function relayUrl(location, defaultUrl = DEFAULT_URL) {
    if (!location) return defaultUrl;
    if (isLocal(location.hostname)) {
      const override = new URLSearchParams(location.search).get('relay');
      return override && /^wss?:\/\//.test(override) ? override : defaultUrl;
    }
    const url = new URL(defaultUrl);
    if (!isLocal(url.hostname)) return defaultUrl;
    url.hostname = location.hostname;   // ページを配ったホストにだけつなぐ(第三者のサーバーへは送らない)
    return url.href;
  }

  const api = { DEFAULT_URL, relayUrl };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    (root.Coop = root.Coop || {}).RELAY_URL = relayUrl(root.location);
  }
})(this);
