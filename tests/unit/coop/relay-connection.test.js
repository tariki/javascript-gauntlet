'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const RelayConnection = require('../../../src/client/js/coop/relay-connection.js');

/** 偽の WebSocket(作られたものを sockets に記録する)と、手で進める時計・タイマー */
function setup() {
  const sockets = [];
  class FakeSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.sent = [];
      this.closed = false;
      sockets.push(this);
    }
    send(data) { if (typeof data === 'string') this.sent.push(JSON.parse(data)); else (this.binary = this.binary || []).push([...data]); }
    close() { this.closed = true; this.readyState = 3; }
    // テストからの操作
    serverOpen() { this.readyState = 1; this.onopen(); }
    serverSend(message) { this.onmessage({ data: typeof message === 'string' ? message : JSON.stringify(message) }); }
    serverClose() { this.readyState = 3; if (this.onclose) this.onclose(); }
    last(type) { return this.sent.filter((m) => m.type === type).pop(); }
  }
  const clock = { t: 1000, timers: [] };
  let nextId = 1;
  const add = (fn, ms, repeat) => { const id = nextId++; clock.timers.push({ id, fn, at: clock.t + ms, ms, repeat }); return id; };
  const remove = (id) => { clock.timers = clock.timers.filter((timer) => timer.id !== id); };
  clock.advance = (ms) => {
    const end = clock.t + ms;
    for (;;) {
      const due = clock.timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      clock.t = due.at;
      if (due.repeat) due.at += due.ms; else remove(due.id);
      due.fn();
    }
    clock.t = end;
  };
  const conn = new RelayConnection({
    url: 'ws://relay/ws', WebSocket: FakeSocket, now: () => clock.t,
    setInterval: (fn, ms) => add(fn, ms, true), clearInterval: remove,
    setTimeout: (fn, ms) => add(fn, ms, false), clearTimeout: remove,
  });
  return { conn, sockets, clock };
}

async function opened() {
  const s = setup();
  const p = s.conn.open();
  s.sockets[0].serverOpen();
  await p;
  return Object.assign(s, { socket: s.sockets[0] });
}

