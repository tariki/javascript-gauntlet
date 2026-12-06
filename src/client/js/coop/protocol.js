/**
 * Coop.Protocol: ブラウザと中継サーバーで共有する通信の定義(docs/architecture.md の「通信プロトコル詳細」)。
 * 現在は中継に必要な部分(バージョン・ピア番号・バイナリの種別・エラーコード・部屋コード・表示名)。
 * SNAPSHOT / INPUT のエンコード・デコードと SOUND / FX の番号表は F6 で追加する。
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
  const PROTOCOL_VERSION = 1;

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
    ROOM_NOT_FOUND: '部屋が見つかりません。コードを確認してください',
    ROOM_FULL: 'この部屋は満員です(4/4)',
    ROOM_LIMIT: 'サーバーが混み合っています。時間をおいて再度お試しください',
    VERSION_MISMATCH: 'ゲームのバージョンが異なります。ページを再読み込みしてください',
    INVALID_MESSAGE: '通信エラーが発生しました',
    RATE_LIMITED: '通信エラーが発生しました',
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

  return {
    PROTOCOL_VERSION, PEER, MSG, INPUT_LENGTH, ERROR, ERROR_TEXT, ROOM_CODE, NAME_MAX_GRAPHEMES,
    normalizeRoomCode, normalizeName, defaultName,
  };
});
