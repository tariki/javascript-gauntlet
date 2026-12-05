'use strict';

const PLAYER_CBOX = { x: 8, y: 8, w: 16, h: 24 };   // gauntlet.js の CBOX.PLAYER(TILE = 32)

/**
 * gauntlet.js の Player と同じ形の、テスト用プレイヤーを作る。
 * active() は gauntlet.js と同じ式(joined && !dead && !exiting)で求める。
 *
 * @param {object} [fields] - 上書きするフィールド
 * @returns {object}
 */
function createPlayer(fields) {
  const player = Object.assign({
    player: true,
    slot: 0,
    joined: true,
    dead: false,
    spectating: false,
    exiting: false,
    x: 0,
    y: 0,
    cbox: PLAYER_CBOX,
    type: { player: true },
  }, fields);
  player.active = function() { return this.joined && !this.dead && !this.exiting; };
  return player;
}

/**
 * 4スロットのプレイヤー配列を作る。指定しないスロットは未参加。
 *
 * @param {Array<object|undefined>} fieldsBySlot - スロットごとのフィールド
 * @returns {object[]}
 */
function createPlayers(fieldsBySlot) {
  const players = [];
  for (let slot = 0; slot < 4; slot++) {
    const fields = fieldsBySlot[slot];
    players.push(createPlayer(Object.assign({ slot, joined: Boolean(fields) }, fields)));
  }
  return players;
}

module.exports = { PLAYER_CBOX, createPlayer, createPlayers };
