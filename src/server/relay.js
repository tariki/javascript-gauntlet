'use strict';
/**
 * 中継サーバーのエントリーポイント(docs/architecture.md の「デプロイ構成」「運用」)。
 * createRelayServer(options) を export する。直接実行したときだけ、環境変数の設定で起動する。
 *
 * HTTP: GET /healthz → 200 ok
 * WebSocket: /ws(Origin の検査 403、接続数の上限 503)
 */
const http = require('http');
const crypto = require('crypto');
const os = require('os');
const { WebSocketServer, WebSocket } = require('ws');
const { loadSettings } = require('./settings.js');
const { TokenBucket, IpLimits, clientIp } = require('./rate-limiter.js');
const { RoomManager } = require('./room-manager.js');
const { MessageRouter } = require('./message-router.js');
const { lanAddresses } = require('./network.js');

/**
 * @param {object} [options] - 環境変数と同名の設定の上書き(settings.js)。ほかに:
 * @param {object} [options.env] - 環境変数(既定 process.env)
 * @param {function(string): void} [options.log] - 1行のログ(既定は標準出力)
 * @returns {{ settings: object, rooms: RoomManager, connectionCount: function(): number,
 *             listen: function(number=): Promise<number>, close: function(): Promise<void> }}
 */
function createRelayServer(options) {
  const opts = options || {};
  const settings = loadSettings(opts.env || process.env, opts);
  const log = opts.log || ((line) => console.log(`${new Date().toISOString()} ${line}`));
  const now = () => Date.now();

  const ipLimits = new IpLimits({
    maxConnectionsPerIp: settings.MAX_CONNECTIONS_PER_IP,
    maxRoomsPerIp: settings.MAX_ROOMS_PER_IP,
    joinFailuresPerMinute: settings.JOIN_FAILURES_PER_MINUTE,
    now,
  });
  const rooms = new RoomManager({ maxRooms: settings.MAX_ROOMS, ipLimits, randomInt: (n) => crypto.randomInt(n), now });
  const router = new MessageRouter({ settings, rooms, ipLimits, schedule: (fn, ms) => setTimeout(fn, ms), log });

  const conns = new Set();
  let accepting = true;
  let bytesOutSinceMonitor = 0;

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && pathOf(req.url) === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('ok');
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: settings.MAX_PAYLOAD_HOST, perMessageDeflate: false });

  server.on('upgrade', (req, socket, head) => {
    if (pathOf(req.url) !== '/ws') return reject(socket, 404);
    const origin = req.headers.origin;
    if (!origin || settings.ALLOWED_ORIGINS.indexOf(origin) < 0) return reject(socket, 403);   // 他サイトからの接続を防ぐ(認証ではない)
    const ip = clientIp(socket.remoteAddress, req.headers['x-forwarded-for'], settings.TRUSTED_PROXY_HOPS);
    if (!accepting || conns.size >= settings.MAX_CONNECTIONS) return reject(socket, 503);
    if (!ipLimits.addConnection(ip)) return reject(socket, 503);
    // ws はハンドシェイクが不正なとき(Sec-WebSocket-Key の誤りなど)コールバックも close イベントも出さずに
    // ソケットを閉じる。そのときは数えた接続をここで戻す(戻さないと IP の枠が埋まったままになる)
    let upgraded = false;
    socket.once('close', () => { if (!upgraded) ipLimits.removeConnection(ip); });
    wss.handleUpgrade(req, socket, head, (ws) => {
      upgraded = true;
      onConnection(ws, ip);
    });
  });

  function onConnection(ws, ip) {
    const conn = {
      ip,
      ws,
      peer: null,
      closed: false,
      joinedOnce: false,     // 一度でも部屋に入ったか(MessageRouter が立てる)
      roomlessSince: now(),  // 部屋に入っていない状態が始まった時刻(部屋にいる間は null)
      alive: true,
      bytesIn: 0,
      bytesOut: 0,
      samples: [],   // STATS=1: [{ t, bytesIn, bytesOut }](移動平均用)
      bucket: new TokenBucket(settings.RATE_PER_SECOND, settings.RATE_BURST, now),
      send(message) {
        if (this.closed || ws.readyState !== WebSocket.OPEN) return;
        const data = Buffer.isBuffer(message) ? message : JSON.stringify(message);
        const size = Buffer.isBuffer(data) ? data.length : Buffer.byteLength(data);
        this.bytesOut += size;
        bytesOutSinceMonitor += size;
        ws.send(data);
      },
      close() {
        if (this.closed) return;
        this.closed = true;
        ws.close(1008);   // (部屋からは MessageRouter が先に外す。close フレームが返らなければ ws が約30秒後に切る)
      },
    };
    conns.add(conn);

    // 接続してから JOIN_TIMEOUT_MS 以内に部屋に入らなければ切断する(部屋を出た後は closeRoomless が見る)
    const joinTimer = setTimeout(() => { if (!conn.joinedOnce) conn.close(); }, settings.JOIN_TIMEOUT_MS);

    ws.on('message', (data, isBinary) => {
      conn.bytesIn += byteLength(data);
      router.onMessage(conn, data, isBinary);
    });
    ws.on('pong', () => { conn.alive = true; });
    ws.on('close', () => {
      clearTimeout(joinTimer);
      conns.delete(conn);
      ipLimits.removeConnection(ip);
      router.onClose(conn);
    });
    ws.on('error', (err) => log(`socket error ${err.code || err.message}`));
  }

  const timers = [
    // 死活確認: 次の ping までに pong がなければ切断(ホストなら部屋を破棄、ゲストならホストに peer_left)
    setInterval(() => {
      for (const conn of conns) {
        if (!conn.alive) {
          conn.ws.terminate();
          continue;
        }
        conn.alive = false;
        conn.ws.ping();
      }
    }, settings.PING_INTERVAL_MS),
    setInterval(() => {
      router.closeIdleRooms();
      closeRoomless();
      ipLimits.prune();
    }, settings.IDLE_CHECK_INTERVAL_MS),
    setInterval(() => {
      const seconds = settings.MONITOR_INTERVAL_MS / 1000;
      log(`monitor rooms=${rooms.size} connections=${conns.size} sent=${Math.round(bytesOutSinceMonitor / seconds)}B/s rss=${Math.round(process.memoryUsage().rss / 1048576)}MB`);
      bytesOutSinceMonitor = 0;
    }, settings.MONITOR_INTERVAL_MS),
  ];
  if (settings.STATS) timers.push(setInterval(logStats, settings.STATS_INTERVAL_MS));
  for (const timer of timers) timer.unref();

  /** 部屋を出た(部屋が閉じた)まま JOIN_TIMEOUT_MS 以上たった接続を切断する(接続の枠を専有させない) */
  function closeRoomless() {
    const t = now();
    for (const conn of conns) {
      if (conn.peer) conn.roomlessSince = null;
      else if (conn.roomlessSince === null) conn.roomlessSince = t;
      else if (conn.joinedOnce && t - conn.roomlessSince >= settings.JOIN_TIMEOUT_MS) conn.close();
    }
  }

  /** STATS=1: 接続ごと(部屋コードとピア番号)の受信・送信の kbps(STATS_WINDOW_MS の移動平均) */
  function logStats() {
    const t = now();
    for (const conn of conns) {
      conn.samples.push({ t, bytesIn: conn.bytesIn, bytesOut: conn.bytesOut });
      while (conn.samples.length > 1 && t - conn.samples[0].t > settings.STATS_WINDOW_MS) conn.samples.shift();
      if (!conn.peer || conn.samples.length < 2) continue;
      const first = conn.samples[0];
      const seconds = (t - first.t) / 1000;
      const kbps = (bytes) => (bytes * 8 / 1000 / seconds).toFixed(1);
      log(`stats ${conn.peer.room.code}#${conn.peer.index} in=${kbps(conn.bytesIn - first.bytesIn)}kbps out=${kbps(conn.bytesOut - first.bytesOut)}kbps`);
    }
  }

  return {
    settings,
    rooms,
    connectionCount: () => conns.size,

    /** @returns {Promise<number>} 待ち受けているポート(0 を渡すと空きポート) */
    listen(port) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port === undefined ? settings.PORT : port, () => {
          server.removeListener('error', reject);
          resolve(server.address().port);
        });
      });
    },

    /** 新規接続を止め、全接続とタイマーを閉じる */
    close() {
      accepting = false;
      for (const timer of timers) clearInterval(timer);
      for (const conn of conns) conn.ws.terminate();
      wss.close();
      return new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}

