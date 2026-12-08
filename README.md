Javascript Gauntlet
===================

An HTML5 Gauntlet-style Game

 * [play the game](https://jakesgordon.com/games/gauntlet/)
 * read a [blog article](https://jakesgordon.com/writing/javascript-gauntlet/)
 * view the [source](https://github.com/jakesgordon/javascript-gauntlet)

>> NOTE: single player only at this time, multiplayer coming later

SUPPORTED BROWSERS
==================

 - Chrome 24+
 - Firefox 18+
 - IE 9+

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

Online co-op (in development) goes through a small WebSocket relay server in `src/server/`:

    npm run relay        # ws://localhost:8787/ws (npm run relay:slow adds ~150ms of round trip latency)

With both `npm run dev` and `npm run relay` running, press **H** on the title screen to host a room
(or **J** to join one with its 6 character room code), then share the invite URL (`?room=CODE`).
In the lobby, pick a character with the arrow keys and ENTER; once everybody has picked one, the host presses **S** to start.
The host's browser runs the game and the guests see it about 100ms later. After a game over (or the final level)
everybody goes back to the lobby. Sound effects for the guests, ESC while online and joining a game in progress are still in development.
When the page is opened from localhost, `?relay=ws://host:port/ws` points it at another relay server.
The default relay URL (`src/client/js/coop/relay-url.js`) is `ws://localhost:8787/ws`, which only works for local development:
change it before serving the game to other machines.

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
(The previous Ruby/Rake tooling has been removed; a Node.js script will replace it.)

Project documents (requirements, design, architecture) for the multiplayer work are in `docs/`.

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

