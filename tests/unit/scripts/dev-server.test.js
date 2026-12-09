'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { resolvePath, createServer, parsePort, startupLines } = require('../../../scripts/dev-server.js');

describe('scripts/dev-server.js', () => {
  describe('resolvePath', () => {
    const root = path.resolve('/srv/client');

    it('/ は index.html、それ以外は root からの相対パス', () => {
      assert.equal(resolvePath(root, '/'), path.join(root, 'index.html'));
      assert.equal(resolvePath(root, '/js/gauntlet.js'), path.join(root, 'js/gauntlet.js'));
      assert.equal(resolvePath(root, '/js/'), path.join(root, 'js/index.html'));
    });

    it('root の外を指すパスは null', () => {
      assert.equal(resolvePath(root, '/../secret.txt'), null);
      assert.equal(resolvePath(root, '/js/../../secret.txt'), null);
    });

    it('root と同じ名前で始まる隣のディレクトリも外とみなす', () => {
      assert.equal(resolvePath(root, '/../client-other/x.js'), null);
    });
  });

  describe('parsePort', () => {
    it('既定は 8000、--port で指定、不正なら null', () => {
      assert.equal(parsePort([]), 8000);
      assert.equal(parsePort(['--port', '9000']), 9000);
      assert.equal(parsePort(['--port', 'abc']), null);
      assert.equal(parsePort(['--port']), null);
      assert.equal(parsePort(['--port', '70000']), null);
    });
  });

  describe('サーバー', () => {
    let dir;
    let server;
    let base;

    before(async () => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-server-'));
      fs.mkdirSync(path.join(dir, 'client', 'js'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'client', 'index.html'), '<!DOCTYPE html>');
      fs.writeFileSync(path.join(dir, 'client', 'js', 'game.js'), 'var x = 1;');
      fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');
      server = createServer({ root: path.join(dir, 'client') });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      base = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it('ファイルを Content-Type 付きで返し、キャッシュさせない(?v= のクエリは無視)', async () => {
      const res = await fetch(`${base}/js/game.js?v=1`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'text/javascript; charset=utf-8');
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(await res.text(), 'var x = 1;');
    });

    it('/ と末尾の / がないディレクトリは index.html を返す', async () => {
      for (const url of ['/', '']) {
        const res = await fetch(`${base}${url}`);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
      }
      const res = await fetch(`${base}/js`);
      assert.equal(res.status, 404, 'js/ に index.html はない');
    });

    it('存在しないファイルは 404(キャッシュさせない)', async () => {
      const res = await fetch(`${base}/nothing.js`);
      assert.equal(res.status, 404);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    });

    /** URL を正規化せずにそのまま送る(fetch は .. や %2e%2e を送る前に取り除く) */
    function rawGet(rawPath) {
      return new Promise((resolve, reject) => {
        http.get(`${base}${rawPath}`, (res) => {
          res.resume();
          resolve(res.statusCode);
        }).on('error', reject);
      });
    }

    it('.. や %2e%2e は URL の正規化で root の中に留まる(外のファイルは返さない)', async () => {
      assert.equal(await rawGet('/../secret.txt'), 404);
      assert.equal(await rawGet('/%2e%2e/secret.txt'), 404);
    });

    it('デコード後に root の外を指すパス(..%2f)は 403', async () => {
      assert.equal(await rawGet('/..%2fsecret.txt'), 403);
      assert.equal(await rawGet('/js/..%2f..%2fsecret.txt'), 403);
    });

    it('デコードできないパスは 400', async () => {
      const res = await fetch(`${base}/%E0%A4%A.js`);
      assert.equal(res.status, 400);
    });

    it('HEAD は本文なしで 200、GET / HEAD 以外は 405', async () => {
      const head = await fetch(`${base}/js/game.js`, { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(await head.text(), '');
      const post = await fetch(`${base}/js/game.js`, { method: 'POST' });
      assert.equal(post.status, 405);
      assert.equal(post.headers.get('allow'), 'GET, HEAD');
    });
  });
});

describe('startupLines(起動時の表示)', () => {
  it('ポート・フォルダと、この PC と LAN から開く URL を出す', () => {
    const interfaces = {
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      en0: [{ address: '192.168.1.10', family: 'IPv4', internal: false }],
    };
    assert.deepEqual(startupLines(8000, 'src/client', interfaces), [
      'serving src/client on port 8000 (all network interfaces, no cache)',
      'open http://localhost:8000/ (this PC), http://192.168.1.10:8000/ (network)',
    ]);
  });

  it('LAN のアドレスがなければ localhost だけ', () => {
    assert.equal(startupLines(9000, '.', {})[1], 'open http://localhost:9000/ (this PC)');
  });
});
