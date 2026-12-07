/**
 * Coop.RELAY_URL: 中継サーバーの接続先(docs/architecture.md の「中継サーバーの接続先」)。
 * 本番配信時はこのファイルの DEFAULT_URL だけを書き換える(src/server/ からは読み込まない)。
 * localhost / 127.0.0.1 で開いたときだけ、?relay=ws://... で上書きできる(開発用)。
 * location に依存するためブラウザ専用(テストしない)。
 */
(function(root) {
  'use strict';

  const DEFAULT_URL = 'ws://localhost:8787/ws';

  function relayUrl(location) {
    if (!location) return DEFAULT_URL;
    const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    const override = local ? new URLSearchParams(location.search).get('relay') : null;
    return override && /^wss?:\/\//.test(override) ? override : DEFAULT_URL;
  }

  (root.Coop = root.Coop || {}).RELAY_URL = relayUrl(root.location);
})(this);
