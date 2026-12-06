'use strict';
/**
 * 中継サーバーの統合テスト用: createRelayServer を空きポートで起動し、ws クライアントで接続する。
 */
const WebSocket = require('ws');
const { createRelayServer } = require('../../src/server/relay.js');

const ORIGIN = 'http://localhost:8000';

/**
 * @param {object} [options] - createRelayServer の options(環境変数は読まない。ログは logs に記録)
 * @returns {Promise<{relay: object, url: string, port: number, logs: string[]}>}
 */
async function startRelay(options) {
  const logs = [];
  const relay = createRelayServer(Object.assign({ env: {}, log: (line) => logs.push(line) }, options));
  const port = await relay.listen(0);
  return { relay, port, url: `ws://127.0.0.1:${port}/ws`, logs };
}

/**
 * 接続する。ハンドシェイクが HTTP のエラーで拒否されたら、そのステータスで reject する。
 * @param {string} url
 * @param {object} [options]
 * @param {string|null} [options.origin] - null なら Origin ヘッダを送らない
 * @param {object} [options.headers]
 * @param {boolean} [options.autoPong] - false ならサーバーの ping に応答しない
 * @returns {Promise<object>} クライアント
 */
function connect(url, options) {
  const opts = Object.assign({ origin: ORIGIN, headers: {}, autoPong: true }, options);
  const wsOptions = { headers: opts.headers, autoPong: opts.autoPong };
  if (opts.origin !== null) wsOptions.origin = opts.origin;
  const ws = new WebSocket(url, wsOptions);
  ws.binaryType = 'nodebuffer';
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve(createClient(ws)));
    ws.once('unexpected-response', (req, res) => {
      reject(Object.assign(new Error(`HTTP ${res.statusCode}`), { status: res.statusCode }));
      req.destroy();
    });
    ws.once('error', (err) => reject(err));
  });
}

function createClient(ws) {
  const queue = [];      // 受け取ったメッセージ(JSON はオブジェクト、バイナリは Buffer)
  const waiters = [];
  const closed = new Promise((resolve) => ws.once('close', (code) => resolve(code)));

  ws.on('message', (data, isBinary) => {
    const message = isBinary ? Buffer.from(data) : JSON.parse(data.toString('utf8'));
    queue.push(message);
    for (let n = 0; n < waiters.length; n++) {
      if (waiters[n].match(message)) {
        const [waiter] = waiters.splice(n, 1);
        queue.splice(queue.indexOf(message), 1);
        waiter.resolve(message);
        break;
      }
    }
  });

  function take(match, timeoutMs) {
    const index = queue.findIndex(match);
    if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { match, resolve };
      waiters.push(waiter);
      setTimeout(() => {
        const n = waiters.indexOf(waiter);
        if (n >= 0) {
          waiters.splice(n, 1);
          reject(new Error('timeout waiting for message'));
        }
      }, timeoutMs || 2000).unref();
    });
  }

  return {
    ws,
    closed,
    queue,
    send(message) { ws.send(JSON.stringify(message)); },
    sendBinary(bytes) { ws.send(Buffer.from(bytes)); },
    /** @returns {Promise<object>} 次の JSON(type を指定するとその type の) */
    next(type, timeoutMs) { return take((m) => !Buffer.isBuffer(m) && (!type || m.type === type), timeoutMs); },
    /** @returns {Promise<Buffer>} 次のバイナリ */
    nextBinary(timeoutMs) { return take((m) => Buffer.isBuffer(m), timeoutMs); },
    /** @returns {Promise<number>} 切断されたときの close コード(timeoutMs までに切断されなければ reject。テストを止めないため) */
    waitClosed(timeoutMs) {
      return Promise.race([closed, new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error('timeout waiting for close')), timeoutMs || 2000).unref();
      })]);
    },
    close() { ws.close(); return closed; },
    terminate() { ws.terminate(); return closed; },
  };
}

module.exports = { startRelay, connect, ORIGIN };
