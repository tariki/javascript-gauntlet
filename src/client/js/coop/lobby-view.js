/**
 * Coop.LobbyView: 部屋の作成・参加の入力画面、ロビー、切断の表示(docs/functional-design.md の UI設計)。
 * #lobby の中身を作り替える。表示名は必ず textContent で表示する。ボタンのクリックはコールバックに渡す
 * (キー操作は gauntlet.js の cfg.keys)。ブラウザ専用(テストしない)。
 */
(function(root) {
  'use strict';

  class LobbyView {
    /**
     * @param {HTMLElement} container - #lobby
     * @param {{ submit, back, select(slot), copy, start, leave, ok }} callbacks
     * @param {{ COPIED_MS: number }} ui - Coop.config.UI
     * @param {string[]} characters - キャラクターの表示名(スロット順。Coop.Lobby.CHARACTERS)
     */
    constructor(container, callbacks, ui, characters) {
      this.container = container;
      this.characters = characters;
      this.callbacks = callbacks;
      this.ui = ui;
      this.inputs = null;
      this.lobbyModel = null;
      this.flashText = null;
      this.flashTimer = null;
      this.composing = false;   // IME の変換中(true)・確定直後の keyup 待ち('ending')
    }

    /**
     * 入力画面。
     * @param {{ mode: 'host'|'join', code: string, name: string, error: string|null }} form
     */
    showForm(form) {
      this.reset();
      const panel = this.panel(form.mode === 'host' ? 'HOST AN ONLINE GAME' : 'JOIN AN ONLINE GAME');
      this.inputs = {};
      if (form.mode === 'join') {
        this.inputs.code = this.field(panel, 'ROOM CODE', form.code, { maxLength: 6, autocapitalize: 'characters', className: 'code' });
        this.inputs.code.addEventListener('input', () => {
          const pos = this.inputs.code.selectionStart;
          this.inputs.code.value = this.inputs.code.value.toUpperCase();
          this.inputs.code.setSelectionRange(pos, pos);
        });
      }
      this.inputs.name = this.field(panel, 'NAME', form.name, { maxLength: 40, placeholder: 'up to 12 characters (the rest is cut)' });
      this.formError = this.line(panel, 'error', form.error || '');
      const buttons = this.line(panel, 'buttons');
      this.formButtons = [
        this.button(buttons, form.mode === 'host' ? 'HOST' : 'JOIN', 'primary', this.callbacks.submit),
        this.button(buttons, 'BACK', '', this.callbacks.back),
      ];
      this.line(panel, 'hint', 'ENTER: OK / ESC: BACK');
      const first = this.inputs.code && !this.inputs.code.value ? this.inputs.code : this.inputs.name;
      first.focus();
      first.select();
    }

    /** @returns {{ code: string, name: string }} 入力画面の値 */
    formValues() {
      return {
        code: this.inputs && this.inputs.code ? this.inputs.code.value : '',
        name: this.inputs ? this.inputs.name.value : '',
      };
    }

    /** 入力画面の送信中(ボタンを無効にし CONNECTING... を表示)・エラーの表示 */
    setFormState(busy, error) {
      if (!this.inputs) return;
      for (const b of this.formButtons) b.disabled = busy && b.classList.contains('primary');
      this.formError.textContent = busy ? 'CONNECTING...' : (error || '');
      this.formError.className = busy ? 'busy' : 'error';
      if (!busy && error) (this.inputs.code || this.inputs.name).focus();
    }

    /**
     * ロビー。
     * @param {{ code: string, url: string, view: object }} model - view は Coop.Lobby.view の戻り値
     */
    showLobby(model) {
      const keepFlash = this.lobbyModel !== null;
      this.reset(keepFlash);
      this.lobbyModel = model;
      const view = model.view;
      const panel = this.panel('ROOM: ' + model.code);
      const invite = this.line(panel, 'invite');
      this.button(invite, 'COPY INVITE URL', '', this.callbacks.copy);
      const url = document.createElement('input');
      url.readOnly = true;
      url.value = model.url;
      url.className = 'url';
      url.addEventListener('focus', () => url.select());
      invite.appendChild(url);

      if (view.loading) {
        this.line(panel, 'status', view.status);
      } else {
        const list = this.line(panel, 'members');
        for (const row of view.rows) {
          const item = document.createElement('div');
          item.className = 'member ' + this.characters[row.slot].toLowerCase() +
            (row.isCursor ? ' cursor' : '') + (row.taken ? ' taken' : '') + (row.isMine ? ' mine' : '');
          item.addEventListener('click', () => this.callbacks.select(row.slot));
          this.span(item, 'character', this.characters[row.slot]);
          this.span(item, 'name', row.name === null ? '---' : row.name + (row.isHost ? ' (HOST)' : '') + (row.isMine ? ' (YOU)' : ''));
          list.appendChild(item);
        }
        if (view.unselected.length)
          this.line(panel, 'unselected', 'NOT SELECTED: ' + view.unselected.join(', '));
        this.line(panel, 'hint', '← → SELECT / ENTER CONFIRM / ESC ' + (view.isHost ? 'CLOSE ROOM' : 'LEAVE'));
        const status = this.line(panel, 'status', view.status);
        if (view.isHost) {
          const start = this.button(status, 'START', 'primary', this.callbacks.start);
          start.disabled = !view.canStart;
        }
      }
      this.flashLine = this.line(panel, 'flash', this.flashText || '');
      const buttons = this.line(panel, 'buttons');
      this.button(buttons, view.isHost ? 'CLOSE ROOM' : 'LEAVE', '', this.callbacks.leave);
    }

    /** ロビーに一時的な文言を出す(COPIED! や選択の失敗など) */
    flash(text, ms) {
      clearTimeout(this.flashTimer);
      this.flashText = text;
      if (this.flashLine) this.flashLine.textContent = text;
      this.flashTimer = setTimeout(() => {
        this.flashText = null;
        if (this.flashLine) this.flashLine.textContent = '';
      }, ms || this.ui.COPIED_MS);
    }

    /** @returns {Promise<void>} 招待URLをクリップボードへ(使えなければ URL の欄を選択し、コピーを促す) */
    copy(text) {
      const fallback = () => {
        const url = this.container.querySelector('input.url');
        if (url) { url.focus(); url.select(); }
        return Promise.reject(new Error('clipboard unavailable'));
      };
      if (!navigator.clipboard || !navigator.clipboard.writeText) return fallback();
      return navigator.clipboard.writeText(text).catch(fallback);
    }

    /** 切断などの表示と OK ボタン */
    showMessage(text) {
      this.reset();
      const panel = this.panel('');
      this.line(panel, 'message', text);
      const buttons = this.line(panel, 'buttons');
      this.button(buttons, 'OK', 'primary', this.callbacks.ok).focus();
    }

    /** 表示を消す */
    clear() {
      this.reset();
    }

    reset(keepFlash) {
      if (!keepFlash) {
        clearTimeout(this.flashTimer);
        this.flashText = null;
        this.lobbyModel = null;
      }
      this.inputs = null;
      this.flashLine = null;
      while (this.container.firstChild) this.container.removeChild(this.container.firstChild);
    }

    panel(title) {
      const panel = document.createElement('div');
      panel.className = 'panel';
      if (title) this.line(panel, 'title', title);
      this.container.appendChild(panel);
      return panel;
    }

    line(parent, className, text) {
      const div = document.createElement('div');
      div.className = className;
      if (text) div.textContent = text;
      parent.appendChild(div);
      return div;
    }

    span(parent, className, text) {
      const span = document.createElement('span');
      span.className = className;
      span.textContent = text;
      parent.appendChild(span);
      return span;
    }

    field(parent, label, value, attrs) {
      const row = this.line(parent, 'field');
      const lab = document.createElement('label');
      lab.textContent = label;
      const input = document.createElement('input');
      input.type = 'text';
      input.value = value || '';
      input.spellcheck = false;
      input.autocomplete = 'off';
      Object.assign(input, attrs);
      // IME の変換の確定・取り消しの Enter / ESC を、送信・戻るにしない(gauntlet.js のキー処理は document で受ける)
      input.addEventListener('compositionstart', () => { this.composing = true; });
      input.addEventListener('compositionend', () => { this.composing = 'ending'; });
      input.addEventListener('keydown', (ev) => { if (this.composing || ev.isComposing || ev.keyCode === 229) ev.stopPropagation(); });
      input.addEventListener('keyup', (ev) => {
        if (!this.composing) return;
        ev.stopPropagation();
        if (this.composing === 'ending') this.composing = false;
      });
      lab.appendChild(input);
      row.appendChild(lab);
      return input;
    }

    button(parent, text, className, onclick) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = className;
      button.textContent = text;
      button.addEventListener('click', (ev) => {
        ev.preventDefault();
        button.blur();   // (フォーカスが残ると、次の Enter でもう一度押される)
        onclick();
      });
      parent.appendChild(button);
      return button;
    }
  }

  (root.Coop = root.Coop || {}).LobbyView = LobbyView;
})(this);
