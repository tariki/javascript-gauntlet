'use strict';
/**
 * 中継サーバーの濫用対策: 接続ごとの送信レート、IP アドレスごとの接続数・部屋数・参加の失敗回数、接続元 IP の決定。
 * IP アドレスはメモリ上の制限にだけ使い、ログには出さない(docs/architecture.md の運用)。
 */

/** 毎秒 ratePerSecond 個たまり、最大 burst 個まで持てるトークンバケット(満杯から始める) */
class TokenBucket {
  /**
   * @param {number} ratePerSecond
   * @param {number} burst
   * @param {function(): number} now - ミリ秒
   */
  constructor(ratePerSecond, burst, now) {
    this.rate = ratePerSecond / 1000;
    this.burst = burst;
    this.now = now;
    this.tokens = burst;
    this.last = now();
  }

  /** @returns {boolean} 1個取れたら true */
  take() {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + (t - this.last) * this.rate);
    this.last = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

const MINUTE_MS = 60000;

/** IP アドレスごとの接続数・部屋数・参加の失敗回数 */
class IpLimits {
  /**
   * @param {object} options
   * @param {number} options.maxConnectionsPerIp
   * @param {number} options.maxRoomsPerIp
   * @param {number} options.joinFailuresPerMinute
   * @param {function(): number} options.now - ミリ秒
   */
  constructor(options) {
    this.options = options;
    this.connections = new Map();   // ip → 数
    this.rooms = new Map();         // ip → 数
    this.failures = new Map();      // ip → 失敗した時刻の配列(直近1分)
  }

  /** @returns {boolean} 上限に達していなければ数えて true */
  addConnection(ip) {
    const n = this.connections.get(ip) || 0;
    if (n >= this.options.maxConnectionsPerIp) return false;
    this.connections.set(ip, n + 1);
    return true;
  }

  removeConnection(ip) {
    decrement(this.connections, ip);
  }

  canCreateRoom(ip) {
    return (this.rooms.get(ip) || 0) < this.options.maxRoomsPerIp;
  }

  addRoom(ip) {
    this.rooms.set(ip, (this.rooms.get(ip) || 0) + 1);
  }

  removeRoom(ip) {
    decrement(this.rooms, ip);
  }

  /** 部屋への参加の失敗を記録する */
  recordJoinFailure(ip) {
    const recent = this.recentFailures(ip);
    recent.push(this.options.now());
    this.failures.set(ip, recent);
  }

  /** @returns {boolean} 直近1分の失敗が上限に達していたら true(参加を試させない。正しいコードでも) */
  isJoinBlocked(ip) {
    return this.recentFailures(ip).length >= this.options.joinFailuresPerMinute;
  }

  recentFailures(ip) {
    const t = this.options.now();
    return (this.failures.get(ip) || []).filter((at) => t - at < MINUTE_MS);
  }

  /** 古い失敗の記録を捨てる(定期的に呼ぶ。メモリを増やし続けない) */
  prune() {
    const t = this.options.now();
    for (const [ip, list] of this.failures) {
      const recent = list.filter((at) => t - at < MINUTE_MS);
      if (recent.length) this.failures.set(ip, recent);
      else this.failures.delete(ip);
    }
  }
}

function decrement(map, key) {
  const n = (map.get(key) || 0) - 1;
  if (n > 0) map.set(key, n);
  else map.delete(key);
}

/**
 * 接続元 IP アドレスを決める(TRUSTED_PROXY_HOPS)。
 * @param {string} remoteAddress - TCP の接続元
 * @param {string|string[]|undefined} forwardedFor - X-Forwarded-For ヘッダ
 * @param {number} hops - 0 ならヘッダを無視する。n なら右から n 番目のアドレス
 * @returns {string}
 */
function clientIp(remoteAddress, forwardedFor, hops) {
  if (!hops || !forwardedFor) return remoteAddress;
  const header = Array.isArray(forwardedFor) ? forwardedFor.join(',') : String(forwardedFor);
  const list = header.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  if (list.length < hops) return remoteAddress;
  return list[list.length - hops];
}

module.exports = { TokenBucket, IpLimits, clientIp };