function pathOf(url) {
  return new URL(url || '/', 'http://localhost').pathname;
}

function byteLength(data) {
  if (Array.isArray(data)) return data.reduce((sum, b) => sum + b.length, 0);
  return data.byteLength;
}

/**
 * 起動時に出す行(README の「Playing on a local network」で読む)。
 * @param {number} port - 待ち受けているポート
 * @param {{ALLOWED_ORIGINS: string[], LATENCY_MS: number}} settings
 * @param {object} interfaces - os.networkInterfaces() の結果
 * @returns {string[]}
 */
function startupLines(port, settings, interfaces) {
  const urls = [`ws://localhost:${port}/ws (this PC)`].concat(lanAddresses(interfaces).map((address) => `ws://${address}:${port}/ws (network)`));
  const lines = [
    `relay server listening on port ${port} (all network interfaces)`,
    `connect at ${urls.join(', ')}`,
    `pages allowed to connect (ALLOWED_ORIGINS): ${settings.ALLOWED_ORIGINS.join(', ') || '(none)'}`,
  ];
  if (settings.LATENCY_MS) lines.push(`added latency (LATENCY_MS): ${settings.LATENCY_MS}ms each way`);
  return lines;
}

/** WebSocket のハンドシェイクを HTTP のエラーで拒否する */
function reject(socket, status) {
  socket.once('finish', () => socket.destroy());
  socket.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/* node:coverage disable */
// 直接実行したときだけ(npm start / npm run relay)。統合テストは createRelayServer を使う
if (require.main === module) {
  const relay = createRelayServer();
  const log = (line) => console.log(`${new Date().toISOString()} ${line}`);
  relay.listen().then((port) => {
    startupLines(port, relay.settings, os.networkInterfaces()).forEach(log);
  }, (err) => {
    console.error(`cannot listen on port ${relay.settings.PORT}: ${err.message}`);
    process.exit(1);
  });
  process.on('SIGTERM', () => {
    log('SIGTERM: closing all connections');
    setTimeout(() => process.exit(0), 5000).unref();   // (閉じ終わらなくても終了する)
    relay.close().then(() => process.exit(0));
  });
  process.on('uncaughtException', (err) => {
    console.error(err);
    process.exit(1);   // ホスティング先の自動再起動に任せる
  });
}
/* node:coverage enable */

module.exports = { createRelayServer, startupLines };
