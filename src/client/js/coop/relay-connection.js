/**
 * Coop.RelayConnection: 中継サーバーとの WebSocket 接続(JSON とバイナリの送受信・ping・切断の判定)。
 * WebSocket のコンストラクタとタイマーは注入できる(既定はグローバル)。Node.js では `ws` や偽物を渡してテストする。
 * docs/architecture.md の「死活確認」: 10秒ごとに ping、最後の受信から30秒で「接続が切れました」。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./config.js'), require('./protocol.js'));
  else
    (root.Coop = root.Coop || {}).RelayConnection = factory(root.Coop.config, root.Coop.Protocol);
})(this, function(config, Protocol) {
  'use strict';

  const OPEN = 1;   // WebSocket.OPEN

  /** 接続できない・応答がないときのエラー(Protocol.ERROR にないクライアント側のコード) */
  const CONNECTION_FAILED = 'CONNECTION_FAILED';

  /** @returns {Error} code を持つエラー */
  function failure(code, message) {
    const err = new Error(message || code);
    err.code = code;
    return err;
  }

  class RelayConnection {
    /**
     * @param {{ url: string, WebSocket?: Function, now?: Function, setInterval?: Function, clearInterval?: Function,
     *           setTimeout?: Function, clearTimeout?: Function, timing?: object }} options
     *   timing: config.NET の値の上書き(テスト用)
     */
    constructor(options) {
      this.url = options.url;
      this.WebSocket = options.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
      this.now = options.now || Date.now;
      this.timers = {
        setInterval: options.setInterval || ((fn, ms) => setInterval(fn, ms)),
        clearInterval: options.clearInterval || ((id) => clearInterval(id)),
        setTimeout: options.setTimeout || ((fn, ms) => setTimeout(fn, ms)),
        clearTimeout: options.clearTimeout || ((id) => clearTimeout(id)),
      };
      this.timing = Object.assign({}, config.NET, options.timing);
      this.handlers = new Map();
      this.closeHandler = null;
      this.binaryHandler = null;
      this.ws = null;
      this.lastReceived = 0;
      this.unansweredSince = null;   // 最後の受信より後に、最初に ping を送った時刻(応答があれば null)
      this.pending = new Set();      // 応答待ちの request を CONNECTION_FAILED で終わらせる関数
      this.ticker = null;
      this.finished = false;   // close() したか、切断を通知した
    }

    /** @returns {Promise<void>} 接続できたら解決。できなければ code = CONNECTION_FAILED で reject */
    open() {
      return new Promise((resolve, reject) => {
        let settled = false;
        const settle = (err) => {
          if (settled) return;
          settled = true;
          this.timers.clearTimeout(timer);
          if (err) {
            this.shutdown();
            reject(err);
          } else {
            resolve();
          }
        };
        const timer = this.timers.setTimeout(() => settle(failure(CONNECTION_FAILED)), this.timing.REQUEST_TIMEOUT_MS);
        let ws;
        try {
          ws = new this.WebSocket(this.url);
        // eslint-disable-next-line no-unused-vars
        } catch (err) {
          settle(failure(CONNECTION_FAILED));   // (URL の形式の誤りなど)
          return;
        }
        this.ws = ws;
        ws.binaryType = 'arraybuffer';
        ws.onopen = () => {
          if (this.finished) return settle(failure(CONNECTION_FAILED));
          this.lastReceived = this.now();
          this.ticker = this.timers.setInterval(() => this.tick(), this.timing.PING_INTERVAL_MS);
          settle();
        };
        ws.onmessage = (event) => this.receive(event.data);
        ws.onerror = () => {};   // (続けて onclose が来る)
        ws.onclose = () => {
          if (!settled) return settle(failure(CONNECTION_FAILED));
          this.lost();
        };
      });
    }

    /** JSON の種別ごとの受信処理を登録する(同じ種別は上書き) */
    on(type, handler) {
      this.handlers.set(type, handler);
    }

    /** 想定外の切断(close() 以外)のときに1回だけ呼ぶ処理を登録する */
    onClose(handler) {
      this.closeHandler = handler;
    }

    /**
     * バイナリフレームの受信処理を登録する。handler(from, bytes): from は先頭1バイト(送信元のピア番号)、
     * bytes はフレーム全体の Uint8Array(ペイロードは bytes[1] から)
     */
    onBinary(handler) {
      this.binaryHandler = handler;
    }

    /** @returns {boolean} 送れた(bytes は先頭1バイトが宛先のフレーム全体) */
    sendBinary(bytes) {
      if (this.finished || !this.ws || this.ws.readyState !== OPEN) return false;
      this.ws.send(bytes);
      return true;
    }

    /** @returns {number} 送信待ちのバイト数(閉じていれば 0) */
    bufferedAmount() {
      return (this.ws && !this.finished) ? (this.ws.bufferedAmount || 0) : 0;
    }

    /** @returns {boolean} 送れた */
    send(message) {
      if (this.finished || !this.ws || this.ws.readyState !== OPEN) return false;
      this.ws.send(JSON.stringify(message));
      return true;
    }

    /**
     * message を送り、okType か error の最初の1件を待つ。
     * @returns {Promise<object>} okType のメッセージ。error なら code と表示文言(message)を持つエラーで reject
     */
    request(message, okType) {
      return new Promise((resolve, reject) => {
        const done = (fn, value) => {
          this.timers.clearTimeout(timer);
          this.pending.delete(cancel);
          this.handlers.delete(okType);
          this.handlers.delete('error');
          fn(value);
        };
        const cancel = () => done(reject, failure(CONNECTION_FAILED));   // (応答の前に切れたら、時間切れを待たずに失敗)
        this.pending.add(cancel);
        const timer = this.timers.setTimeout(() => done(reject, failure(CONNECTION_FAILED)), this.timing.REQUEST_TIMEOUT_MS);
        this.on(okType, (msg) => done(resolve, msg));
        this.on('error', (msg) => done(reject, failure(msg.code, Protocol.ERROR_TEXT[msg.code])));
        if (!this.send(message)) done(reject, failure(CONNECTION_FAILED));
      });
    }

    /** 自分から閉じる(closeHandler は呼ばない) */
    close() {
      this.shutdown();
    }

    receive(data) {
      if (this.finished) return;
      this.lastReceived = this.now();
      this.unansweredSince = null;
      if (typeof data !== 'string') return this.receiveBinary(data);
      let message;
      try {
        message = JSON.parse(data);
      // eslint-disable-next-line no-unused-vars
      } catch (err) {
        return;
      }
      if (!message || typeof message.type !== 'string') return;
      const handler = this.handlers.get(message.type);
      if (handler) handler(message);
    }

    receiveBinary(data) {
      let bytes = null;
      if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
      else if (ArrayBuffer.isView(data)) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);   // (Node.js の Buffer)
      if (!bytes || bytes.length < 2 || !this.binaryHandler) return;
      this.binaryHandler(bytes[0], bytes);
    }

    /**
     * ping の送信と、受信が途絶えたかの判定(タイマーから)。
     * 背面のタブではタイマーが間引かれ(1分に1回など)、その間は ping も送られず pong も来ない。
     * そのため「最後の受信から30秒」に加えて「応答のない ping を送ってから ping の間隔以上たった」ときだけ切断扱いにする
     * (間引かれた後の最初の tick では、まず ping を送って応答を待つ)。
     */
    tick() {
      const t = this.now();
      if (this.unansweredSince !== null && t - this.unansweredSince >= this.timing.PING_INTERVAL_MS &&
          t - this.lastReceived >= this.timing.RECEIVE_TIMEOUT_MS)
        return this.lost();
      if (this.unansweredSince === null) this.unansweredSince = t;
      this.send({ type: 'ping', t });
    }

    lost() {
      if (this.finished) return;
      this.shutdown();
      if (this.closeHandler) this.closeHandler('connection_lost');
    }

    shutdown() {
      if (this.finished) return;
      this.finished = true;
      if (this.ticker !== null) this.timers.clearInterval(this.ticker);
      this.ticker = null;
      for (const cancel of [...this.pending]) cancel();
      if (this.ws) {
        this.ws.onclose = null;
        this.ws.onmessage = null;
        try {
          this.ws.close();
        // eslint-disable-next-line no-unused-vars
        } catch (err) {
          // (すでに閉じている)
        }
      }
    }
  }

  RelayConnection.CONNECTION_FAILED = CONNECTION_FAILED;
  return RelayConnection;
});
