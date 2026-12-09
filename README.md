Javascript Gauntlet
===================

English | [日本語](README.ja.md)

An HTML5 Gauntlet-style Game

 * [play the game](https://jakesgordon.com/games/gauntlet/) (the original, single player)
 * read a [blog article](https://jakesgordon.com/writing/javascript-gauntlet/)
 * view the [source](https://github.com/jakesgordon/javascript-gauntlet) (the original)

>> NOTE: this fork adds local multiplayer (up to 4 players on one PC) and online co-op (see below).
>> See [CHANGELOG.md](CHANGELOG.md) for the changes.

SUPPORTED BROWSERS
==================

 - The latest desktop versions of Chrome, Firefox, Safari and Edge
   (the original game supported Chrome 24+, Firefox 18+ and IE 9+; this fork no longer targets old browsers)

KNOWN ISSUES
============

 - No support for touch/mobile devices
 - Startup (and level transition) can be slow over a slow network connection (duh)

TODO
====

 * POLISH - better scoreboard fonts
 * POLISH - let doors have corners (and choose more wisely between horz/vert when up against odd walls)
 * POLISH - render monsters top down with slight overlap  for pseudo-3d

DEVELOPMENT
===========

The game is 100% client side javascript and css. Everything the browser needs lives in `src/client/`,
and it should run when that directory is served up by any web server:

    npm run dev

`npm run dev` serves `src/client/` on port 8000 and tells the browser not to cache anything
(`python3 -m http.server 8000 --directory src/client` also works, but the browser may keep using old javascript files).

Any changes to the following files (under `src/client/`) will be reflected immediately on refresh of the browser

  - js/gauntlet.js
  - css/gauntlet.css
  - images/
  - sounds/
  - levels/

However, if you modify the js/game/ or js/game/vendor/ javascript files, the unified versions need to be regenerated:

    js/vendor.js        # the unified 3rd party vendor scripts (stats, sizzle, animator, audio-fx, state-machine - in that order)
    js/game.js          # the unified general purpose game engine (base, game, pubsub, dom, key, math - in that order)

The unified files are a plain concatenation of the source files in the order shown above.
Regenerate them with `npm run build:assets` (`npm test` fails if they are out of date).

Project documents (requirements, design, architecture) for the multiplayer work are in `docs/`.

Online co-op (up to 4 players) goes through a small WebSocket relay server in `src/server/` (Node.js 24 or later):

    npm run relay        # ws://localhost:8787/ws (npm run relay:slow adds ~150ms of round trip latency)

With both `npm run dev` and `npm run relay` running, press **H** on the title screen to host a room
(or **J** to join one with its 6 character room code), then share the invite URL (`?room=CODE`).
In the lobby, pick a character with the arrow keys and ENTER; once everybody has picked one, the host presses **S** to start.
The host's browser runs the game and the guests see it about 100ms later. After a game over (or the final level)
everybody goes back to the lobby. Players can also join a game in progress, and ESC asks before leaving the room.
(For development) Only when the page is opened from localhost, adding `?relay=ws://host:port/ws` to the URL switches
the relay server for that page (for example, to try a relay server running on another port).
It is ignored on any other host, so an invite URL cannot make players connect to a third party's server.
The default relay URL (`src/client/js/coop/relay-url.js`) is `ws://localhost:8787/ws`; while it is left as is,
a page opened from another host (such as a LAN IP address) connects to the relay server on that same host.
Change it before serving the game from the internet.

PLAYING ON A LOCAL NETWORK
==========================

Everybody on the same home or office network can play online co-op with one PC acting as the server.

On the server PC (run Node.js directly on it: a devcontainer only forwards its ports to that PC's own localhost,
so other PCs cannot reach it):

 1. Install [Node.js](https://nodejs.org/) 24 or later, get this repository and run `npm ci` once.
 2. Start the game server in a terminal. It prints the URLs to open, including the one for the other PCs:

        npm run dev

        serving src/client on port 8000 (all network interfaces, no cache)
        open http://localhost:8000/ (this PC), http://192.168.1.10:8000/ (network)

    Use the `(network)` URL, `http://192.168.1.10:8000` in this example. If it lists several, pick the one on the network
    the others use (Wi-Fi or wired), or look it up in the OS:
    - macOS: System Settings > Wi-Fi (or Network) > Details, or `ipconfig getifaddr en0`
    - Windows: `ipconfig` (IPv4 Address)
    - Linux: `hostname -I`
 3. Start the relay server in another terminal, allowing pages opened from that URL (without the trailing `/`):

        ALLOWED_ORIGINS=http://192.168.1.10:8000 npm run relay

    The relay server prints where it can be reached and which pages may connect to it:

        relay server listening on port 8787 (all network interfaces)
        connect at ws://localhost:8787/ws (this PC), ws://192.168.1.10:8787/ws (network)
        pages allowed to connect (ALLOWED_ORIGINS): http://192.168.1.10:8000

    The last line must show exactly the address you open in the browser (step 4), without a trailing `/`.
    On Windows (PowerShell), set the variable first: `$env:ALLOWED_ORIGINS="http://192.168.1.10:8000"; npm run relay`.
    If the OS asks whether to let Node.js accept incoming connections, allow it on the private network
    (the firewall must let other PCs reach ports 8000 and 8787).

On every PC, including the server PC:

 4. Open `http://192.168.1.10:8000/` in the browser. The host must use this address too, not `localhost`,
    or the invite URL will point at `localhost`.
 5. The host presses **H** and sends the invite URL (or the room code) to the others by chat.
    On a plain `http://` address other than localhost, the browser does not let the page write to the clipboard,
    so **COPY INVITE URL** selects the URL instead and shows `PRESS CTRL+C (CMD+C) TO COPY THE URL`: press Ctrl+C (Cmd+C on a Mac) to copy it.
 6. The others open the invite URL (or press **J** and type the room code) and pick a character; the host presses **S**.

Notes:

 - Gamepads may not work in some browsers on a plain `http://` address. The keyboard always works.
 - Keep the host's tab in front and its window visible: the game stops for everybody while it is hidden.
 - The room code is not a password. Anybody on the same network who can open the page can join a room.
   On an office network, follow your network administrator's rules before running the servers.
 - Stop both servers with Ctrl+C when you are done.

Attributions
=============

All music is licensed, royalty-free, from [Lucky Lion Studios](http://luckylionstudios.com/) for this project only. If you re-use this
project for your own purposes you must license your own music please.

All sound effects are licensed, royalty-free from [Premium Beat](http://www.premiumbeat.com/sfx) for this project only. If you re-use this
project for your own purposes you must license your own sound effects please.

Background tilesets (walls, floors, doors) are provided by

 - [Ricardo Chirino](ricardochirino.com)
 - [Open Game Art](http://opengameart.org/content/gauntlet-like-tiles)

Entity sprites (players, monsters, treasure, etc) are almost certainly ripped from an old (s)NES console ?

 - [Open Game Art](http://opengameart.org/forumtopic/request-for-tileset-spritesheet-similar-to-gauntlet-ii)

License
=======

[MIT](http://en.wikipedia.org/wiki/MIT_License) license.

