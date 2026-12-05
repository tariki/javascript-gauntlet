'use strict';
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { TARGETS, buildAll, main } = require('../../../scripts/build-assets.js');

describe('build-assets', () => {
  describe('コミット済みの生成物', () => {
    it('js/game.js と js/vendor.js が結合結果と一致する(不一致なら npm run build:assets で再生成する)', () => {
      assert.deepEqual(buildAll({ check: true }), []);
    });

    it('結合の対象は旧 Rakefile と同じ順序である', () => {
      const names = TARGETS.map((target) => ({
        output: target.output,
        sources: target.sources.map((source) => path.basename(source)),
      }));
      assert.deepEqual(names, [
        {
          output: 'src/client/js/vendor.js',
          sources: ['stats.js', 'sizzle.js', 'animator.js', 'audio-fx.js', 'state-machine.js'],
        },
        {
          output: 'src/client/js/game.js',
          sources: ['base.js', 'game.js', 'pubsub.js', 'dom.js', 'key.js', 'math.js'],
        },
      ]);
    });
  });

  describe('buildAll(一時ディレクトリ)', () => {
    const targets = [{ output: 'out.js', sources: ['a.js', 'b.js'] }];
    let rootDir;

    beforeEach(() => {
      rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-assets-'));
      fs.writeFileSync(path.join(rootDir, 'a.js'), 'var a = 1;\n');
      fs.writeFileSync(path.join(rootDir, 'b.js'), 'var b = 2;');
    });

    afterEach(() => {
      fs.rmSync(rootDir, { recursive: true, force: true });
    });

    const readOutput = () => fs.readFileSync(path.join(rootDir, 'out.js'), 'utf8');

    it('書き込みモードではソースを区切り文字なしで順に連結して書き込む', () => {
      assert.deepEqual(buildAll({ rootDir, targets }), ['out.js']);
      assert.equal(readOutput(), 'var a = 1;\nvar b = 2;');
    });

    it('check モードでは一致していれば空配列を返す', () => {
      fs.writeFileSync(path.join(rootDir, 'out.js'), 'var a = 1;\nvar b = 2;');
      assert.deepEqual(buildAll({ rootDir, targets, check: true }), []);
    });

    it('check モードでは古い生成物を検出し、書き換えない', () => {
      fs.writeFileSync(path.join(rootDir, 'out.js'), 'stale');
      assert.deepEqual(buildAll({ rootDir, targets, check: true }), ['out.js']);
      assert.equal(readOutput(), 'stale');
    });

    it('check モードでは生成物がなければ検出し、作らない', () => {
      assert.deepEqual(buildAll({ rootDir, targets, check: true }), ['out.js']);
      assert.equal(fs.existsSync(path.join(rootDir, 'out.js')), false);
    });

    it('ソースがなければ例外を投げる', () => {
      fs.rmSync(path.join(rootDir, 'b.js'));
      assert.throws(() => buildAll({ rootDir, targets }), { code: 'ENOENT' });
    });
  });

  describe('main', () => {
    const targets = [{ output: 'out.js', sources: ['a.js'] }];
    let rootDir;

    beforeEach((t) => {
      t.mock.method(console, 'log', () => {});
      t.mock.method(console, 'error', () => {});
      rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-assets-main-'));
      fs.writeFileSync(path.join(rootDir, 'a.js'), 'var a = 1;');
    });

    afterEach(() => {
      fs.rmSync(rootDir, { recursive: true, force: true });
    });

    it('未知の引数では何も書き込まずに 1 を返す', () => {
      assert.equal(main(['--chek'], { rootDir, targets }), 1);
      assert.equal(fs.existsSync(path.join(rootDir, 'out.js')), false);
    });

    it('引数なしでは生成物を書き込んで 0 を返す', () => {
      assert.equal(main([], { rootDir, targets }), 0);
      assert.equal(fs.readFileSync(path.join(rootDir, 'out.js'), 'utf8'), 'var a = 1;');
    });

    it('--check で生成物が最新なら 0 を返す', () => {
      fs.writeFileSync(path.join(rootDir, 'out.js'), 'var a = 1;');
      assert.equal(main(['--check'], { rootDir, targets }), 0);
    });

    it('--check で生成物が古ければ 1 を返す', () => {
      fs.writeFileSync(path.join(rootDir, 'out.js'), 'stale');
      assert.equal(main(['--check'], { rootDir, targets }), 1);
    });

    it('ソースがなければ例外を外に出さずに 1 を返す', () => {
      fs.rmSync(path.join(rootDir, 'a.js'));
      assert.equal(main([], { rootDir, targets }), 1);
    });
  });
});
