'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { TokenBucket, IpLimits, clientIp } = require('../../../src/server/rate-limiter.js');

function clock() {
  const c = { t: 1000, now: () => c.t };
  return c;
}

describe('rate-limiter', () => {
  describe('TokenBucket', () => {
    it('満杯(burst)から始まり、使い切ると止まり、毎秒 rate 個ずつ戻る(burst を超えない)', () => {
      const c = clock();
      const bucket = new TokenBucket(120, 240, c.now);
      let n = 0;
      while (bucket.take()) n++;
      assert.equal(n, 240);
      c.t += 500;
      n = 0;
      while (bucket.take()) n++;
      assert.equal(n, 60);
      c.t += 10000;
      n = 0;
      while (bucket.take()) n++;
      assert.equal(n, 240);
    });

    it('毎秒 120 件ちょうどなら止まらない', () => {
      const c = clock();
      const bucket = new TokenBucket(120, 240, c.now);
      for (let i = 0; i < 1200; i++) {
        c.t += 1000 / 120;
        assert.ok(bucket.take(), `${i}`);
      }
    });
  });

  describe('IpLimits', () => {
    function limits(c) {
      return new IpLimits({ maxConnectionsPerIp: 2, maxRoomsPerIp: 1, joinFailuresPerMinute: 3, now: c.now });
    }

    it('IP ごとの接続数の上限。外すとまた数えられる', () => {
      const l = limits(clock());
      assert.ok(l.addConnection('a'));
      assert.ok(l.addConnection('a'));
      assert.equal(l.addConnection('a'), false);
      assert.ok(l.addConnection('b'), '別の IP は別に数える');
      l.removeConnection('a');
      assert.ok(l.addConnection('a'));
      l.removeConnection('a');
      l.removeConnection('a');
      assert.equal(l.connections.has('a'), false, '0 になったら消す');
    });

    it('IP ごとの部屋数の上限', () => {
      const l = limits(clock());
      assert.ok(l.canCreateRoom('a'));
      l.addRoom('a');
      assert.equal(l.canCreateRoom('a'), false);
      assert.ok(l.canCreateRoom('b'));
      l.removeRoom('a');
      assert.ok(l.canCreateRoom('a'));
    });

    it('参加の失敗は直近1分で数え、上限に達したら isJoinBlocked', () => {
      const c = clock();
      const l = limits(c);
      for (let n = 0; n < 3; n++) {
        assert.equal(l.isJoinBlocked('a'), false, `${n}`);
        l.recordJoinFailure('a');
      }
      assert.equal(l.isJoinBlocked('a'), true);
      assert.equal(l.isJoinBlocked('b'), false, '別の IP は別に数える');
      c.t += 60000;
      assert.equal(l.isJoinBlocked('a'), false, '1分たった失敗は数えない');
      l.prune();
      assert.deepEqual([...l.failures.keys()], []);
    });
  });

  describe('clientIp', () => {
    it('hops が 0 またはヘッダがなければ TCP の接続元', () => {
      assert.equal(clientIp('10.0.0.1', '1.1.1.1', 0), '10.0.0.1');
      assert.equal(clientIp('10.0.0.1', undefined, 1), '10.0.0.1');
    });

    it('hops が n なら X-Forwarded-For の右から n 番目(偽装された左側は使わない)', () => {
      assert.equal(clientIp('10.0.0.1', 'spoofed, 2.2.2.2', 1), '2.2.2.2');
      assert.equal(clientIp('10.0.0.1', 'spoofed, 2.2.2.2, 3.3.3.3', 2), '2.2.2.2');
      assert.equal(clientIp('10.0.0.1', ['1.1.1.1', '2.2.2.2'], 1), '2.2.2.2', '複数のヘッダは連結する');
    });

    it('ヘッダが短いときは TCP の接続元', () => {
      assert.equal(clientIp('10.0.0.1', '2.2.2.2', 2), '10.0.0.1');
      assert.equal(clientIp('10.0.0.1', ' , ', 1), '10.0.0.1');
    });
  });
});
