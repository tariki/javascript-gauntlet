# 設計書: ロビー

## アーキテクチャ概要

```
gauntlet.js(状態遷移・キー)
  ├─ Coop.LobbyView(lobby-view.js, DOM): 入力画面・ロビー・切断の表示とクリック
  ├─ Coop.HostSession(host-session.js): 部屋の作成、LobbyRoom で判定、lobby_state の配信
  │     └─ Coop.Lobby.LobbyRoom(lobby.js, 純粋): メンバー・キャラクター選択・開始条件
  ├─ Coop.GuestSession(guest-session.js): 参加、select_character、lobby_state の受信
  │     └─ Coop.RelayConnection(relay-connection.js): WebSocket・JSON・ping・切断判定
  └─ Coop.RELAY_URL(relay-url.js)
```

- `lobby.js` と `relay-connection.js` は Node.js でテストできる(WebSocket のコンストラクタとタイマーを注入する)
- `host-session.js` / `guest-session.js` も WebSocket を注入できるようにし、本物の中継サーバー(`tests/helpers/relay-client.js` の `startRelay`)と `ws` で統合テストする(カバレッジの集計からは引き続き除く。ゲーム同期の部分は段階3でブラウザ依存になるため)
- `lobby-view.js` と `relay-url.js` はブラウザ専用(テストしない)

## コンポーネント設計

### 1. `Coop.Lobby`(lobby.js、純粋)

- `CHARACTER_COUNT`(= `config.MAX_PLAYERS`)、スロット順は Warrior / Valkyrie / Wizard / Elf(`PLAYERS` と同じ)
- `MESSAGE`: クライアント側の文言(接続できない・接続が切れた・ホストが退出・期限切れ・選択済み・部屋コードの形式・開始は次の段階)
- `class LobbyRoom`(ホストが持つ正):
  - `constructor(hostName)`: ピア0 をメンバーに入れる
  - `addMember(index, name)` / `removeMember(index)`(選んでいたキャラクターは空く)
  - `select(index, slot)` → `{ ok: true }` / `{ ok: false, reason: 'taken' | 'invalid' }`。自分が選んでいるものを選び直すのは ok。別のものを選ぶと前のものは空く
  - `canStart()`: 全員が選んでいる
  - `toState(highScore)` → `{ started: false, members: [{index, name, slot}], highScore }`(index 順)
- `isLobbyState(data)`: ゲストが受け取る `lobby_state` の形の検査
- `view(state, myIndex, cursor)` → 画面の表示用データ(キャラクターごとの行: 名前・HOST・自分・カーソル、未選択の名前、START の可否と文言)
- `moveCursor(cursor, dir)`(0〜3 で回り込む)
- `inviteUrl(href, code)`: 今のページの URL から `relay` 以外のクエリを除き、`room=CODE` を付ける
- `roomFromSearch(search)`: `?room=` の値(大文字・前後空白除去。形式は検査しない = 入力画面でエラー表示)
- `codeError(value)`: 形式に合わなければ文言、合えば null

### 2. `Coop.RelayConnection`(relay-connection.js)

- `constructor({ url, WebSocket, now, setInterval, clearInterval, setTimeout, clearTimeout })`(既定はグローバル)
- `open()` → Promise(接続できなければ `{ code: 'CONNECTION_FAILED' }` で reject)
- `request(message, okType)` → Promise: 送信し、`okType` か `error` の最初の1件を待つ(10秒で `CONNECTION_FAILED`)。`error` は `{ code, message: ERROR_TEXT }` で reject
- `send(message)`、`on(type, handler)`(JSON の種別ごと)、`onClose(handler)`(想定外の切断で1回だけ `'connection_lost'`)
- 10秒ごとに `ping {t}`。最後の受信から30秒たったら切断扱い(`onClose('connection_lost')`)
- `close()`: 自分から閉じる(`onClose` は呼ばない)

### 3. `Coop.HostSession` / `Coop.GuestSession`

