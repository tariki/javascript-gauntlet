'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const CLIENT_DIR = path.resolve(__dirname, '../../../src/client');
const html = fs.readFileSync(path.join(CLIENT_DIR, 'index.html'), 'utf8');

// src を持つ <script> の src 属性(文書内の順)
const scriptSrcs = Array.from(html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g), (m) => m[1]);
const scriptPaths = scriptSrcs.map((src) => src.split('?')[0]);

describe('index.html', () => {
  it('src を持つ全ての <script> に、PROTOCOL_VERSION と同じ値の ?v= が付いている', () => {
    // PROTOCOL_VERSION を上げたら全て書き換え、古いファイルがキャッシュから使われるのを防ぐ(docs/architecture.md)
    const { PROTOCOL_VERSION } = require('../../../src/client/js/coop/protocol.js');
    const versions = scriptSrcs.map((src) => (/\?v=(\d+)$/.exec(src) || [])[1]);
    assert.ok(versions.length > 0);
    assert.ok(versions.every((v) => v !== undefined), `?v= のない script: ${scriptSrcs.join(', ')}`);
    assert.deepEqual([...new Set(versions)], [String(PROTOCOL_VERSION)], `?v= の値: ${versions.join(', ')}`);
  });

  it('js/coop/ の全ファイルを読み込んでいる', () => {
    const coopFiles = fs.readdirSync(path.join(CLIENT_DIR, 'js/coop'))
      .filter((name) => name.endsWith('.js'))
      .map((name) => `js/coop/${name}`);
    const missing = coopFiles.filter((file) => !scriptPaths.includes(file));
    assert.deepEqual(missing, []);
  });

  it('vendor.js → game.js → js/coop/ → gauntlet.js の順に読み込み、gauntlet.js が最後である', () => {
    const vendor = scriptPaths.indexOf('js/vendor.js');
    const game = scriptPaths.indexOf('js/game.js');
    const gauntlet = scriptPaths.indexOf('js/gauntlet.js');
    const coop = scriptPaths
      .map((p, index) => ({ p, index }))
      .filter(({ p }) => p.startsWith('js/coop/'))
      .map(({ index }) => index);
    assert.ok(vendor >= 0 && vendor < game, 'vendor.js は game.js より前');
    assert.ok(coop.every((index) => index > game && index < gauntlet), 'js/coop/ は game.js と gauntlet.js の間');
    assert.equal(gauntlet, scriptPaths.length - 1, 'gauntlet.js は最後');
  });

  it('スコアボードの4枠に状態表示(.status)があり、「multiplayer coming soon」(.multi)はない', () => {
    for (const id of ['warrior', 'valkyrie', 'wizard', 'elf']) {
      const box = new RegExp(`<div id='${id}' class='player'>([\\s\\S]*?)\\n      </div>`).exec(html);
      assert.ok(box, id);
      assert.match(box[1], /class='status'/, id);
      assert.match(box[1], /class='press'/, `${id}: メニュー用の表示は残す`);
    }
    assert.doesNotMatch(html, /class='multi'/);
  });

  it('チーム残機(#lives)は上限の 9 個のアイコンを持ち、画像が存在する。通知(#notice)がある', () => {
    const lives = /<div id='lives'[^>]*>([\s\S]*?)<\/div>/.exec(html);
    assert.ok(lives);
    const icons = lives[1].match(/<img class='life' src="images\/life.png">/g) || [];
    assert.equal(icons.length, require('../../../src/client/js/coop/config.js').TEAM.MAX_LIVES);
    assert.ok(fs.existsSync(path.join(CLIENT_DIR, 'images/life.png')));
    assert.match(html, /<div id="notice"/);
  });

  it('js/coop/config.js を他の js/coop/ より先に読み込む(依存される側が先)', () => {
    const coop = scriptPaths.filter((p) => p.startsWith('js/coop/'));
    assert.equal(coop[0], 'js/coop/config.js');
  });
});
