'use strict';
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { startRelay, connect } = require('../helpers/relay-client.js');
const { PROTOCOL_VERSION, ERROR, MSG } = require('../../src/client/js/coop/protocol.js');
const { MessageRouter } = require('../../src/server/message-router.js');

const running = [];
const clients = [];

/** 中継サーバーを起動する(テストの終わりに閉じる) */
async function start(options) {
  const r = await startRelay(options);
  running.push(r.relay);
  return r;
}

async function open(url, options) {
  const c = await connect(url, options);
  clients.push(c);
  return c;
}

afterEach(async () => {
  for (const c of clients.splice(0)) c.ws.terminate();
  await Promise.all(running.splice(0).map((relay) => relay.close()));
});

async function createRoom(url, name, options) {
  const host = await open(url, options);
  host.send({ type: 'create_room', name: name || 'Host', protocolVersion: PROTOCOL_VERSION });
  const created = await host.next('room_created');
  return { host, code: created.code };
}

async function joinRoom(url, code, name, options) {
  const guest = await open(url, options);
  guest.send({ type: 'join_room', code, name: name || '', protocolVersion: PROTOCOL_VERSION });
  return { guest, joined: await guest.next() };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('中継サーバー(統合)', { timeout: 15000 }, () => {
  it('部屋作成 → 参加 → JSON・バイナリの中継 → ゲスト退出 → ホストの退出で部屋の破棄と room_closed', async () => {
    const { url, relay } = await start();
    const { host, code } = await createRoom(url, 'Alice');
    const g1 = await joinRoom(url, code.toLowerCase(), 'Bob');
    assert.deepEqual(g1.joined, { type: 'room_joined', code, index: 1 });
    assert.deepEqual(await host.next('peer_joined'), { type: 'peer_joined', index: 1, name: 'Bob' });
    const g2 = await joinRoom(url, code, '');
    assert.deepEqual(await host.next('peer_joined'), { type: 'peer_joined', index: 2, name: 'Player 3' });

    host.send({ type: 'relay', data: { kind: 'lobby_state', started: false } });
    assert.deepEqual(await g1.guest.next('relay'), { type: 'relay', from: 0, data: { kind: 'lobby_state', started: false } });
    assert.equal((await g2.guest.next('relay')).from, 0);
    g2.guest.send({ type: 'relay', to: 1, data: { kind: 'select_character', slot: 1 } });
    assert.deepEqual(await host.next('relay'), { type: 'relay', from: 2, data: { kind: 'select_character', slot: 1 } });

    host.sendBinary([0xFF, MSG.SNAPSHOT, 1, 2, 3]);
    assert.deepEqual(Array.from(await g1.guest.nextBinary()), [0, MSG.SNAPSHOT, 1, 2, 3]);
    assert.deepEqual(Array.from(await g2.guest.nextBinary()), [0, MSG.SNAPSHOT, 1, 2, 3]);
    g1.guest.sendBinary([2, MSG.INPUT, 0b10001, 5]);
    assert.deepEqual(Array.from(await host.nextBinary()), [1, MSG.INPUT, 0b10001, 5], '宛先は無視してホストへ、先頭は送信元');

    g1.guest.send({ type: 'leave_room' });
    assert.deepEqual(await host.next('peer_left'), { type: 'peer_left', index: 1 });
    await g2.guest.terminate();
    assert.deepEqual(await host.next('peer_left'), { type: 'peer_left', index: 2 });

    const g3 = await joinRoom(url, code, 'Carol');
    assert.equal(g3.joined.index, 1, '空いた最小のピア番号を再利用する');
    host.send({ type: 'leave_room' });
    assert.deepEqual(await g3.guest.next('room_closed'), { type: 'room_closed', reason: 'host_left' });
    assert.equal(relay.rooms.size, 0);
  });

  it('ホストが切断したら部屋を破棄し、全ゲストに room_closed', async () => {
    const { url, relay, logs } = await start();
    const { host, code } = await createRoom(url);
    const { guest } = await joinRoom(url, code);
    await host.terminate();
    assert.deepEqual(await guest.next('room_closed'), { type: 'room_closed', reason: 'host_left' });
    assert.equal(relay.rooms.size, 0);
    assert.ok(logs.some((l) => l.startsWith(`room closed ${code} (host_left`)));
  });

  it('存在しない部屋・満員・バージョン違いは error を返し、接続は保つ', async () => {
    const { url } = await start();
    const { code } = await createRoom(url);
    const missing = await joinRoom(url, 'ZZZZZZ');
    assert.equal(missing.joined.code, ERROR.ROOM_NOT_FOUND);
    for (let n = 0; n < 3; n++) await joinRoom(url, code);
    const full = await joinRoom(url, code);
    assert.deepEqual(full.joined, { type: 'error', code: ERROR.ROOM_FULL, message: 'This room is full (4/4)' });
    const old = await open(url);
    old.send({ type: 'join_room', code, protocolVersion: PROTOCOL_VERSION + 1 });
    assert.equal((await old.next('error')).code, ERROR.VERSION_MISMATCH);
    old.send({ type: 'ping', t: 1 });
    assert.deepEqual(await old.next('pong'), { type: 'pong', t: 1 }, '接続は保つ');
  });

  it('部屋数の上限(全体・IP ごと)は ROOM_LIMIT', async () => {
    const { url } = await start({ MAX_ROOMS_PER_IP: 1 });
    await createRoom(url);
    const second = await open(url);
    second.send({ type: 'create_room', protocolVersion: PROTOCOL_VERSION });
    assert.equal((await second.next('error')).code, ERROR.ROOM_LIMIT);
    const r2 = await start({ MAX_ROOMS: 1, MAX_ROOMS_PER_IP: 5 });
    await createRoom(r2.url);
    const third = await open(r2.url);
    third.send({ type: 'create_room', protocolVersion: PROTOCOL_VERSION });
    assert.equal((await third.next('error')).code, ERROR.ROOM_LIMIT);
  });

  it('Origin がない・許可外は 403、/ws 以外は 404。/healthz は 200 ok', async () => {
    const { url, port } = await start();
    await assert.rejects(connect(url, { origin: null }), { status: 403 });
    await assert.rejects(connect(url, { origin: 'https://evil.example' }), { status: 403 });
    await assert.rejects(connect(url.replace('/ws', '/other')), { status: 404 });
    const res = await fetch(`http://127.0.0.1:${port}/healthz`);
    assert.deepEqual([res.status, await res.text()], [200, 'ok']);
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 404);
  });

  it('接続数の上限(全体・IP ごと)を超えた接続は 503。切断すると空く', async () => {
    const { url } = await start({ MAX_CONNECTIONS_PER_IP: 2 });
    const a = await open(url);
    await open(url);
    await assert.rejects(connect(url), { status: 503 });
    await a.close();
    await sleep(20);
    await open(url);
    const r2 = await start({ MAX_CONNECTIONS: 1 });
    await open(r2.url);
    await assert.rejects(connect(r2.url), { status: 503 });
  });

  it('不正なハンドシェイク(Sec-WebSocket-Key の誤り)で接続数の枠を減らさない', async () => {
    const { url, port, relay } = await start({ MAX_CONNECTIONS_PER_IP: 2 });
    const net = require('net');
    for (let n = 0; n < 3; n++) {
      await new Promise((resolve) => {
        const socket = net.connect(port, '127.0.0.1', () => {
          socket.write('GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
            'Origin: http://localhost:8000\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: bad\r\n\r\n');
        });
        socket.on('data', () => {});
        socket.on('close', resolve);
        socket.on('error', resolve);
      });
    }
    await sleep(20);
    await open(url);
    await open(url);
    assert.equal(relay.connectionCount(), 2);
  });

  it('部屋を出たまま JOIN_TIMEOUT_MS たった接続は切断する', async () => {
    const { url } = await start({ JOIN_TIMEOUT_MS: 100, IDLE_CHECK_INTERVAL_MS: 30 });
    const { host, code } = await createRoom(url);
    const { guest } = await joinRoom(url, code);
    guest.send({ type: 'leave_room' });
    await guest.waitClosed();
    host.send({ type: 'ping', t: 1 });
    assert.deepEqual(await host.next('pong'), { type: 'pong', t: 1 }, '部屋にいる接続は切断しない');
  });

  it('TRUSTED_PROXY_HOPS: 1 なら X-Forwarded-For の右端を接続元 IP とし、0 なら無視する', async () => {
    const xff = (ip) => ({ headers: { 'X-Forwarded-For': `spoofed, ${ip}` } });
    const trusted = await start({ MAX_CONNECTIONS_PER_IP: 1, TRUSTED_PROXY_HOPS: 1 });
    await open(trusted.url, xff('1.1.1.1'));
    await open(trusted.url, xff('2.2.2.2'));
    await assert.rejects(connect(trusted.url, xff('2.2.2.2')), { status: 503 });
    const direct = await start({ MAX_CONNECTIONS_PER_IP: 1 });
    await open(direct.url, xff('1.1.1.1'));
    await assert.rejects(connect(direct.url, xff('2.2.2.2')), { status: 503 }, 'どちらも 127.0.0.1 として数える');
  });

  it('サイズの上限: ゲストは 1KB、ホストは 64KB を超えたら切断', async () => {
    const { url } = await start();
    const { host, code } = await createRoom(url);
    const { guest } = await joinRoom(url, code);
    guest.send({ type: 'relay', data: 'x'.repeat(1100) });
    assert.equal((await guest.next('error')).code, ERROR.INVALID_MESSAGE);
    await guest.waitClosed();
    host.send({ type: 'relay', data: 'x'.repeat(60000) });
    host.send({ type: 'ping', t: 1 });
    await host.next('pong');
    host.send({ type: 'relay', data: 'x'.repeat(70000) });
    assert.equal(await host.waitClosed(), 1009, 'ws の maxPayload(64KB)');
  });

  it('送信レートの上限を超えたら RATE_LIMITED で切断', async () => {
    const { url } = await start();
    const c = await open(url);
    for (let n = 0; n < 300; n++) c.send({ type: 'ping', t: n });
    assert.equal((await c.next('error')).code, ERROR.RATE_LIMITED);
    await c.waitClosed();
  });

  it('ゲストの宛先はホストに強制し、ゲストからの SNAPSHOT は INVALID_MESSAGE で切断', async () => {
    const { url } = await start();
    const { host, code } = await createRoom(url);
    const g1 = await joinRoom(url, code);
    const g2 = await joinRoom(url, code);
    g1.guest.send({ type: 'relay', to: 2, data: 'secret' });
    assert.deepEqual(await host.next('relay'), { type: 'relay', from: 1, data: 'secret' });
    g1.guest.sendBinary([2, MSG.SNAPSHOT, 0, 0]);
    assert.equal((await g1.guest.next('error')).code, ERROR.INVALID_MESSAGE);
    await g1.guest.waitClosed();
    assert.equal(g2.guest.queue.length, 0, '他のゲストには何も届かない');
  });

  it('部屋に入らない接続は JOIN_TIMEOUT_MS で切断する(部屋に入れば切断しない)', async () => {
    const { url } = await start({ JOIN_TIMEOUT_MS: 100 });
    const idle = await open(url);
    const { host } = await createRoom(url);
    await idle.waitClosed();
    await sleep(100);
    host.send({ type: 'ping', t: 1 });
    assert.deepEqual(await host.next('pong'), { type: 'pong', t: 1 });
  });

  it('ping に応答しない接続は切断し、ゲストならホストに peer_left', async () => {
    const { url } = await start({ PING_INTERVAL_MS: 80 });
    const { host, code } = await createRoom(url);
    const { guest } = await joinRoom(url, code, '', { autoPong: false });
    await guest.waitClosed();
    assert.deepEqual(await host.next('peer_left'), { type: 'peer_left', index: 1 });
    await sleep(200);
    host.send({ type: 'ping', t: 2 });
    assert.deepEqual(await host.next('pong'), { type: 'pong', t: 2 }, '応答するホストは切断しない');
  });

  it('一度も始まらない部屋は ROOM_IDLE_MS で閉じる(ホストとゲストに idle)。SNAPSHOT を送った部屋は閉じない', async () => {
    const { url, relay } = await start({ ROOM_IDLE_MS: 150, IDLE_CHECK_INTERVAL_MS: 30 });
    const idle = await createRoom(url);
    const { guest } = await joinRoom(url, idle.code);
    const started = await createRoom(url);
    started.host.sendBinary([0xFF, MSG.SNAPSHOT]);
    assert.deepEqual(await idle.host.next('room_closed', 1000), { type: 'room_closed', reason: 'idle' });
    assert.deepEqual(await guest.next('room_closed', 1000), { type: 'room_closed', reason: 'idle' });
    assert.equal(relay.rooms.size, 1);
    assert.ok(relay.rooms.get(started.code));
  });

  it('LATENCY_MS で中継を遅らせる', async () => {
    const { url } = await start({ LATENCY_MS: 60 });
    const { host, code } = await createRoom(url);
    const { guest } = await joinRoom(url, code);
    const t0 = Date.now();
    host.send({ type: 'relay', data: 1 });
    await guest.next('relay');
    assert.ok(Date.now() - t0 >= 50, `${Date.now() - t0}ms`);
  });

  it('ログ: 監視指標と STATS=1 の接続ごとの通信量。表示名・IP アドレスは出さない', async () => {
    const { url, logs } = await start({ STATS: 1, STATS_INTERVAL_MS: 30, MONITOR_INTERVAL_MS: 30 });
    const { host, code } = await createRoom(url, 'SecretName');
    await joinRoom(url, code, 'OtherName');
    host.send({ type: 'relay', data: 'x'.repeat(1000) });
    await sleep(150);
    assert.ok(logs.some((l) => /^monitor rooms=1 connections=2 sent=\d+B\/s rss=\d+MB$/.test(l)), logs.join('\n'));
    assert.ok(logs.some((l) => new RegExp(`^stats ${code}#0 in=[\\d.]+kbps out=[\\d.]+kbps$`).test(l)), logs.join('\n'));
    assert.ok(!logs.some((l) => /SecretName|OtherName|127\.0\.0\.1/.test(l)));
  });

  it('close: 全接続を閉じ、新しい接続を受け付けない', async () => {
    const r = await startRelay();
    const c = await connect(r.url);
    await r.relay.close();
    await c.waitClosed();
    await assert.rejects(connect(r.url));
  });

  // 計測するのはサーバー内の処理時間(受信したメッセージを MessageRouter が宛先に送り終えるまで。docs/architecture.md の性能要件)。
  // クライアントの送信から受信までを測ると、同じプロセスの40接続のイベントループや、並行して動く他のテストファイルの
  // CPU 負荷による待ち時間が入り、基準を時々超える
  it('負荷: 10部屋 × 4接続・20Hz で、中継遅延(サーバー内の処理)の p95 が 10ms 以内', async () => {
    const { url } = await start({ MAX_CONNECTIONS_PER_IP: 50, MAX_ROOMS_PER_IP: 10 });
    const rooms = [];
    for (let r = 0; r < 10; r++) {
      const { host, code } = await createRoom(url);
      const guests = [];
      for (let g = 0; g < 3; g++) guests.push((await joinRoom(url, code)).guest);
      rooms.push({ host, guests });
    }
    let received = 0;
    for (const { guests } of rooms) {
      for (const guest of guests) {
        guest.ws.on('message', (data, isBinary) => { if (isBinary && data[1] === MSG.SNAPSHOT) received++; });
      }
    }
    const durations = [];
    const onMessage = MessageRouter.prototype.onMessage;
    MessageRouter.prototype.onMessage = function(conn, data, isBinary) {   // (中継は onMessage の中で同期的に送る)
      const t = performance.now();
      onMessage.call(this, conn, data, isBinary);
      if (isBinary) durations.push(performance.now() - t);
    };
    try {
      const snapshot = Buffer.alloc(2 + 1500);   // (スナップショットの典型的な大きさ)
      snapshot[0] = 0xFF;
      snapshot[1] = MSG.SNAPSHOT;
      for (let tick = 0; tick < 40; tick++) {   // 2秒
        for (const { host, guests } of rooms) {
          host.ws.send(snapshot);
          for (const guest of guests) guest.sendBinary([0, MSG.INPUT, tick & 0x3F, tick & 0xFF]);
        }
        await sleep(50);
      }
      for (let n = 0; n < 40 && received < 10 * 3 * 40; n++) await sleep(50);
    } finally {
      MessageRouter.prototype.onMessage = onMessage;
    }
    assert.equal(received, 10 * 3 * 40, 'すべてのスナップショットが全ゲストに届く');
    assert.equal(durations.length, 10 * 4 * 40, 'スナップショット400件 + INPUT 1200件');
    durations.sort((a, b) => a - b);
    const p95 = durations[Math.floor(durations.length * 0.95)];
    assert.ok(p95 <= 10, `p95 ${p95.toFixed(2)}ms`);
  });
});