- Host: `createRoom(name)` → `{ code }`。`peer_joined` / `peer_left` / ゲストの `select_character` を `LobbyRoom` に反映し、`select_result` を本人へ、`lobby_state` を全ゲストへ送る。変化のたびに `onLobbyState(state)` を呼ぶ。`selectCharacter(slot)`(ホスト自身)、`canStart()`、`close()`(`leave_room` → 切断)。`room_closed {idle}` / 接続断 → `onClosed(reason)`
- Guest: `joinRoom(code, name)` → `{ code, index }`。`relay`(from 0 のみ)の `lobby_state` → `onLobbyState`、`select_result` → `onSelectResult`。`room_closed` → `onClosed(reason)`、接続断 → `onClosed('connection_lost')`。`selectCharacter(slot)`、`leave()`
- ゲストからの不正な data(種別が違う・slot が整数でない)は無視する

### 4. `Coop.LobbyView`(lobby-view.js、DOM)

- `#lobby` 要素(index.html に追加)の中身を作り替える。表示名は `textContent`
- `showForm({ mode: 'host'|'join', code, name, error, busy })`、`formValues()`、`showLobby(view, code, url)`、`showMessage(text)`、`flash(text)`(ロビー内の一時的な文言)、`copied()`
- ボタンのクリックは、コンストラクタで受け取ったコールバック(submit / back / select / confirm / copy / start / leave / ok)に渡す

### 5. gauntlet.js(ES5)

- 状態遷移の追加(functional-design の表を変更: `host` は `menu` → `joining` に変え、入力画面で名前を入れてから部屋を作る)

| イベント | from | to |
|---|---|---|
| `host` / `join` | `menu` | `joining` |
| `joined` | `joining` | `lobby` |
| `cancel` | `joining` / `lobby` | `menu` |
| `disconnect` | `*` | `disconnected` |
| `dismiss` | `disconnected` | `menu` |

- キー: menu の H / J、joining の RETURN(送信)・ESC(戻る)、lobby の ← → / RETURN / ESC / S(ホスト)、disconnected の RETURN / ESC / SPACE(OK)
- 送信中の二重送信を防ぐ(`busy`)。応答が来たときに状態が `joining` でなければ(ESC で戻った)、セッションを閉じて捨てる
- 失敗は入力画面に表示して留まる(コードを直して再送できる。BACK / ESC でメニューへ)
- `?room=CODE` があれば `onready` の末尾で `join(code)`
- セッションとビューは初回使用時に作る(`Coop.*` を遅延参照。vm のテストで差し替えられる)
- メニューの案内: `#online` に「PRESS H TO HOST / J TO JOIN AN ONLINE GAME」(CSS で menu のときだけ表示)

## データフロー

1. ホスト: H → joining(host) → 送信 → `RelayConnection.open` → `create_room` → `room_created` → `joined` → lobby(`LobbyRoom` の状態を表示)
2. ゲスト: J / `?room=` → joining(join) → `join_room` → `room_joined` → `joined` → lobby(ホストの `lobby_state` を待つ間は「LOADING...」)
3. 選択: ゲスト Enter → `select_character` → ホストが判定 → `select_result`(本人)+ `lobby_state`(全員)

## テスト戦略

- ユニット: `tests/unit/coop/lobby.test.js`、`tests/unit/coop/relay-connection.test.js`(偽の WebSocket と偽のタイマー)
- 統合: `tests/integration/lobby.test.js`(本物の中継サーバー + HostSession / GuestSession。作成・参加・選択の競合・退出・満員・期限切れ・ホスト退出)
- vm: `tests/integration/gauntlet.test.js` に、偽の LobbyView / Session で H・J・ESC・切断・`?room=`・ローカル開始が変わらないことを追加
- 手動: 2つのタブで作成・参加・選択・退出

## ドキュメントの更新

- functional-design: 状態遷移(`host` → joining、失敗は入力画面に表示)、HostSession / GuestSession のインターフェース(ロビーの判定をセッションが持つ)、Lobby の構成、RelayConnection
- repository-structure: `lobby.js` / `relay-connection.js` の行・公開名・読み込み順
- architecture: カバレッジの除外(変更なし)、vm ハーネス
- PRD F7: 段階2で満たすものにチェック(開始・途中参加は段階3)
