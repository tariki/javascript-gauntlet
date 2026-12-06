'use strict';
/**
 * 中継サーバーの MessageRouter に渡す偽の接続。送ったメッセージを sent に記録する。
 */
const { TokenBucket } = require('../../src/server/rate-limiter.js');

/**
 * @param {object} [options]
 * @param {string} [options.ip]
 * @param {function(): number} [options.now] - トークンバケットの時計
 * @param {number} [options.rate] - 毎秒のトークン(既定 120)
 * @param {number} [options.burst] - 最大(既定 240)
 */
function createFakeConnection(options) {
  const opts = Object.assign({ ip: '127.0.0.1', now: () => 0, rate: 120, burst: 240 }, options);
  return {
    ip: opts.ip,
    peer: null,
    closed: false,
    joinedOnce: false,
    bucket: new TokenBucket(opts.rate, opts.burst, opts.now),
    sent: [],
    send(message) { this.sent.push(Buffer.isBuffer(message) ? Buffer.from(message) : JSON.parse(JSON.stringify(message))); },
    close() { this.closed = true; },
    /** @returns {object[]} 送った JSON(type で絞れる) */
    json(type) { return this.sent.filter((m) => !Buffer.isBuffer(m) && (!type || m.type === type)); },
    /** @returns {Buffer[]} 送ったバイナリ */
    binaries() { return this.sent.filter((m) => Buffer.isBuffer(m)); },
    last() { return this.sent[this.sent.length - 1]; },
  };
}

module.exports = { createFakeConnection };
