/**
 * Coop.Protocol: ブラウザと中継サーバーで共有する通信の定義(docs/architecture.md の「通信プロトコル詳細」)。
 * バージョン・ピア番号・エラーコード・部屋コード・表示名と、バイナリの INPUT / SNAPSHOT の読み書き、
 * Cue の種別と SOUND / FX の番号表。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./config.js'));
  else
    (root.Coop = root.Coop || {}).Protocol = factory(root.Coop.config);
})(this, function(config) {
  'use strict';

  /** 通信の形式の版。バイナリ形式・メッセージの種別と意味・番号表を変えたら1上げる(index.html の ?v= も同じ値にする) */
  const PROTOCOL_VERSION = 2;   // 2: ゲーム同期(game_start / level_load / SNAPSHOT / INPUT。段階3)

  /** ピア番号(0 = ホスト、1〜3 = ゲスト)。BROADCAST はホストが送るバイナリの宛先「全ゲスト」 */
  const PEER = Object.freeze({ HOST: 0, BROADCAST: 0xFF, MAX: config.MAX_PLAYERS });

  /** バイナリのペイロードの先頭1バイト(種別) */
  const MSG = Object.freeze({ SNAPSHOT: 0x01, INPUT: 0x02 });

  /** INPUT のペイロードの長さ(種別 + ボタン + seq) */
  const INPUT_LENGTH = 3;

  /** 中継サーバーが返すエラーコード */
  const ERROR = Object.freeze({
    ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
    ROOM_FULL: 'ROOM_FULL',
    ROOM_LIMIT: 'ROOM_LIMIT',
    VERSION_MISMATCH: 'VERSION_MISMATCH',
    INVALID_MESSAGE: 'INVALID_MESSAGE',
    RATE_LIMITED: 'RATE_LIMITED',
  });

  /** エラーコードごとのユーザーへの表示(機能設計書のエラー表) */
  const ERROR_TEXT = Object.freeze({
    ROOM_NOT_FOUND: 'Room not found. Please check the code',
    ROOM_FULL: 'This room is full (4/4)',
    ROOM_LIMIT: 'The server is busy. Please try again later',
    VERSION_MISMATCH: 'The game version is different. Please reload the page',
    INVALID_MESSAGE: 'A communication error occurred',
    RATE_LIMITED: 'A communication error occurred',
  });

  /** 部屋コード: 紛らわしい 0/O/1/I/L を除く31文字から6文字 */
  const ROOM_CODE = Object.freeze({
    ALPHABET: '23456789ABCDEFGHJKMNPQRSTUVWXYZ',
    LENGTH: 6,
    PATTERN: /^[2-9A-HJKMNP-Z]{6}$/,
  });

  /**
   * @param {*} value - 入力された部屋コード
   * @returns {string|null} 大文字にした部屋コード。形式に合わなければ null
   */
  function normalizeRoomCode(value) {
    if (typeof value !== 'string') return null;
    const code = value.trim().toUpperCase();
    return ROOM_CODE.PATTERN.test(code) ? code : null;
  }

  /** 表示名の最大の長さ(書記素 = 見た目の1文字) */
  const NAME_MAX_GRAPHEMES = 12;

  // 制御文字(Cc)と書式制御文字(Cf。文字の向きを変える U+202E など)
  // (Unicode プロパティのエスケープは ES2018 のため、RegExp の文字列で書く)
  const INVISIBLE = new RegExp('[\\p{Cc}\\p{Cf}]', 'gu');

  /** @returns {string} 表示名の既定値('Player 1' はホスト) */
  function defaultName(index) {
    return 'Player ' + (index + 1);
  }

  /**
   * @param {*} value - 入力された表示名
   * @param {number} index - ピア番号(空のときの既定名に使う)
   * @returns {string} 制御文字・書式制御文字を除き、前後の空白を除き、12書記素に切り詰めた名前。空なら既定名
   */
  function normalizeName(value, index) {
    const text = (typeof value === 'string') ? value.replace(INVISIBLE, '').trim() : '';
    const graphemes = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (s) => s.segment);
    const name = graphemes.slice(0, NAME_MAX_GRAPHEMES).join('').trim();
    return name || defaultName(index);
  }

  //---------------------------------------------------------------------------
  // バイナリ: INPUT / SNAPSHOT(docs/architecture.md の「バイナリフレームの形式」。多バイト整数はリトルエンディアン)
  //---------------------------------------------------------------------------

  /** INPUT のボタンのビット */
  const INPUT_BIT = Object.freeze({ UP: 1, DOWN: 2, LEFT: 4, RIGHT: 8, FIRE: 16, NUKE: 32 });
  const INPUT_MASK = 0x3F;

  /** @returns {Uint8Array} INPUT のペイロード(3バイト) */
  function encodeInput(flags, seq) {
    return Uint8Array.of(MSG.INPUT, flags & INPUT_MASK, seq & 0xFF);
  }

  /**
   * @param {Uint8Array} bytes
   * @param {number} offset - ペイロードの先頭
   * @returns {{ flags: number, seq: number } | null} 種別・長さが違えば null(上位2ビットは無視する)
   */
  function decodeInput(bytes, offset) {
    if (bytes.length - offset !== INPUT_LENGTH || bytes[offset] !== MSG.INPUT) return null;
    return { flags: bytes[offset + 1] & INPUT_MASK, seq: bytes[offset + 2] };
  }

  /** PlayerView の flags */
  const PLAYER_FLAG = Object.freeze({ JOINED: 1, DEAD: 2, SPECTATING: 4, EXITING: 8, INVULNERABLE: 16, FROZEN: 32 });

  /** SNAPSHOT のサイズと上限 */
  const SNAPSHOT = Object.freeze({
    HEADER: 20, PLAYER: 24, ENTITY: 11, STATIC: 11,
    MAX_ENTITIES: 1000, MAX_STATIC_CHANGES: 200, MAX_CUES: 255,
    BUFFER_BYTES: 16384,
  });

  /** Cue の種別値 */
  const CUE = Object.freeze({ sound: 1, extraLife: 2, help: 3, state: 4, notice: 5, music: 6, fx: 7 });
  const CUE_KIND = ['', 'sound', 'extraLife', 'help', 'state', 'notice', 'music', 'fx'];
  /** state Cue の値(0 loading と 2 help は予約で送らない) */
  const CUE_STATE = ['', 'playing', '', 'lost', 'won'];
  const NOTICE = ['left', 'joined'];
  const MUSIC = ['level', 'fade', 'stop', 'menu'];

  /** 効果音の番号表(cfg.sounds の id と同じ名前・同じ順。BGM は含まない) */
  const SOUND = Object.freeze(['gameover', 'victory', 'femalepain1', 'femalepain2', 'malepain1', 'malepain2', 'exitlevel', 'highscore',
    'firewarrior', 'firevalkyrie', 'firewizard', 'fireelf', 'collectgold', 'collectpotion', 'collectkey', 'collectfood',
    'generatordeath', 'monsterdeath1', 'monsterdeath2', 'monsterdeath3', 'opendoor']);
  /** FX の番号表(gauntlet.js の FX 定数の名前) */
  const FX = Object.freeze(['GENERATOR_DEATH', 'MONSTER_DEATH', 'WEAPON_HIT']);

  function u8(v) { return Math.max(0, Math.min(0xFF, Math.round(v) || 0)); }
  function u16(v) { return Math.max(0, Math.min(0xFFFF, Math.round(v) || 0)); }
  function s16(v) { return Math.max(-0x8000, Math.min(0x7FFF, Math.round(v) || 0)); }
  function u32(v) { return Math.max(0, Math.min(0xFFFFFFFF, Math.round(v) || 0)); }

  /** @returns {number} Cue のバイト数(未知の種別は 0) */
  function cueSize(cue) {
    switch (cue.kind) {
      case 'extraLife': return 1;
      case 'sound': case 'help': case 'state': case 'music': return 2;
      case 'notice': return 3;
      case 'fx': return 7;
      default: return 0;
    }
  }

  /** @returns {number} 書いた後のオフセット(書けない Cue は書かずに同じオフセット) */
  function writeCue(view, offset, cue) {
    const kind = CUE[cue.kind];
    if (!kind) return offset;
    view.setUint8(offset, kind);
    switch (cue.kind) {
      case 'sound': view.setUint8(offset + 1, u8(cue.sound)); break;
      case 'help': view.setUint8(offset + 1, u8(cue.nlevel)); break;
      case 'state': view.setUint8(offset + 1, Math.max(0, CUE_STATE.indexOf(cue.state))); break;
      case 'notice': view.setUint8(offset + 1, Math.max(0, NOTICE.indexOf(cue.notice))); view.setUint8(offset + 2, u8(cue.slot)); break;
      case 'music': view.setUint8(offset + 1, Math.max(0, MUSIC.indexOf(cue.action))); break;
      case 'fx':
        view.setUint8(offset + 1, u8(cue.fx));
        view.setUint16(offset + 2, u16(cue.x), true);
        view.setUint16(offset + 4, u16(cue.y), true);
        view.setUint8(offset + 6, u8(cue.delay));
        break;
    }
    return offset + cueSize(cue);
  }

  /** @returns {{ cue: object, size: number } | null} 読めなければ null */
  function readCue(view, offset, end) {
    if (offset >= end) return null;
    const kind = CUE_KIND[view.getUint8(offset)];
    if (!kind) return null;
    const cue = { kind };
    const size = cueSize(cue);
    if (offset + size > end) return null;
    switch (kind) {
      case 'sound': cue.sound = view.getUint8(offset + 1); break;
      case 'help': cue.nlevel = view.getUint8(offset + 1); break;
      case 'state': cue.state = CUE_STATE[view.getUint8(offset + 1)]; if (!cue.state) return null; break;
      case 'notice': cue.notice = NOTICE[view.getUint8(offset + 1)]; cue.slot = view.getUint8(offset + 2); if (!cue.notice) return null; break;
      case 'music': cue.action = MUSIC[view.getUint8(offset + 1)]; if (!cue.action) return null; break;
      case 'fx':
        cue.fx = view.getUint8(offset + 1);
        cue.x = view.getUint16(offset + 2, true);
        cue.y = view.getUint16(offset + 4, true);
        cue.delay = view.getUint8(offset + 6);
        break;
    }
    return { cue, size };
  }

  /** ヘッダを書く(件数はそれぞれの書き込み後に setUint16 などで書き直してよい) */
  function writeHeader(view, h) {
    view.setUint8(0, MSG.SNAPSHOT);
    view.setUint32(1, u32(h.tick), true);
    view.setUint8(5, u8(h.nlevel));
    view.setUint16(6, u16(h.viewport.x * 4), true);
    view.setUint16(8, u16(h.viewport.y * 4), true);
    view.setUint16(10, u16(h.viewport.w), true);
    view.setUint8(12, u8(h.lives));
    view.setUint8(13, u8(h.playerCount));
    view.setUint16(14, u16(h.entityCount), true);
    view.setUint16(16, u16(h.staticCount), true);
    view.setUint8(18, u8(h.cueCount));
    view.setUint8(19, 0);
  }

  /** プレイヤー1件(24バイト)を書く */
  function writePlayer(view, o, p) {
    view.setUint8(o, u8(p.slot));
    view.setUint16(o + 1, u16(p.x), true);
    view.setUint16(o + 3, u16(p.y), true);
    view.setUint8(o + 5, u8(p.frame));
    view.setUint16(o + 6, u16(p.health), true);
    view.setUint32(o + 8, u32(p.score), true);
    view.setUint8(o + 12, u8(p.keys));
    view.setUint8(o + 13, u8(p.potions));
    view.setUint8(o + 14, (p.flags | PLAYER_FLAG.JOINED) & 0x3F);
    view.setUint8(o + 15, u8(p.hurting));
    view.setUint8(o + 16, u8(p.healing));
    view.setUint8(o + 17, u8(p.exitCount));
    view.setUint8(o + 18, u8(p.exitMax));
    view.setInt16(o + 19, s16(p.exitDx), true);
    view.setInt16(o + 21, s16(p.exitDy), true);
    view.setUint8(o + 23, u8(p.ackSeq));
  }

  /** 動くエンティティ1件(11バイト)を書く */
  function writeEntity(view, o, e) {
    view.setUint16(o, u16(e.id), true);
    view.setUint8(o + 2, u8(e.gen));
    view.setUint8(o + 3, u8(e.sx));
    view.setUint8(o + 4, u8(e.sy));
    view.setUint16(o + 5, u16(e.x), true);
    view.setUint16(o + 7, u16(e.y), true);
    view.setUint8(o + 9, u8(e.w));
    view.setUint8(o + 10, u8(e.h));
  }

  /** 動かないエンティティの変化1件(11バイト)を書く */
  function writeStatic(view, o, s) {
    view.setUint16(o, u16(s.id), true);
    view.setUint8(o + 2, s.removed ? 1 : 0);
    view.setUint8(o + 3, u8(s.sx));
    view.setUint8(o + 4, u8(s.sy));
    view.setUint16(o + 5, u16(s.x), true);
    view.setUint16(o + 7, u16(s.y), true);
    view.setUint8(o + 9, u8(s.w));
    view.setUint8(o + 10, u8(s.h));
  }

  /** @returns {object} readSnapshot で使い回す読み込み先 */
  function createSnapshot() {
    return {
      tick: 0, nlevel: 0, viewport: { x: 0, y: 0, w: 0 }, lives: 0,
      players: [], playerCount: 0, entities: [], entityCount: 0, statics: [], staticCount: 0, cues: [],
    };
  }

  function slotOf(list, n, create) {
    if (!list[n]) list[n] = create();
    return list[n];
  }

  /**
   * SNAPSHOT を out に読む(配列の要素は使い回す。Cue だけは新しいオブジェクト)。
   * @param {Uint8Array} bytes
   * @param {number} offset - ペイロードの先頭(種別バイト)
   * @param {object} out - createSnapshot() の戻り値
   * @returns {boolean} 形式が正しければ true(false のとき out の中身は不定)
   */
  function readSnapshot(bytes, offset, out) {
    const length = bytes.length - offset;
    if (length < SNAPSHOT.HEADER || bytes[offset] !== MSG.SNAPSHOT) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, length);
    const P = view.getUint8(13);
    const E = view.getUint16(14, true);
    const S = view.getUint16(16, true);
    const C = view.getUint8(18);
    if (P > PEER.MAX || E > SNAPSHOT.MAX_ENTITIES || S > SNAPSHOT.MAX_STATIC_CHANGES) return false;
    let o = SNAPSHOT.HEADER;
    if (o + P * SNAPSHOT.PLAYER + E * SNAPSHOT.ENTITY + S * SNAPSHOT.STATIC + C > length) return false;
    out.tick = view.getUint32(1, true);
    out.nlevel = view.getUint8(5);
    out.viewport.x = view.getUint16(6, true) / 4;
    out.viewport.y = view.getUint16(8, true) / 4;
    out.viewport.w = view.getUint16(10, true);
    out.lives = view.getUint8(12);
    for (let n = 0; n < P; n++, o += SNAPSHOT.PLAYER) {
      const p = slotOf(out.players, n, () => ({}));
      p.slot = view.getUint8(o);
      p.x = view.getUint16(o + 1, true);
      p.y = view.getUint16(o + 3, true);
      p.frame = view.getUint8(o + 5);
      p.health = view.getUint16(o + 6, true);
      p.score = view.getUint32(o + 8, true);
      p.keys = view.getUint8(o + 12);
      p.potions = view.getUint8(o + 13);
      p.flags = view.getUint8(o + 14);
      p.hurting = view.getUint8(o + 15);
      p.healing = view.getUint8(o + 16);
      p.exitCount = view.getUint8(o + 17);
      p.exitMax = view.getUint8(o + 18);
      p.exitDx = view.getInt16(o + 19, true);
      p.exitDy = view.getInt16(o + 21, true);
      p.ackSeq = view.getUint8(o + 23);
      if (p.slot >= PEER.MAX) return false;
    }
    out.playerCount = P;
    for (let n = 0; n < E; n++, o += SNAPSHOT.ENTITY) {
      const e = slotOf(out.entities, n, () => ({}));
      e.id = view.getUint16(o, true);
      e.gen = view.getUint8(o + 2);
      e.sx = view.getUint8(o + 3);
      e.sy = view.getUint8(o + 4);
      e.x = view.getUint16(o + 5, true);
      e.y = view.getUint16(o + 7, true);
      e.w = view.getUint8(o + 9);
      e.h = view.getUint8(o + 10);
    }
    out.entityCount = E;
    for (let n = 0; n < S; n++, o += SNAPSHOT.STATIC) {
      const s = slotOf(out.statics, n, () => ({}));
      s.id = view.getUint16(o, true);
      s.removed = (view.getUint8(o + 2) & 1) === 1;
      s.sx = view.getUint8(o + 3);
      s.sy = view.getUint8(o + 4);
      s.x = view.getUint16(o + 5, true);
      s.y = view.getUint16(o + 7, true);
      s.w = view.getUint8(o + 9);
      s.h = view.getUint8(o + 10);
    }
    out.staticCount = S;
    out.cues.length = 0;
    for (let n = 0; n < C; n++) {
      const read = readCue(view, o, length);
      if (!read) return false;
      out.cues.push(read.cue);
      o += read.size;
    }
    return o === length;
  }

  return {
    PROTOCOL_VERSION, PEER, MSG, INPUT_LENGTH, ERROR, ERROR_TEXT, ROOM_CODE, NAME_MAX_GRAPHEMES,
    normalizeRoomCode, normalizeName, defaultName,
    INPUT_BIT, encodeInput, decodeInput,
    PLAYER_FLAG, SNAPSHOT, CUE, SOUND, FX, cueSize, writeCue, writeHeader, writePlayer, writeEntity, writeStatic,
    createSnapshot, readSnapshot,
  };
});
