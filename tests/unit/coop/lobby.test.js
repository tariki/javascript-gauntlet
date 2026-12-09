'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Lobby = require('../../../src/client/js/coop/lobby.js');

const { LobbyRoom, MESSAGE } = Lobby;

describe('Coop.Lobby', () => {
  describe('LobbyRoom', () => {
    it('ホスト(ピア0)だけがいる状態で始まり、名前は正規化する', () => {
      const room = new LobbyRoom('  ');
      assert.deepEqual(room.toState(1234), {
        started: false, members: [{ index: 0, name: 'Player 1', slot: null }], highScore: 1234,
      });
      room.addMember(2, 'ゆうこ\u0007');
      room.addMember(1, '');
      assert.deepEqual(room.toState().members.map((m) => [m.index, m.name]), [[0, 'Player 1'], [1, 'Player 2'], [2, 'ゆうこ']]);
      assert.equal(room.toState().highScore, 0);
    });

    it('空いているキャラクターだけを選べる(選び直すと前のものは空く)', () => {
      const room = new LobbyRoom('host');
      room.addMember(1, 'g');
      assert.deepEqual(room.select(0, 2), { ok: true });
      assert.deepEqual(room.select(1, 2), { ok: false, reason: 'taken' });
      assert.deepEqual(room.select(0, 2), { ok: true }, '自分が選んでいるものを選び直すのは ok');
      assert.deepEqual(room.select(0, 3), { ok: true });
      assert.deepEqual(room.select(1, 2), { ok: true }, '前に選んでいたものは空く');
      assert.equal(room.holderOf(2), 1);
      assert.equal(room.holderOf(0), null);
    });

    it('範囲外・整数でないスロット、いないメンバーは invalid', () => {
      const room = new LobbyRoom('host');
      for (const slot of [-1, 4, 1.5, '1', null, undefined]) {
        assert.deepEqual(room.select(0, slot), { ok: false, reason: 'invalid' }, String(slot));
      }
      assert.deepEqual(room.select(3, 0), { ok: false, reason: 'invalid' });
      assert.equal(room.toState().members[0].slot, null);
    });

    it('全員が選ぶまで開始できない。退出したメンバーのキャラクターは空く', () => {
      const room = new LobbyRoom('host');
      assert.equal(room.canStart(), false);
      room.select(0, 0);
      assert.equal(room.canStart(), true);
      room.addMember(1, 'g');
      assert.equal(room.canStart(), false);
      room.select(1, 1);
      assert.equal(room.canStart(), true);
      room.removeMember(1);
      assert.equal(room.holderOf(1), null);
      assert.deepEqual(room.select(0, 1), { ok: true });
    });
  });

  describe('isLobbyState', () => {
    const good = { started: false, members: [{ index: 0, name: 'a', slot: null }, { index: 3, name: 'b', slot: 3 }], highScore: 0 };

    it('正しい形を受け入れる', () => {
      assert.equal(Lobby.isLobbyState(good), true);
      assert.equal(Lobby.isLobbyState({ started: false, members: [{ index: 0, name: 'a'.repeat(64), slot: null }] }), true);
    });

    it('形の違うものを拒む', () => {
      const bad = [
        null, 'x', {}, { started: 'no', members: [] }, { started: false, members: {} },
        { started: false, members: [1, 2, 3, 4, 5].map((i) => ({ index: i % 4, name: 'a', slot: null })) },
        { started: false, members: [null] },
        { started: false, members: [{ index: 4, name: 'a', slot: null }] },
        { started: false, members: [{ index: 0, name: 1, slot: null }] },
        { started: false, members: [{ index: 0, name: 'a', slot: 4 }] },
        { started: false, members: [{ index: 0, name: 'a' }] },
        { started: false, members: [{ index: 0, name: 'a'.repeat(65), slot: null }] },
        { started: false, members: [{ index: 1, name: 'a', slot: null }, { index: 1, name: 'b', slot: null }] },
        { started: false, members: [{ index: 0, name: 'a', slot: 2 }, { index: 1, name: 'b', slot: 2 }] },
      ];
      for (const data of bad) assert.equal(Lobby.isLobbyState(data), false, JSON.stringify(data));
    });
  });

  it('moveCursor は 0〜3 で回り込む', () => {
    assert.equal(Lobby.moveCursor(0, -1), 3);
    assert.equal(Lobby.moveCursor(3, 1), 0);
    assert.equal(Lobby.moveCursor(1, 1), 2);
  });

  describe('view', () => {
    const state = {
      started: false,
      members: [{ index: 0, name: 'けんた', slot: 0 }, { index: 1, name: 'ゆうこ', slot: 1 }, { index: 2, name: 'たかし', slot: null }],
      highScore: 0,
    };

    it('lobby_state がまだなければ読み込み中', () => {
      assert.deepEqual(Lobby.view(null, 1, 0), { loading: true, isHost: false, rows: [], unselected: [], canStart: false, status: 'LOADING...' });
    });

    it('キャラクターごとの行・未選択の名前・START の可否(ホスト)', () => {
      const v = Lobby.view(state, 0, 1);
      assert.equal(v.isHost, true);
      assert.deepEqual(v.rows, [
        { slot: 0, name: 'けんた', isHost: true, isMine: true, isCursor: false, taken: false },
        { slot: 1, name: 'ゆうこ', isHost: false, isMine: false, isCursor: true, taken: true },
        { slot: 2, name: null, isHost: false, isMine: false, isCursor: false, taken: false },
        { slot: 3, name: null, isHost: false, isMine: false, isCursor: false, taken: false },
      ]);
      assert.deepEqual(v.unselected, ['たかし']);
      assert.equal(v.canStart, false);
      assert.equal(v.status, 'WAITING FOR PLAYERS');
      const all = Object.assign({}, state, { members: state.members.slice(0, 2) });
      assert.equal(Lobby.view(all, 0, 0).status, 'PRESS S TO START');
      assert.equal(Lobby.view(all, 0, 0).canStart, true);
    });

    it('ゲーム中は GAME IN PROGRESS で開始できない', () => {
      const started = Object.assign({}, state, { started: true, members: state.members.slice(0, 2) });
      for (const index of [0, 1]) {
        assert.equal(Lobby.view(started, index, 0).status, 'GAME IN PROGRESS');
        assert.equal(Lobby.view(started, index, 0).canStart, false);
      }
      const room = new LobbyRoom('host');
      room.started = true;
      assert.equal(room.toState().started, true);
    });

    it('ゲーム中に入ってまだ選んでいないゲストには SELECT A CHARACTER TO JOIN', () => {
      const started = Object.assign({}, state, { started: true });
      assert.equal(Lobby.view(started, 2, 0).status, 'SELECT A CHARACTER TO JOIN');
      assert.equal(Lobby.view(started, 2, 0).canStart, false);
      assert.equal(Lobby.view(started, 1, 0).status, 'GAME IN PROGRESS', '選んだ後(参加処理中・参加中)');
      assert.equal(Lobby.view(started, 0, 0).status, 'GAME IN PROGRESS', 'ホスト');
      assert.equal(Lobby.view(started, 3, 0).status, 'GAME IN PROGRESS', '(メンバーの一覧にまだいない)');
    });

    it('ゲストには WAITING FOR HOST', () => {
      const v = Lobby.view(state, 1, 0);
      assert.equal(v.isHost, false);
      assert.equal(v.status, 'WAITING FOR HOST');
      assert.equal(v.rows[1].isMine, true);
      assert.equal(v.rows[0].taken, true);
    });
  });

  describe('URL と部屋コード', () => {
    it('招待URLは relay 以外のクエリとハッシュを除き room を付ける', () => {
      assert.equal(Lobby.inviteUrl('https://example.com/gauntlet/index.html?room=OLD234&lives=3#x', 'K7MPQ2'),
        'https://example.com/gauntlet/index.html?room=K7MPQ2');
      assert.equal(Lobby.inviteUrl('http://localhost:8000/?relay=ws%3A%2F%2Fh%3A1%2Fws', 'K7MPQ2'),
        'http://localhost:8000/?relay=ws%3A%2F%2Fh%3A1%2Fws&room=K7MPQ2');
    });

    it('?room= の値を大文字にして取り出す(形式は検査しない)', () => {
      assert.equal(Lobby.roomFromSearch('?room=%20k7mpq2'), 'K7MPQ2');
      assert.equal(Lobby.roomFromSearch('?room=bad'), 'BAD');
      assert.equal(Lobby.roomFromSearch('?room=' + 'a'.repeat(100)).length, 12, '長すぎる値は切り詰める');
      assert.equal(Lobby.roomFromSearch('?lives=3'), null);
      assert.equal(Lobby.roomFromSearch(''), null);
      assert.equal(Lobby.roomFromSearch(undefined), null);
    });

    it('codeError は形式の誤りに文言を返す', () => {
      assert.equal(Lobby.codeError('k7mpq2'), null);
      assert.equal(Lobby.codeError('K7MPQO'), MESSAGE.INVALID_CODE);
      assert.equal(Lobby.codeError(''), MESSAGE.INVALID_CODE);
    });
  });

  it('noticeText は参加・退出の文言(名前がなければ Player N)', () => {
    assert.equal(Lobby.noticeText('joined', 'ゆうこ', 1), 'ゆうこ joined');
    assert.equal(Lobby.noticeText('left', '<b>x</b>', 2), '<b>x</b> left');
    assert.equal(Lobby.noticeText('left', undefined, 2), 'Player 3 left');
  });

  it('closedText は理由ごとの文言(知らない理由はConnection lost)', () => {
    assert.equal(Lobby.closedText('host_left'), 'The host has left');
    assert.equal(Lobby.closedText('idle'), 'The room has expired');
    assert.equal(Lobby.closedText('connection_lost'), 'Connection lost');
    assert.equal(Lobby.closedText('toString'), 'Connection lost');
    assert.equal(Lobby.closedText(undefined), 'Connection lost');
  });
});
