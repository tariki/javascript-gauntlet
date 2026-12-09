Javascript Gauntlet
===================

[English](README.md) | 日本語

HTML5 で作られた、ガントレット風のゲームです。

 * [ゲームを遊ぶ](https://jakesgordon.com/games/gauntlet/)(原作。1人用)
 * [ブログ記事](https://jakesgordon.com/writing/javascript-gauntlet/)を読む(英語)
 * [ソースコード](https://github.com/jakesgordon/javascript-gauntlet)を見る(原作)

>> 注: このフォークでは、ローカルの複数人プレイ(1台の PC で最大4人)とオンライン協力プレイ(下記)を追加しています。
>> 変更点は [CHANGELOG.ja.md](CHANGELOG.ja.md) を見てください。

対応ブラウザ
============

 - 最新のデスクトップ版 Chrome / Firefox / Safari / Edge
   (原作は Chrome 24 以上・Firefox 18 以上・IE 9 以上に対応していました。このフォークでは古いブラウザを対象にしていません)

既知の問題
==========

 - タッチ操作・スマートフォンには対応していません
 - 遅い回線では、起動(とレベルの切り替え)に時間がかかることがあります

TODO
====

 * 仕上げ - スコアボードのフォントを良くする
 * 仕上げ - 扉に角を付ける(壁の形に合わせて、横向きと縦向きをうまく選ぶ)
 * 仕上げ - モンスターを少し重ねて上から描き、立体感を出す

開発
====

ゲームは 100% クライアント側の JavaScript と CSS で動きます。ブラウザに必要なものはすべて `src/client/` にあり、
このフォルダをどの Web サーバーで配信しても動きます。

    npm run dev

`npm run dev` は `src/client/` をポート 8000 で配信し、ブラウザにキャッシュさせません
(`python3 -m http.server 8000 --directory src/client` でも動きますが、ブラウザが古い JavaScript を使い続けることがあります)。

`src/client/` の次のファイルを変更したときは、ブラウザを再読み込みすればすぐに反映されます。

  - js/gauntlet.js
  - css/gauntlet.css
  - images/
  - sounds/
  - levels/

js/game/ と js/game/vendor/ の JavaScript を変更したときは、結合したファイルを作り直す必要があります。

    js/vendor.js        # サードパーティのライブラリを結合したもの(stats, sizzle, animator, audio-fx, state-machine の順)
    js/game.js          # 汎用のゲームエンジンを結合したもの(base, game, pubsub, dom, key, math の順)

結合したファイルは、上の順でソースを単純につなげたものです。
`npm run build:assets` で作り直します(古いままだと `npm test` が失敗します)。

マルチプレイ対応のドキュメント(要求・設計・アーキテクチャ)は `docs/` にあります。

オンライン協力プレイ(最大4人)は、`src/server/` の小さな WebSocket の中継サーバーを通して行います(Node.js 24 以上)。

    npm run relay        # ws://localhost:8787/ws(npm run relay:slow は往復の遅延を約150ms 増やします)

`npm run dev` と `npm run relay` の両方を起動したら、タイトル画面で **H** を押して部屋を作り
(参加する側は **J** を押して6文字の部屋コードを入力します)、招待URL(`?room=CODE`)を共有します。
ロビーでは矢印キーと ENTER でキャラクターを選びます。全員が選んだら、ホストが **S** で始めます。
ゲームはホストのブラウザで動き、ゲストには約100ms 遅れて表示されます。ゲームオーバー(または最後のレベルのクリア)の後は、
全員がロビーに戻ります。ゲームの途中からも参加でき、ESC を押すと部屋を抜ける前に確認します。
(開発用)localhost で開いたときだけ、URL に `?relay=ws://ホスト:ポート/ws` を付けると、そのページの接続先の中継サーバーを切り替えられます
(例: 別のポートで動かした中継サーバーを試すとき)。招待URLを使って第三者のサーバーへ接続させられないよう、localhost 以外で開いたときは無視します。
中継サーバーの既定の接続先(`src/client/js/coop/relay-url.js`)は `ws://localhost:8787/ws` です。これを変えていない間は、
別のホスト(LAN の IP アドレスなど)から開いたページは、そのホストの中継サーバーにつなぎます。
インターネットに公開する前に、本番の接続先へ書き換えてください。

ローカルネットワークで遊ぶ
==========================

家庭内や社内の同じネットワークにいる人どうしなら、1台の PC をサーバー役にしてオンライン協力プレイを遊べます。

サーバー役の PC で(この PC で直接 Node.js を動かしてください。devcontainer はポートをその PC の localhost にしか転送しないため、
他の PC からつながりません):

 1. [Node.js](https://nodejs.org/) 24 以上を入れ、このリポジトリを取得して、一度だけ `npm ci` を実行します。
 2. ターミナルでゲームのサーバーを起動します。他の PC から開く URL も含めて、開く URL が表示されます。

        npm run dev

        serving src/client on port 8000 (all network interfaces, no cache)
        open http://localhost:8000/ (this PC), http://192.168.1.10:8000/ (network)

    `(network)` の URL(この例では `http://192.168.1.10:8000`)を使います。複数並んだときは、他の人がつないでいる
    ネットワーク(Wi-Fi か有線)のものを選ぶか、OS で調べてください。
    - macOS: システム設定 > Wi-Fi(またはネットワーク)> 詳細、または `ipconfig getifaddr en0`
    - Windows: `ipconfig`(IPv4 アドレス)
    - Linux: `hostname -I`
 3. 別のターミナルで中継サーバーを起動し、その URL(末尾の `/` を除く)から開いたページの接続を許可します。

        ALLOWED_ORIGINS=http://192.168.1.10:8000 npm run relay

    中継サーバーは、接続先と、接続を許可するページ(オリジン)を表示します。

        relay server listening on port 8787 (all network interfaces)
        connect at ws://localhost:8787/ws (this PC), ws://192.168.1.10:8787/ws (network)
        pages allowed to connect (ALLOWED_ORIGINS): http://192.168.1.10:8000

    最後の行は、手順4でブラウザに入力するアドレスと完全に一致している必要があります(末尾に `/` を付けません)。
    Windows(PowerShell)では、先に変数を設定します: `$env:ALLOWED_ORIGINS="http://192.168.1.10:8000"; npm run relay`
    Node.js が外からの接続を受けてよいか OS に聞かれたら、プライベートネットワークで許可してください
    (他の PC からポート 8000 と 8787 に届くよう、ファイアウォールで許可する必要があります)。

すべての PC で(サーバー役の PC も):

 4. ブラウザで `http://192.168.1.10:8000/` を開きます。ホストも `localhost` ではなくこのアドレスで開いてください。
    `localhost` で開くと、招待URLが `localhost` を指してしまいます。
 5. ホストが **H** を押し、招待URL(または部屋コード)をチャットなどで他の人に送ります。
    localhost 以外の `http://` のアドレスでは、ブラウザがページからクリップボードへの書き込みを許さないため、
    **COPY INVITE URL** を押すと URL が選択された状態になり、`PRESS CTRL+C (CMD+C) TO COPY THE URL` と表示されます。Ctrl+C(Mac は Cmd+C)でコピーしてください。
 6. 他の人は招待URLを開き(または **J** を押して部屋コードを入力し)、キャラクターを選びます。ホストが **S** で始めます。

注意:

 - `http://` のアドレスでは、ブラウザによってゲームパッドが使えないことがあります。キーボードはいつでも使えます。
 - ホストのタブは前面に保ち、ウィンドウを隠さないでください。隠れている間は全員のゲームが止まります。
 - 部屋コードはパスワードではありません。同じネットワークでページを開ける人は、誰でも部屋に参加できます。
   社内のネットワークでは、サーバーを動かす前にネットワーク管理者の方針に従ってください。
 - 遊び終わったら、2つのサーバーを Ctrl+C で止めます。

クレジット
==========

音楽はすべて、このプロジェクトのためだけに [Lucky Lion Studios](http://luckylionstudios.com/) からロイヤリティフリーでライセンスを受けたものです。
このプロジェクトを自分の目的で再利用する場合は、ご自身で音楽のライセンスを取得してください。

効果音はすべて、このプロジェクトのためだけに [Premium Beat](http://www.premiumbeat.com/sfx) からロイヤリティフリーでライセンスを受けたものです。
このプロジェクトを自分の目的で再利用する場合は、ご自身で効果音のライセンスを取得してください。

背景のタイルセット(壁・床・扉)の提供元:

 - [Ricardo Chirino](ricardochirino.com)
 - [Open Game Art](http://opengameart.org/content/gauntlet-like-tiles)

キャラクターのスプライト(プレイヤー・モンスター・宝物など)は、ほぼ間違いなく昔の(S)NES のゲーム機から抜き出されたものです(原作者の記述)。

 - [Open Game Art](http://opengameart.org/forumtopic/request-for-tileset-spritesheet-similar-to-gauntlet-ii)

ライセンス
==========

[MIT](http://en.wikipedia.org/wiki/MIT_License) ライセンスです。英語の [README.md](README.md) が原文です。
