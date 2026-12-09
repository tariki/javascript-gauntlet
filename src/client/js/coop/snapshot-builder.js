/**
 * Coop.SnapshotBuilder: ホストのゲーム状態から SNAPSHOT を作る(docs/architecture.md の SNAPSHOT)。
 * 事前に確保した 16KB のバッファに直接書き、送るたびに新しいバッファを作らない。
 * 先頭1バイトは中継サーバーへの宛先(全ゲスト)で、そのまま WebSocket で送れる。
 *
 * エンティティの読み方は gauntlet.js の Render.entities と同じ:
 *   sx = type.sx + frame、sy = type.sy、x = x + dx、y = y + dy、w = TILE + dw、h = TILE + dh
 * - 動くエンティティ(monster / weapon): active で、描画で onrender が false を返さず(entity.rendered)、
 *   ビューポート + 1タイルの範囲にあるもの
 * - 動かないエンティティ(door / treasure / generator / exit): 前回送った値と比べて変わったものだけ。宝は frame 0 の sx で比べる
 *   (アニメーションはゲストが tick から計算する)
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./protocol.js'));
  else
    (root.Coop = root.Coop || {}).SnapshotBuilder = factory(root.Coop.Protocol);
})(this, function(Protocol) {
  'use strict';

  const { SNAPSHOT, PLAYER_FLAG } = Protocol;
  const FRAME_OFFSET = 1;   // 先頭1バイトは宛先

  function isMoving(e) { return Boolean(e.monster || e.weapon); }
  function isStatic(e) { return Boolean(e.door || e.treasure || e.generator || e.exit); }

  /** 動かないエンティティの今の見た目(out に書く) */
  function staticLook(e, tile, out) {
    out.active = Boolean(e.active);
    out.sx = e.type.sx + (e.treasure ? 0 : (e.frame || 0));
    out.sy = e.type.sy;
    out.x = e.x + (e.dx || 0);
    out.y = e.y + (e.dy || 0);
    out.w = tile + (e.dw || 0);
    out.h = tile + (e.dh || 0);
    return out;
  }

  function sameLook(a, b) {
    return a.active === b.active && a.sx === b.sx && a.sy === b.sy && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  }

  class SnapshotBuilder {
    /** @param {{ warn?: function(string): void }} [options] - warn: 動くエンティティが上限を超えたとき */
    constructor(options) {
      this.options = options || {};
      this.buffer = new ArrayBuffer(SNAPSHOT.BUFFER_BYTES + FRAME_OFFSET);
      this.bytes = new Uint8Array(this.buffer);
      this.view = new DataView(this.buffer, FRAME_OFFSET);
      this.sent = [];          // 動かないエンティティの、前回送った見た目(id で引く)
      this.look = {};          // 比較用の作業領域
      this.selected = [];      // 上限を超えたときに選んだ id(作業領域)
      this.player = {};        // プレイヤーの書き込み用の作業領域
      this.entity = {};        // エンティティの書き込み用の作業領域
    }

    /**
     * レベル開始時: 動かないエンティティの全件(level_load で送る)を返し、前回値の表を作り直す。
     * @returns {Array<{ id, sx, sy, x, y, w, h, anim? }>}
     */
    levelStatics(entities, tile) {
      this.sent.length = 0;
      return this.staticList(entities, tile, this.sent);
    }

    /**
     * ゲーム中の途中参加: 動かないエンティティの今の状態の全件を返す。前回値の表は変えない
     * (まだ送っていない変化を、参加中のゲストに次のスナップショットで送るため)。
     * @returns {Array<{ id, sx, sy, x, y, w, h, anim? }>}
     */
    currentStatics(entities, tile) {
      return this.staticList(entities, tile, null);
    }

    /** @param {Array<object>|null} record - 見た目を id で記録する表(null なら記録しない) */
    staticList(entities, tile, record) {
      const list = [];
      for (let id = 0; id < entities.length; id++) {
        const e = entities[id];
        if (!isStatic(e)) continue;
        const look = staticLook(e, tile, {});
        if (record) record[id] = look;
        if (!look.active) continue;
        const item = { id, sx: look.sx, sy: look.sy, x: look.x, y: look.y, w: look.w, h: look.h };
        if (e.treasure && e.type.frames > 1) item.anim = { frames: e.type.frames, fpf: e.type.fpf };
        list.push(item);
      }
      return list;
    }

    /**
     * @param {{ tick: number, nlevel: number, viewport: { x, y, w, h }, lives: number, players: object[], entities: object[],
     *           tile: number, ackSeq: function(object): number, cues: object[] }} source
     * @returns {Uint8Array} 宛先1バイト + SNAPSHOT(this.buffer の先頭からの view。次の build で上書きされる)
     */
    build(source) {
      const view = this.view;
      let o = SNAPSHOT.HEADER;
      let players = 0;
      for (const p of source.players) {
        if (!p.joined) continue;
        this.writePlayer(view, o, p, source);
        o += SNAPSHOT.PLAYER;
        players++;
      }
      const entities = this.writeMoving(view, o, source);
      o += entities * SNAPSHOT.ENTITY;
      const statics = this.writeStatics(view, o, source);
      o += statics * SNAPSHOT.STATIC;
      let cues = 0;
      for (const cue of source.cues) {
        if (cues >= SNAPSHOT.MAX_CUES) break;
        const next = Protocol.writeCue(view, o, cue);
        if (next !== o) cues++;
        o = next;
      }
      Protocol.writeHeader(view, {
        tick: source.tick, nlevel: source.nlevel, viewport: source.viewport, lives: source.lives,
        playerCount: players, entityCount: entities, staticCount: statics, cueCount: cues,
      });
      this.bytes[0] = Protocol.PEER.BROADCAST;
      return new Uint8Array(this.buffer, 0, FRAME_OFFSET + o);
    }

    writePlayer(view, o, p, source) {
      const out = this.player;
      out.slot = p.slot;
      out.x = p.x || 0;
      out.y = p.y || 0;
      out.frame = p.frame || 0;
      out.health = p.health;
      out.score = p.score;
      out.keys = p.keys;
      out.potions = p.potions;
      out.flags = PLAYER_FLAG.JOINED |
        (p.dead ? PLAYER_FLAG.DEAD : 0) | (p.spectating ? PLAYER_FLAG.SPECTATING : 0) |
        (p.exiting ? PLAYER_FLAG.EXITING : 0) | (p.invulnerableFrames ? PLAYER_FLAG.INVULNERABLE : 0) |
        (p.frozen ? PLAYER_FLAG.FROZEN : 0);
      out.hurting = p.hurting || 0;
      out.healing = p.healing || 0;
      out.exitCount = p.exiting ? p.exiting.count : 0;
      out.exitMax = p.exiting ? p.exiting.max : 0;
      out.exitDx = p.exiting ? p.exiting.dx : 0;
      out.exitDy = p.exiting ? p.exiting.dy : 0;
      out.ackSeq = source.ackSeq ? source.ackSeq(p) : 0;
      Protocol.writePlayer(view, o, out);
    }

    /** @returns {boolean} 動くエンティティとして送る対象か */
    visibleMoving(e, source) {
      if (!e.active || !isMoving(e) || e.rendered === false) return false;
      const t = source.tile;
      const vp = source.viewport;
      return e.x + t > vp.x - t && e.x < vp.x + vp.w + t && e.y + t > vp.y - t && e.y < vp.y + vp.h + t;
    }

    /** @returns {number} 書いた件数(id 昇順。上限を超えたら武器 → モンスターの順に選ぶ) */
    writeMoving(view, start, source) {
      const list = source.entities;
      let count = 0;
      for (let id = 0; id < list.length; id++) {
        if (this.visibleMoving(list[id], source)) count++;
      }
      let selected = null;
      if (count > SNAPSHOT.MAX_ENTITIES) {   // (想定外に対する安全弁: 武器 → モンスターの順に、それぞれ id 順で選ぶ)
        if (this.options.warn) this.options.warn(`snapshot: ${count} moving entities, sending ${SNAPSHOT.MAX_ENTITIES}`);
        selected = this.selected;
        selected.length = list.length;
        selected.fill(false);
        let chosen = 0;
        for (const weapons of [true, false]) {
          for (let id = 0; id < list.length && chosen < SNAPSHOT.MAX_ENTITIES; id++) {
            const e = list[id];
            if (Boolean(e.weapon) === weapons && this.visibleMoving(e, source)) {
              selected[id] = true;
              chosen++;
            }
          }
        }
      }
      let written = 0;
      let o = start;
      const out = this.entity;
      let budget = SNAPSHOT.MAX_ENTITIES;
      for (let id = 0; id < list.length && budget > 0; id++) {
        const e = list[id];
        if (!this.visibleMoving(e, source)) continue;
        if (selected && selected[id] !== true) continue;
        out.id = id;
        out.gen = e.gen || 0;
        out.sx = e.type.sx + (e.frame || 0);
        out.sy = e.type.sy;
        out.x = e.x + (e.dx || 0);
        out.y = e.y + (e.dy || 0);
        out.w = source.tile + (e.dw || 0);
        out.h = source.tile + (e.dh || 0);
        Protocol.writeEntity(view, o, out);
        o += SNAPSHOT.ENTITY;
        written++;
        budget--;
      }
      return written;
    }

    /** @returns {number} 書いた変化の件数(上限を超えた分は前回値を更新せず、次回に送る) */
    writeStatics(view, start, source) {
      const list = source.entities;
      let written = 0;
      let o = start;
      for (let id = 0; id < list.length && written < SNAPSHOT.MAX_STATIC_CHANGES; id++) {
        const e = list[id];
        if (!isStatic(e)) continue;
        const look = staticLook(e, source.tile, this.look);
        const sent = this.sent[id];
        if (sent && sameLook(sent, look)) continue;
        if (!sent && !look.active) continue;
        Protocol.writeStatic(view, o, { id, removed: !look.active, sx: look.sx, sy: look.sy, x: look.x, y: look.y, w: look.w, h: look.h });
        this.sent[id] = Object.assign(sent || {}, look);
        o += SNAPSHOT.STATIC;
        written++;
      }
      return written;
    }
  }

  return SnapshotBuilder;
});
