'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const TeamRules = require('../../../src/client/js/coop/team-rules.js');
const { createPlayers } = require('../../helpers/factories.js');

/** respawn / spectate を gauntlet.js の Player と同じ状態変化で持つプレイヤー */
function teamPlayers(fieldsBySlot) {
  const players = createPlayers(fieldsBySlot);
  for (const p of players) {
    if (p.nextExtraLifeAt === undefined) p.nextExtraLifeAt = 10000;
    if (p.score === undefined) p.score = 0;
    p.frozen = p.frozen || false;
    p.respawns = [];
    p.respawn = function(x, y) {
      this.respawns.push({ x, y });
      this.dead = false;
      this.spectating = false;
      this.x = x;
      this.y = y;
    };
    p.spectate = function() {
      this.dead = true;
      this.spectating = true;
    };
    p.active = function() { return this.joined && !this.dead && !this.exiting && !this.frozen; };
  }
  return players;
}

/** TeamRules と発行されたイベントの記録を作る */
function setup(fieldsBySlot, options) {
  const opts = Object.assign({ lives: 5, playing: true }, options);
  const team = { players: teamPlayers(fieldsBySlot), lives: opts.lives, over: false, levelExiting: false };
  const events = [];
  const deps = {
    isPlaying: () => opts.playing,
    publish: (name, ...args) => events.push([name].concat(args)),
    spawnPosition: () => ({ x: 500, y: 600 }),
  };
  const rules = new TeamRules(team, deps);
  return { team, rules, events, players: team.players, opts };
}

/** p を倒す(gauntlet.js の Player.die と同じく dead にしてから通知する) */
function kill(rules, p) {
  p.dead = true;
  rules.onPlayerDeath(p);
}