describe('Coop.RelayConnection', () => {
  describe('open', () => {
    it('接続できたら解決し、binaryType は arraybuffer', async () => {
      const { socket } = await opened();
      assert.equal(socket.url, 'ws://relay/ws');
      assert.equal(socket.binaryType, 'arraybuffer');
    });

    it('接続前に閉じたら CONNECTION_FAILED', async () => {
      const s = setup();
      const p = s.conn.open();
      s.sockets[0].serverClose();
      await assert.rejects(p, { code: 'CONNECTION_FAILED' });
    });

    it('応答がなければ10秒で CONNECTION_FAILED(ソケットは閉じる)', async () => {
      const s = setup();
      const p = s.conn.open();
      s.clock.advance(10000);
      await assert.rejects(p, { code: 'CONNECTION_FAILED' });
      assert.equal(s.sockets[0].closed, true);
    });

    it('URL の誤りなどでコンストラクタが例外を投げたら CONNECTION_FAILED', async () => {
      const conn = new RelayConnection({ url: 'x', WebSocket: function() { throw new SyntaxError('bad'); } });
      await assert.rejects(conn.open(), { code: 'CONNECTION_FAILED' });
    });
  });

  describe('送受信', () => {
    it('バイナリは送信元と Uint8Array を onBinary に渡す。2バイト未満・処理がないものは無視する', async () => {
      const { conn, socket } = await opened();
      socket.onmessage({ data: Uint8Array.of(0, 1).buffer });   // (処理の登録前)
      const got = [];
      conn.onBinary((from, bytes) => got.push([from, [...bytes]]));
      socket.onmessage({ data: Uint8Array.of(2, 9, 8).buffer });
      socket.onmessage({ data: Buffer.from([0, 7]) });
      socket.onmessage({ data: Uint8Array.of(1).buffer });
      socket.onmessage({ data: 42 });
      assert.deepEqual(got, [[2, [2, 9, 8]], [0, [0, 7]]]);
    });

    it('sendBinary はそのまま送り、閉じていれば false。bufferedAmount はソケットの値', async () => {
      const { conn, socket } = await opened();
      assert.equal(conn.sendBinary(Uint8Array.of(255, 1, 2)), true);
      assert.deepEqual(socket.binary, [[255, 1, 2]]);
      assert.equal(conn.bufferedAmount(), 0);
      socket.bufferedAmount = 1234;
      assert.equal(conn.bufferedAmount(), 1234);
      conn.close();
      assert.equal(conn.sendBinary(Uint8Array.of(1, 2)), false);
      assert.equal(conn.bufferedAmount(), 0);
      assert.equal(setup().conn.bufferedAmount(), 0, '接続前');
    });

    it('JSON を種別ごとの処理に渡す。壊れた JSON・種別のないもの・バイナリは無視する', async () => {
      const { conn, socket } = await opened();
      const got = [];
      conn.on('peer_joined', (m) => got.push(m));
      socket.serverSend('{broken');
      socket.serverSend({ index: 1 });
      socket.serverSend('null');
      socket.onmessage({ data: new ArrayBuffer(4) });
      socket.serverSend({ type: 'other' });
      socket.serverSend({ type: 'peer_joined', index: 1, name: 'a' });
      assert.deepEqual(got, [{ type: 'peer_joined', index: 1, name: 'a' }]);
    });

    it('send は開いている間だけ送る', async () => {
      const { conn, socket } = await opened();
      assert.equal(conn.send({ type: 'leave_room' }), true);
      assert.deepEqual(socket.sent, [{ type: 'leave_room' }]);
      conn.close();
      assert.equal(conn.send({ type: 'leave_room' }), false);
      assert.equal(new RelayConnection({ url: 'x', WebSocket: function() {} }).send({}), false, 'open の前');
    });

    it('request は応答の種別を待って解決する', async () => {
      const { conn, socket } = await opened();
      const p = conn.request({ type: 'create_room', name: 'a', protocolVersion: 1 }, 'room_created');
      assert.deepEqual(socket.last('create_room'), { type: 'create_room', name: 'a', protocolVersion: 1 });
      socket.serverSend({ type: 'room_created', code: 'K7MPQ2', index: 0 });
      assert.deepEqual(await p, { type: 'room_created', code: 'K7MPQ2', index: 0 });
    });

    it('request は error なら code と表示文言で reject する', async () => {
      const { conn, socket } = await opened();
      const p = conn.request({ type: 'join_room' }, 'room_joined');
      socket.serverSend({ type: 'error', code: 'ROOM_FULL', message: 'full' });
      await assert.rejects(p, { code: 'ROOM_FULL', message: 'This room is full (4/4)' });
      socket.serverSend({ type: 'room_joined' });   // (処理は外れている)
    });

    it('request は応答がなければ10秒で、送れなければすぐ CONNECTION_FAILED', async () => {
      const { conn, clock } = await opened();
      const p = conn.request({ type: 'join_room' }, 'room_joined');
      clock.advance(10000);
      await assert.rejects(p, { code: 'CONNECTION_FAILED' });
      conn.close();
      await assert.rejects(conn.request({ type: 'join_room' }, 'room_joined'), { code: 'CONNECTION_FAILED' });
    });
  });

  describe('死活確認と切断', () => {
    it('10秒ごとに ping を送る', async () => {
      const { socket, clock } = await opened();
      clock.advance(9999);
      assert.equal(socket.last('ping'), undefined);
      clock.advance(1);
      assert.deepEqual(socket.last('ping'), { type: 'ping', t: 11000 });
    });

    it('最後の受信から30秒たったら接続が切れたとみなす(受信があれば延びる)', async () => {
      const { conn, socket, clock } = await opened();
      const reasons = [];
      conn.onClose((reason) => reasons.push(reason));
      clock.advance(20000);
      socket.serverSend({ type: 'pong', t: 1 });   // t = 21000
      clock.advance(29000);                       // t = 50000: 最後の受信から29秒
      assert.deepEqual(reasons, []);
      clock.advance(1000);                        // t = 51000: 30秒
      assert.deepEqual(reasons, ['connection_lost']);
      assert.equal(socket.closed, true);
      clock.advance(60000);
      assert.deepEqual(reasons, ['connection_lost'], '1回だけ');
      assert.equal(clock.timers.length, 0, 'タイマーは止まる');
    });

    it('背面のタブでタイマーが間引かれても、生きている接続を切らない(まず ping を送って応答を待つ)', async () => {
      const { conn, socket, clock } = await opened();
      const reasons = [];
      conn.onClose((reason) => reasons.push(reason));
      clock.t += 300000;            // 5分間タイマーが動かなかった
      conn.tick();
      assert.deepEqual(reasons, []);
      assert.deepEqual(socket.last('ping'), { type: 'ping', t: clock.t });
      socket.serverSend({ type: 'pong', t: clock.t });
      clock.t += 60000;             // 次の tick も1分後
      conn.tick();
      assert.deepEqual(reasons, [], '前の ping には応答があった');
      clock.t += 60000;             // 応答のないまま1分
      conn.tick();
      assert.deepEqual(reasons, ['connection_lost']);
    });

    it('応答を待っている request は、切断されたらすぐ CONNECTION_FAILED', async () => {
      const { conn, socket, clock } = await opened();
      let error = null;
      conn.request({ type: 'join_room' }, 'room_joined').catch((err) => { error = err; });
      socket.serverClose();
      await new Promise((resolve) => setImmediate(resolve));   // (時計は進めない: 時間切れを待たずに失敗すること)
      assert.equal(error && error.code, 'CONNECTION_FAILED');
      assert.equal(clock.timers.length, 0, '時間切れのタイマーも止める');
    });

    it('想定外の切断は onClose に1回だけ通知する', async () => {
      const { conn, socket } = await opened();
      const reasons = [];
      conn.onClose((reason) => reasons.push(reason));
      socket.serverClose();
      assert.deepEqual(reasons, ['connection_lost']);
    });

    it('close() で閉じたときは通知しない。その後の受信も無視する', async () => {
      const { conn, socket, clock } = await opened();
      const reasons = [];
      const got = [];
      conn.onClose((reason) => reasons.push(reason));
      conn.on('pong', (m) => got.push(m));
      const onmessage = socket.onmessage;
      conn.close();
      conn.close();
      onmessage({ data: '{"type":"pong"}' });
      clock.advance(60000);
      assert.equal(socket.closed, true);
      assert.deepEqual(reasons, []);
      assert.deepEqual(got, []);
    });

    it('ソケットの close が例外を投げても止まらない', async () => {
      const { conn, socket } = await opened();
      socket.close = () => { throw new Error('already closed'); };
      assert.doesNotThrow(() => conn.close());
    });
  });
});
