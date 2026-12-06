'use strict';
/**
 * 中継サーバーの設定。環境変数(docs/architecture.md の「中継サーバーの設定」)と、
 * createRelayServer(options) の上書きから作る。
 */

/** 環境変数で変えられる設定と既定値 */
const ENV_DEFAULTS = Object.freeze({
  PORT: 8787,
  ALLOWED_ORIGINS: 'http://localhost:8000,http://127.0.0.1:8000',
  MAX_ROOMS: 10,
  MAX_CONNECTIONS: 50,
  MAX_CONNECTIONS_PER_IP: 8,
  MAX_ROOMS_PER_IP: 2,
  ROOM_IDLE_MINUTES: 30,
  TRUSTED_PROXY_HOPS: 0,
  LATENCY_MS: 0,
  STATS: 0,
});

/** 環境変数にはしない固定値(テストのため options でだけ上書きできる) */
const FIXED = Object.freeze({
  PING_INTERVAL_MS: 30000,         // サーバーからの ping。次の ping までに pong がなければ切断
  JOIN_TIMEOUT_MS: 10000,          // 接続から部屋に入るまでの猶予
  RATE_PER_SECOND: 120,            // 送信レート(トークンバケット)
  RATE_BURST: 240,
  JOIN_FAILURES_PER_MINUTE: 20,    // IP ごとの部屋への参加の失敗
  MAX_PAYLOAD_HOST: 64 * 1024,     // ws の maxPayload(level_load の静的エンティティ一覧を含むため)
  MAX_PAYLOAD_GUEST: 1024,         // ゲスト・部屋に入っていない接続
  MONITOR_INTERVAL_MS: 60000,      // 監視指標のログ
  STATS_INTERVAL_MS: 10000,        // STATS=1 の通信量のログ
  STATS_WINDOW_MS: 60000,          // 通信量の移動平均の幅
  IDLE_CHECK_INTERVAL_MS: 10000,   // ROOM_IDLE_MINUTES の確認間隔
});

/**
 * @param {string|number|undefined} value
 * @param {number} fallback
 * @returns {number} 0 以上の整数。数でなければ fallback
 */
function toCount(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return (Number.isInteger(n) && n >= 0) ? n : fallback;
}

/**
 * @param {string|string[]} value - カンマ区切りの文字列、または配列
 * @returns {string[]}
 */
function toOrigins(value) {
  const list = Array.isArray(value) ? value : String(value).split(',');
  return list.map((origin) => String(origin).trim()).filter((origin) => origin.length > 0);
}

/**
 * @param {object} [env] - process.env
 * @param {object} [overrides] - createRelayServer(options)。環境変数と同名(と FIXED の名前)
 * @returns {Readonly<object>} 設定(ALLOWED_ORIGINS は配列、STATS は真偽値)
 */
function loadSettings(env, overrides) {
  const source = Object.assign({}, env || {}, overrides || {});
  const settings = {};
  for (const name of Object.keys(ENV_DEFAULTS)) {
    if (name === 'ALLOWED_ORIGINS') continue;
    settings[name] = toCount(source[name], ENV_DEFAULTS[name]);
  }
  for (const name of Object.keys(FIXED)) {
    settings[name] = toCount(overrides && overrides[name], FIXED[name]);
  }
  settings.ALLOWED_ORIGINS = Object.freeze(toOrigins(source.ALLOWED_ORIGINS !== undefined ? source.ALLOWED_ORIGINS : ENV_DEFAULTS.ALLOWED_ORIGINS));
  settings.STATS = settings.STATS > 0;
  // 空室を閉じるまでの時間(ミリ秒)。テストでは分より短い値を ROOM_IDLE_MS で渡す
  settings.ROOM_IDLE_MS = toCount(overrides && overrides.ROOM_IDLE_MS, settings.ROOM_IDLE_MINUTES * 60000);
  settings.PRODUCTION = source.NODE_ENV === 'production';
  if (settings.PRODUCTION) settings.LATENCY_MS = 0;   // 開発・テスト専用
  return Object.freeze(settings);
}

module.exports = { loadSettings, ENV_DEFAULTS, FIXED };