describe('Coop.TeamRules', () => {
  describe('reset', () => {
    it('既定は 5、指定した値は 0〜9 に収め、over を戻す', () => {
      const { team, rules } = setup([{}]);
      team.over = true;
      rules.reset();
      assert.deepEqual([team.lives, team.over], [5, false]);
      rules.reset(0);
      assert.equal(team.lives, 0);
      rules.reset(20);
      assert.equal(team.lives, 9);
      rules.reset(-3);
      assert.equal(team.lives, 0);
      rules.reset(NaN);
      assert.equal(team.lives, 5);
    });
  });

  describe('onPlayerDeath', () => {
    it('残機があれば1消費し、倒れた場所で復活する', () => {
      const { team, rules, events, players } = setup([{ x: 100, y: 200 }]);
      kill(rules, players[0]);
      assert.equal(team.lives, 4);
      assert.deepEqual(players[0].respawns, [{ x: 100, y: 200 }]);
      assert.equal(players[0].dead, false);
      assert.deepEqual(events, [['PLAYER_RESPAWN', players[0]]]);
    });

    it('残機が0なら観戦になり、他に参加者がいればゲームオーバーにならない', () => {
      const { team, rules, events, players } = setup([{}, {}], { lives: 0 });
      kill(rules, players[1]);
      assert.equal(players[1].spectating, true);
      assert.equal(team.over, false);
      assert.deepEqual(events, [['PLAYER_SPECTATE', players[1]]]);
    });

    it('全員が観戦になったらゲームオーバー(1回だけ)', () => {
      const { team, rules, events, players } = setup([{}, {}], { lives: 0 });
      kill(rules, players[0]);
      kill(rules, players[1]);
      assert.equal(team.over, true);
      assert.deepEqual(events.map((e) => e[0]), ['PLAYER_SPECTATE', 'PLAYER_SPECTATE', 'GAME_OVER']);
      kill(rules, players[1]);
      assert.equal(events.length, 3, 'over の後は何もしない');
    });

    it('playing 以外では何もしない', () => {
      const { team, rules, events, players } = setup([{}], { playing: false });
      kill(rules, players[0]);
      assert.deepEqual([team.lives, events.length, players[0].respawns.length], [5, 0, 0]);
    });
  });

  describe('onScoreChanged', () => {
    it('10,000 の倍数を超えるたびに +1(プレイヤーごと)', () => {
      const { team, rules, events, players } = setup([{}, {}]);
      players[0].score = 9999;
      rules.onScoreChanged(players[0]);
      assert.equal(team.lives, 5);
      players[0].score = 10000;
      rules.onScoreChanged(players[0]);
      players[1].score = 10500;
      rules.onScoreChanged(players[1]);
      assert.equal(team.lives, 7);
      assert.deepEqual([players[0].nextExtraLifeAt, players[1].nextExtraLifeAt], [20000, 20000]);
      assert.deepEqual(events, [['EXTRA_LIFE', 6], ['EXTRA_LIFE', 7]]);
    });

    it('1回の加算で複数の閾値を越えたら、その数だけ増える', () => {
      const { team, rules, players } = setup([{}]);
      players[0].score = 30000;
      rules.onScoreChanged(players[0]);
      assert.equal(team.lives, 8);
      assert.equal(players[0].nextExtraLifeAt, 40000);
    });

    it('上限 9 の間に越えた閾値は繰り越さない', () => {
      const { team, rules, players } = setup([{}], { lives: 9 });
      players[0].score = 20000;
      rules.onScoreChanged(players[0]);
      assert.equal(team.lives, 9);
      team.lives = 3;
      rules.onScoreChanged(players[0]);
      assert.equal(team.lives, 3, '越えた分は後から増えない');
      players[0].score = 30000;
      rules.onScoreChanged(players[0]);
      assert.equal(team.lives, 4);
    });

    it('勝利・ゲームオーバーの後は増えない', () => {
      const { team, rules, players } = setup([{}]);
      team.over = true;
      players[0].score = 10000;
      rules.onScoreChanged(players[0]);
      assert.equal(team.lives, 5);
    });
  });

  describe('update(観戦者の自動復活)', () => {
    it('残機があれば、スロット順に1人ずつ、残機の数まで復活させる', () => {
      const { team, rules, events, players } = setup([{}, { dead: true, spectating: true }, {}, { dead: true, spectating: true }], { lives: 1 });
      rules.update();
      assert.equal(players[1].spectating, false);
      assert.deepEqual(players[1].respawns, [{ x: 500, y: 600 }]);
      assert.equal(players[3].spectating, true, '残機が足りない');
      assert.equal(team.lives, 0);
      assert.deepEqual(events, [['PLAYER_RESPAWN', players[1]]]);
      team.lives = 2;
      rules.update();
      assert.equal(players[3].spectating, false);
      assert.equal(team.lives, 1);
    });

    it('操作可能なプレイヤーがいなければ復活させない(出口中・待機中だけ)', () => {
      const { team, rules, players } = setup([{ exiting: { count: 1 } }, { dead: true, spectating: true }]);
      rules.update();
      assert.equal(players[1].spectating, true);
      assert.equal(team.lives, 5);
    });

    it('レベル移動中・playing 以外・over の後は復活させない', () => {
      for (const change of [(s) => { s.team.levelExiting = true; }, (s) => { s.opts.playing = false; }, (s) => { s.team.over = true; }]) {
        const s = setup([{}, { dead: true, spectating: true }]);
        change(s);
        s.rules.update();
        assert.equal(s.players[1].spectating, true);
      }
    });
  });

  describe('イベント名', () => {
    it('発行するイベント名は gauntlet.js の EVENT のキーと一致する', () => {
      const fs = require('fs');
      const path = require('path');
      const src = fs.readFileSync(path.join(__dirname, '../../../src/client/js/gauntlet.js'), 'utf8');
      const names = new Set();
      const rules = fs.readFileSync(path.join(__dirname, '../../../src/client/js/coop/team-rules.js'), 'utf8');
      for (const m of rules.matchAll(/publish\('([A-Z_]+)'/g)) names.add(m[1]);
      assert.deepEqual([...names].sort(), ['EXTRA_LIFE', 'GAME_OVER', 'PLAYER_RESPAWN', 'PLAYER_SPECTATE']);
      for (const name of names) assert.match(src, new RegExp(`\\b${name}:\\s+\\d+`), name);
    });
  });

  describe('出口・勝利', () => {
    it('onPlayerExiting: 他の参加者(観戦者を除く)を待機にする', () => {
      const { rules, players } = setup([{}, {}, { dead: true, spectating: true }, undefined]);
      rules.onPlayerExiting(players[0]);
      assert.deepEqual(players.map((p) => p.frozen), [false, true, false, false]);
    });

    it('onWin: 全員を待機にし、以後は死亡を判定しない', () => {
      const { team, rules, events, players } = setup([{}, {}]);
      rules.onWin();
      assert.equal(team.over, true);
      assert.deepEqual(players.slice(0, 2).map((p) => p.frozen), [true, true]);
      kill(rules, players[0]);
      assert.equal(events.length, 0);
    });
  });
});
