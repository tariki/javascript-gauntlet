'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Protocol = require('../../../src/client/js/coop/protocol.js');

describe('Coop.Protocol', () => {
  describe('定数', () => {
    it('ピア番号・種別・INPUT の長さは docs/architecture.md のとおり', () => {
      assert.deepEqual(Object.assign({}, Protocol.PEER), { HOST: 0, BROADCAST: 0xFF, MAX: 4 });
      assert.deepEqual(Object.assign({}, Protocol.MSG), { SNAPSHOT: 0x01, INPUT: 0x02 });
      assert.equal(Protocol.INPUT_LENGTH, 3);
      assert.ok(Number.isInteger(Protocol.PROTOCOL_VERSION) && Protocol.PROTOCOL_VERSION >= 1);
    });

    it('全てのエラーコードに表示文言がある', () => {
      assert.deepEqual(Object.keys(Protocol.ERROR).sort(), Object.keys(Protocol.ERROR_TEXT).sort());
      for (const code of Object.keys(Protocol.ERROR)) assert.equal(Protocol.ERROR[code], code);
      assert.equal(Protocol.ERROR_TEXT.ROOM_FULL, 'この部屋は満員です(4/4)');
    });
  });

  describe('部屋コード', () => {
    it('文字は紛らわしい 0/O/1/I/L を除く31文字で、PATTERN と一致する', () => {
      const { ALPHABET, PATTERN, LENGTH } = Protocol.ROOM_CODE;
      assert.equal(ALPHABET.length, 31);
      assert.equal(new Set(ALPHABET).size, 31);
      for (const c of '0O1IL') assert.ok(!ALPHABET.includes(c), c);
      for (const c of ALPHABET) assert.ok(PATTERN.test(c.repeat(LENGTH)), c);
      assert.equal(LENGTH, 6);
    });

    it('normalizeRoomCode: 大文字にして前後の空白を除く。形式に合わなければ null', () => {
      assert.equal(Protocol.normalizeRoomCode('k7mpq2'), 'K7MPQ2');
      assert.equal(Protocol.normalizeRoomCode(' K7MPQ2 '), 'K7MPQ2');
      for (const bad of ['K7MPQ', 'K7MPQ22', 'K7MPQ0', 'K7MPQO', 'K7MPQI', 'K7-PQ2', '', null, 123456, undefined])
        assert.equal(Protocol.normalizeRoomCode(bad), null, String(bad));
    });
  });

  describe('表示名', () => {
    it('空・文字列以外・空白だけのときは「Player N」(N = ピア番号 + 1)', () => {
      assert.equal(Protocol.normalizeName('', 0), 'Player 1');
      assert.equal(Protocol.normalizeName('   ', 2), 'Player 3');
      assert.equal(Protocol.normalizeName(null, 1), 'Player 2');
      assert.equal(Protocol.normalizeName(42, 3), 'Player 4');
      assert.equal(Protocol.defaultName(0), 'Player 1');
    });

    it('12書記素(見た目の1文字)に切り詰める。全角・結合文字・絵文字も1文字と数える', () => {
      assert.equal(Protocol.normalizeName('abcdefghijklmnop', 0), 'abcdefghijkl');
      assert.equal(Protocol.normalizeName('あいうえおかきくけこさしすせそ', 0), 'あいうえおかきくけこさし');
      const flag = '\u{1F1EF}\u{1F1F5}';     // 🇯🇵(2つのコードポイントで1文字)
      const accent = 'é';              // é(結合文字)
      assert.equal(Protocol.normalizeName(flag.repeat(13), 0), flag.repeat(12));
      assert.equal(Protocol.normalizeName(accent.repeat(13), 0), accent.repeat(12));
    });

    it('制御文字と書式制御文字(文字の向きを変える U+202E など)を取り除き、前後の空白を除く', () => {
      assert.equal(Protocol.normalizeName('  Al‮ice\u0000\n ', 0), 'Alice');
      assert.equal(Protocol.normalizeName('​‮', 1), 'Player 2', '見えない文字だけなら既定名');
      assert.equal(Protocol.normalizeName('<b>x</b>', 0), '<b>x</b>', 'HTML は変えない(表示は textContent)');
    });
  });
});
