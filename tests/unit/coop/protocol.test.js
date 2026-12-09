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
      assert.equal(Protocol.ERROR_TEXT.ROOM_FULL, 'This room is full (4/4)');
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

describe('Coop.Protocol(バイナリ)', () => {
  describe('INPUT', () => {
    it('3バイトに書き、読み戻せる。上位2ビットと seq の桁あふれは落とす', () => {
      const bytes = Protocol.encodeInput(0xFF, 256 + 7);
      assert.deepEqual([...bytes], [Protocol.MSG.INPUT, 0x3F, 7]);
      assert.deepEqual(Protocol.decodeInput(bytes, 0), { flags: 0x3F, seq: 7 });
      const framed = Uint8Array.of(9, ...Protocol.encodeInput(Protocol.INPUT_BIT.UP | Protocol.INPUT_BIT.NUKE, 3));
      assert.deepEqual(Protocol.decodeInput(framed, 1), { flags: 33, seq: 3 });
    });

    it('種別・長さが違えば null', () => {
      assert.equal(Protocol.decodeInput(Uint8Array.of(Protocol.MSG.SNAPSHOT, 0, 0), 0), null);
      assert.equal(Protocol.decodeInput(Uint8Array.of(Protocol.MSG.INPUT, 0), 0), null);
      assert.equal(Protocol.decodeInput(Uint8Array.of(Protocol.MSG.INPUT, 0, 0, 0), 0), null);
    });
  });

  describe('SNAPSHOT', () => {
    const { SNAPSHOT } = Protocol;

    /** ヘッダ・プレイヤー・エンティティ・変化・Cue を書いた Uint8Array(先頭に送信元の1バイト) */
    function build(content) {
      const buffer = new ArrayBuffer(SNAPSHOT.BUFFER_BYTES);
      const view = new DataView(buffer, 1);
      let o = SNAPSHOT.HEADER;
      for (const p of content.players) { Protocol.writePlayer(view, o, p); o += SNAPSHOT.PLAYER; }
      for (const e of content.entities) { Protocol.writeEntity(view, o, e); o += SNAPSHOT.ENTITY; }
      for (const s of content.statics) { Protocol.writeStatic(view, o, s); o += SNAPSHOT.STATIC; }
      for (const c of content.cues) o = Protocol.writeCue(view, o, c);
      Protocol.writeHeader(view, Object.assign({}, content, {
        playerCount: content.players.length, entityCount: content.entities.length,
        staticCount: content.statics.length, cueCount: content.cues.length,
      }));
      return new Uint8Array(buffer, 0, 1 + o);
    }

    const player = {
      slot: 2, x: 100, y: 2000, frame: 35, health: 70000, score: 123456, keys: 3, potions: 2,
      flags: Protocol.PLAYER_FLAG.DEAD | Protocol.PLAYER_FLAG.EXITING, hurting: 300, healing: 4,
      exitCount: 5, exitMax: 30, exitDx: -12, exitDy: 40000, ackSeq: 9,
    };
    const cues = [
      { kind: 'sound', sound: 17 }, { kind: 'extraLife' }, { kind: 'help', nlevel: 3 }, { kind: 'state', state: 'won' },
      { kind: 'notice', notice: 'joined', slot: 1 }, { kind: 'music', action: 'fade' },
      { kind: 'fx', fx: 1, x: 640, y: 320, delay: 5 },
    ];
    const content = {
      tick: 123456789, nlevel: 7, viewport: { x: 10.25, y: 3.5, w: 768 }, lives: 4,
      players: [player, Object.assign({}, player, { slot: 0, flags: 0 })],
      entities: [{ id: 3, gen: 2, sx: 10, sy: 5, x: 64, y: 96, w: 32, h: 32 }, { id: 900, gen: 255, sx: 1, sy: 2, x: 3, y: 4, w: 5, h: 6 }],
      statics: [{ id: 5, removed: true, sx: 1, sy: 2, x: 3, y: 4, w: 32, h: 32 }],
      cues,
    };

    it('書いたものを読み戻せる(値は型の範囲に丸める)', () => {
      const bytes = build(content);
      const out = Protocol.createSnapshot();
      assert.equal(Protocol.readSnapshot(bytes, 1, out), true);
      assert.equal(out.tick, 123456789);
      assert.equal(out.nlevel, 7);
      assert.deepEqual(out.viewport, { x: 10.25, y: 3.5, w: 768 });
      assert.equal(out.lives, 4);
      assert.equal(out.playerCount, 2);
      assert.deepEqual(out.players[0], Object.assign({}, player, {
        health: 65535, flags: player.flags | Protocol.PLAYER_FLAG.JOINED, hurting: 255, exitDy: 32767,
      }));
      assert.equal(out.players[1].flags, Protocol.PLAYER_FLAG.JOINED, '参加中の bit0 は常に立てる');
      assert.equal(out.entityCount, 2);
      assert.deepEqual(out.entities.slice(0, 2), content.entities);
      assert.equal(out.staticCount, 1);
      assert.deepEqual(out.statics[0], content.statics[0]);
      assert.deepEqual(out.cues, cues);
    });

    it('読み込み先の要素を使い回す', () => {
      const out = Protocol.createSnapshot();
      Protocol.readSnapshot(build(content), 1, out);
      const first = out.entities[0];
      Protocol.readSnapshot(build(Object.assign({}, content, { entities: [], cues: [] })), 1, out);
      assert.equal(out.entityCount, 0);
      assert.equal(out.entities[0], first);
      assert.deepEqual(out.cues, []);
    });

    it('種別・長さ・件数・Cue が合わなければ false', () => {
      const out = Protocol.createSnapshot();
      const good = build(content);
      assert.equal(Protocol.readSnapshot(good.subarray(0, good.length - 1), 1, out), false, '短い');
      const longer = new Uint8Array(good.length + 1);
      longer.set(good);
      assert.equal(Protocol.readSnapshot(longer, 1, out), false, '余り');
      assert.equal(Protocol.readSnapshot(Uint8Array.of(0, Protocol.MSG.INPUT, 0, 0), 1, out), false);
      assert.equal(Protocol.readSnapshot(Uint8Array.of(0, Protocol.MSG.SNAPSHOT), 1, out), false);
      const badCount = build(Object.assign({}, content, { cues: [] }));
      new DataView(badCount.buffer, 1).setUint8(13, 5);
      assert.equal(Protocol.readSnapshot(badCount, 1, out), false, 'プレイヤーが5人');
      const badSlot = build(Object.assign({}, content, { players: [Object.assign({}, player, { slot: 4 })], cues: [] }));
      assert.equal(Protocol.readSnapshot(badSlot, 1, out), false, 'slot が範囲外');
      for (const bad of [[9], [Protocol.CUE.state, 2], [Protocol.CUE.notice, 7, 0], [Protocol.CUE.music, 4]]) {
        const bytes = build(Object.assign({}, content, { cues: [] }));
        const grown = new Uint8Array(bytes.length + bad.length);
        grown.set(bytes);
        grown.set(bad, bytes.length);
        new DataView(grown.buffer, 1).setUint8(18, 1);
        assert.equal(Protocol.readSnapshot(grown, 1, out), false, `Cue ${bad}`);
      }
      const cut = build(Object.assign({}, content, { cues: [{ kind: 'fx', fx: 0, x: 0, y: 0, delay: 0 }] }));
      assert.equal(Protocol.readSnapshot(cut.subarray(0, cut.length - 1), 1, out), false, 'Cue の途中で終わる');
    });

    it('知らない Cue は書かない。cueSize は種別ごとのバイト数', () => {
      const view = new DataView(new ArrayBuffer(8));
      assert.equal(Protocol.writeCue(view, 2, { kind: 'unknown' }), 2);
      assert.deepEqual(cues.map(Protocol.cueSize), [2, 1, 2, 2, 3, 2, 7]);
      assert.equal(Protocol.cueSize({ kind: 'x' }), 0);
    });

    it('SOUND / FX の番号表', () => {
      assert.equal(Protocol.SOUND.length, 21);
      assert.equal(Protocol.SOUND[0], 'gameover');
      assert.equal(Protocol.SOUND[20], 'opendoor');
      assert.deepEqual([...Protocol.FX], ['GENERATOR_DEATH', 'MONSTER_DEATH', 'WEAPON_HIT']);
    });
  });
});
