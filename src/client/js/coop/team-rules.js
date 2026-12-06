/**
 * Coop.TeamRules: チーム残機・復活・観戦・ゲームオーバー・出口のルール(機能設計 A3・UC2・UC3、PRD F4)。
 * game には触れず、必要な操作はコンストラクタで受け取る(docs/development-guidelines.md の依存の受け取り方)。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./config.js'));
  else
    (root.Coop = root.Coop || {}).TeamRules = factory(root.Coop.config);
})(this, function(config) {
  'use strict';

  const TEAM = config.TEAM;

  class TeamRules {
    /**
     * @param {{ players: object[], lives: number, over: boolean, levelExiting: boolean }} team - game.team(書き換える)
     * @param {object} deps
     * @param {function(): boolean} deps.isPlaying - ゲームが playing 状態か
     * @param {function(string, ...*): void} deps.publish - イベント名('PLAYER_RESPAWN' など)と引数で発行する
     * @param {function(object): {x: number, y: number}} deps.spawnPosition - 自動復活する位置(操作可能なプレイヤーの近くの空きマス)
     */
    constructor(team, deps) {
      this.team = team;
      this.deps = deps;
    }

    /**
     * ゲーム開始時に呼ぶ。
     * @param {number} [lives] - 開始時の残機(デバッグ用。省略時は TEAM.INITIAL_LIVES。0〜MAX_LIVES に収める)
     */
    reset(lives) {
      const n = (typeof lives === 'number' && isFinite(lives)) ? Math.floor(lives) : TEAM.INITIAL_LIVES;
      this.team.lives = Math.max(0, Math.min(TEAM.MAX_LIVES, n));
      this.team.over = false;
    }

    /** 判定を行う状態か(ゲームオーバー・勝利の後と、playing 以外では何もしない) */
    judging() {
      return !this.team.over && this.deps.isPlaying();
    }

    /**
     * 体力が0になったとき。残機があればその場で復活、なければ観戦。全員が観戦になればゲームオーバー。
     * 同じフレームに複数人が倒れたときは、倒れた順(PLAYER_DEATH の発行順)に1人ずつ処理する。
     * playing 以外で倒れることはない(update が走るのは playing / lost / won で、lost・won では全員が観戦か frozen)。
     */
    onPlayerDeath(player) {
      if (!this.judging()) return;
      const team = this.team;
      if (team.lives > 0) {
        team.lives--;
        player.respawn(player.x, player.y);
        this.deps.publish('PLAYER_RESPAWN', player);
        return;
      }
      player.spectate();
      this.deps.publish('PLAYER_SPECTATE', player);
      if (this.allSpectating()) {
        team.over = true;
        this.deps.publish('GAME_OVER');
      }
    }

    allSpectating() {
      const players = this.team.players;
      for (let n = 0; n < players.length; n++) {
        if (players[n].joined && !players[n].spectating) return false;
      }
      return true;
    }

    /**
     * スコアが変わったとき。10,000 の倍数を超えるたびに残機+1(上限中に超えた分は繰り越さない)。
     * 勝利・ゲームオーバーの後は増やさない。
     */
    onScoreChanged(player) {
      if (this.team.over) return;
      while (player.score >= player.nextExtraLifeAt) {
        player.nextExtraLifeAt += TEAM.EXTRA_LIFE_SCORE;
        if (this.team.lives < TEAM.MAX_LIVES) {
          this.team.lives++;
          this.deps.publish('EXTRA_LIFE', this.team.lives);
        }
      }
    }

    /** 誰かが出口に入ったとき(最終レベル以外)。他のプレイヤーは操作不可・無敵でその場で待機する */
    onPlayerExiting(player) {
      const players = this.team.players;
      for (let n = 0; n < players.length; n++) {
        const p = players[n];
        if (p !== player && p.joined && !p.spectating) p.frozen = true;
      }
    }

    /** 最終レベルをクリアしたとき。全員を待機にし、以後は死亡・復活・ゲームオーバーを判定しない */
    onWin() {
      this.team.over = true;
      const players = this.team.players;
      for (let n = 0; n < players.length; n++) {
        if (players[n].joined) players[n].frozen = true;
      }
    }

    /**
     * 毎フレーム(playing の間)。観戦者がいて残機があれば、スロット順に1人ずつ自動復活させる。
     * レベル移動中は行わない(次のレベルが始まってから)。
     */
    update() {
      if (!this.judging() || this.team.levelExiting) return;
      let spectator;
      while (this.team.lives > 0 && this.anyActive() && (spectator = this.firstSpectator())) {
        const pos = this.deps.spawnPosition(spectator);
        this.team.lives--;
        spectator.respawn(pos.x, pos.y);
        this.deps.publish('PLAYER_RESPAWN', spectator);
      }
    }

    firstSpectator() {
      const players = this.team.players;
      for (let n = 0; n < players.length; n++) {
        if (players[n].joined && players[n].spectating) return players[n];
      }
      return null;
    }

    anyActive() {
      const players = this.team.players;
      for (let n = 0; n < players.length; n++) {
        if (players[n].active()) return true;
      }
      return false;
    }
  }

  return TeamRules;
});
