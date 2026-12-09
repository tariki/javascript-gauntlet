'use strict';

/**
 * 開発用の静的ファイルサーバー。src/client/ を配信し、すべての応答に Cache-Control: no-store を付ける
 * (<script> の ?v= は PROTOCOL_VERSION を上げるまで変えないため、キャッシュさせると書き換えた JS が反映されない)。
 * 本番配信には使わない(任意の静的ホスティングで配信する。docs/architecture.md)。
 *
 * 使い方:
 *   node scripts/dev-server.js              8000番ポートで起動する(npm run dev)
 *   node scripts/dev-server.js --port 9000  ポートを指定する
 */

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { lanAddresses } = require('../src/server/network.js');

const DEFAULT_ROOT = path.resolve(__dirname, '../src/client');
const DEFAULT_PORT = 8000;

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

/**
 * URL のパスから、配信するファイルの絶対パスを求める。
 * @param {string} root - 配信するディレクトリ(絶対パス)
 * @param {string} urlPath - デコード済みの URL のパス(クエリを含まない)
 * @returns {string|null} root の外を指していれば null
 */
function resolvePath(root, urlPath) {
  let file = path.resolve(root, `.${urlPath}`);
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  if (urlPath.endsWith('/')) file = path.join(file, 'index.html');
  return file;
}

function send(res, status, headers, body) {
  res.writeHead(status, Object.assign({ 'Cache-Control': 'no-store' }, headers));
  res.end(body);
}

/**
 * @param {{ root?: string, log?: function(string): void }} [options]
 * @returns {http.Server} 待ち受けは呼び出し側が listen する
 */
function createServer(options) {
  const opts = options || {};
  const root = path.resolve(opts.root || DEFAULT_ROOT);
  const log = opts.log || (() => {});

  return http.createServer((req, res) => {
    const finish = (status, headers, body) => {
      log(`${req.method} ${req.url} ${status}`);
      send(res, status, headers, req.method === 'HEAD' ? undefined : body);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      finish(405, { Allow: 'GET, HEAD' }, 'Method Not Allowed');
      return;
    }
    let urlPath;
    try {
      urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch (err) {
      finish(400, {}, `Bad Request: ${err.message}`);
      return;
    }
    let file = resolvePath(root, urlPath);
    if (!file) {
      finish(403, {}, 'Forbidden');
      return;
    }
    fs.stat(file, (statErr, stat) => {
      if (!statErr && stat.isDirectory()) {
        file = path.join(file, 'index.html');   // 末尾の / がないディレクトリ
      }
      fs.readFile(file, (readErr, data) => {
        if (readErr) {
          finish(404, {}, 'Not Found');
          return;
        }
        const type = CONTENT_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
        finish(200, { 'Content-Type': type, 'Content-Length': data.length }, data);
      });
    });
  });
}

/**
 * @param {string[]} args - コマンドライン引数
 * @returns {number|null} ポート番号。不正なら null
 */
function parsePort(args) {
  const at = args.indexOf('--port');
  if (at < 0) return DEFAULT_PORT;
  const port = Number(args[at + 1]);
  return Number.isInteger(port) && port >= 0 && port <= 65535 ? port : null;
}

/**
 * 起動時に出す行(README の「Playing on a local network」で読む)。
 * @param {number} port - 待ち受けているポート
 * @param {string} root - 配信しているフォルダ(表示用の相対パス)
 * @param {object} interfaces - os.networkInterfaces() の結果
 * @returns {string[]}
 */
function startupLines(port, root, interfaces) {
  const urls = [`http://localhost:${port}/ (this PC)`].concat(lanAddresses(interfaces).map((address) => `http://${address}:${port}/ (network)`));
  return [
    `serving ${root} on port ${port} (all network interfaces, no cache)`,
    `open ${urls.join(', ')}`,
  ];
}

function main(args) {
  const port = parsePort(args);
  if (port === null) {
    console.error('Usage: node scripts/dev-server.js [--port N]');
    return 1;
  }
  const server = createServer({ log: (line) => console.log(line) });
  server.on('error', (err) => {
    console.error(`dev-server failed: ${err.message}`);
    process.exitCode = 1;
  });
  server.listen(port, () => {
    startupLines(port, path.relative(process.cwd(), DEFAULT_ROOT) || '.', os.networkInterfaces()).forEach((line) => console.log(line));
  });
  return 0;
}

if (require.main === module) {
  const code = main(process.argv.slice(2));
  if (code !== 0) process.exitCode = code;
}

module.exports = { CONTENT_TYPES, DEFAULT_PORT, resolvePath, createServer, parsePort, startupLines, main };
