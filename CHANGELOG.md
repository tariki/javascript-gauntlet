# Changelog

English | [日本語](CHANGELOG.ja.md)

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.0] - 2026-12-09

The first release of this fork: up to 4 players can play together, on one PC or online.
Saved data from 1.0.0 (the level reached, the high score and the mute setting) is kept.

### Added

- **Multiplayer (up to 4 players)**: Warrior, Valkyrie, Wizard and Elf can play in the same level at the same time
  (each character at most once).
  - Monsters chase and attack the nearest player. Health, score, keys and potions belong to each player,
    and the first player to touch an item gets it.
  - Players collide with each other, and their shots pass through other players.
  - Shots now destroy food, poison and potions (as in the arcade original). Keys and treasure are not destroyed.
- **Local multiplayer on one PC**
  - Player 2 on the same keyboard: WASD to move, F to fire, G for a potion.
  - Up to 4 players with gamepads: left stick or d-pad to move, A to fire, B for a potion.
  - Join a game in progress with F (keyboard player 2) or Start (gamepad); the next free character is chosen.
- **Shared camera**: the view follows the center of all players, and players cannot walk off the screen.
- **Co-op rules**
  - Team lives: 5 at the start (also for one player), up to 9. A player earns an extra life for the team
    every 10,000 points ("EXTRA LIFE!").
  - A player whose health runs out respawns on the spot (2 seconds of invulnerability, blinking) while team lives remain;
    otherwise they watch until the team earns another life. The game is over when nobody is left.
  - When one player reaches the exit, the others wait (and cannot be hurt) and everybody moves on to the next level.
- **Scoreboard** for up to 4 players: health, score, keys and potions in each character's color, the team lives,
  SPECTATING and how to join an empty slot (PRESS START / WAITING). The high score records any player's score.
- **Online co-op** through a small WebSocket relay server (`npm run relay`, Node.js 24 or later)
  - The host's browser runs the game; up to 3 guests send their input and see the game about 100ms later.
  - Press **H** to host a room: a 6 character room code and an invite URL (with a COPY INVITE URL button).
    Press **J** or open the invite URL to join. No account is needed; each player can enter a display name.
  - Lobby: everybody picks a free character, and the host presses **S** to start. After a game over or the final level,
    everybody goes back to the lobby.
  - Guests hear the sound effects and music and see the effects (explosions, EXTRA LIFE!).
  - Players can join a game in progress while a slot is free; others see "[name] joined" / "[name] left".
  - ESC asks "Close the room? (Y/N)" (host) or "Leave the game? (Y/N)" (guest) without pausing the game.
  - Guests see "Connection is unstable" when updates stop, and "The host's screen is hidden" when the host's tab is in the background.
  - Display names on the scoreboard. The next level's image is loaded in advance.
  - `?perf=1` logs frame times, input delay and round trip times to the browser console every minute.
- **Playing on a local network**: one PC runs both servers and everybody opens its address
  (see "Playing on a local network" in the README). Both servers print the URLs to use when they start.
- A Japanese README (`README.ja.md`) and this changelog.

### Changed

- The game files moved to `src/client/` (everything the browser needs; serve this folder).
- Supported browsers: the latest desktop versions of Chrome, Firefox, Safari and Edge (old browsers such as IE are no longer targeted).
- Game over resets the saved level to Dungeon One, as clearing the final level does (a game over on a practice level keeps that level).

### Fixed

- The menu music did not play right after the page loaded, because the browser blocks autoplay;
  it now starts with the first key press, click or tap.

### Developer

- npm scripts: `npm run dev` (a development server that disables caching), `npm run relay`, `npm test` (`node:test`),
  `npm run lint` (ESLint), `npm run test:coverage` and `npm run build:assets` (replaces the Ruby/Rake tooling, which was removed).
- A devcontainer, and design documents for the multiplayer work in `docs/` (in Japanese).

### Known limitations

- Online co-op has not been play-tested with 4 people yet (the latency survey in the requirements is still to be done),
  and there is no public relay server yet: online play works on one PC or a local network until the relay server is deployed.
- The game stops for everybody while the host's tab is in the background.
- With the shared camera, a player who does not move keeps the others from moving away from them.
- On a plain `http://` address other than localhost, the invite URL must be copied with Ctrl+C (Cmd+C),
  and some browsers disable gamepads.
- A game session lasts as long as the host's connection; there is no reconnection.

## [1.0.0] - 2013-04-30

The original single player game by Jake Gordon
([blog article](https://jakesgordon.com/writing/javascript-gauntlet/)).

[2.0.0]: https://github.com/tariki/javascript-gauntlet/releases/tag/v2.0.0
[1.0.0]: https://github.com/jakesgordon/javascript-gauntlet
