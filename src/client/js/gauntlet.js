Gauntlet = function() {

  'use strict';

  //===========================================================================
  // CONFIGURATION CONSTANTS and ENUM's
  //===========================================================================

  var VERSION  = "1.0.0",
      FPS      = 60,
      TILE     = 32,
      STILE    = 32,
      VIEWPORT = { TW: 24, TH: 24 },
      DIR      = { UP: 0, UPRIGHT: 1, RIGHT: 2, DOWNRIGHT: 3, DOWN: 4, DOWNLEFT: 5, LEFT: 6, UPLEFT: 7 },
      PLAYER = {
        WARRIOR:  { sx: 0, sy: 0, frames: 3, fpf: FPS/10, health: 500, speed: 200/FPS, damage: 50/FPS, armor: 3, magic: 16, weapon: { speed: 600/FPS, reload: 0.40*FPS, damage: 4, rotate: true,  sx: 24, sy: 0, fpf: FPS/10, player: true }, sex: "male",   name: "warrior"  }, // Thor
        VALKYRIE: { sx: 0, sy: 1, frames: 3, fpf: FPS/10, health: 500, speed: 220/FPS, damage: 40/FPS, armor: 2, magic: 16, weapon: { speed: 620/FPS, reload: 0.35*FPS, damage: 4, rotate: false, sx: 24, sy: 1, fpf: FPS/10, player: true }, sex: "female", name: "valkyrie" }, // Thyra
        WIZARD:   { sx: 0, sy: 2, frames: 3, fpf: FPS/10, health: 500, speed: 240/FPS, damage: 30/FPS, armor: 1, magic: 32, weapon: { speed: 640/FPS, reload: 0.30*FPS, damage: 6, rotate: false, sx: 24, sy: 2, fpf: FPS/10, player: true }, sex: "male",   name: "wizard"   }, // Merlin
        ELF:      { sx: 0, sy: 3, frames: 3, fpf: FPS/10, health: 500, speed: 260/FPS, damage: 20/FPS, armor: 1, magic: 24, weapon: { speed: 660/FPS, reload: 0.25*FPS, damage: 6, rotate: false, sx: 24, sy: 3, fpf: FPS/10, player: true }, sex: "male",   name: "elf"      }  // Questor
      },
      MONSTER = {
        GHOST:  { sx: 0, sy: 4, frames: 3, fpf: FPS/10, score:  10, health:  4, speed: 140/FPS, damage: 100/FPS, selfharm: 30/FPS, canbeshot: true,  canbehit: false, invisibility: false,                     travelling: 0.5*FPS, thinking: 0.5*FPS, generator: { health:  8, speed: 2.5*FPS, max: 40, score: 100, sx: 32, sy: 4 }, name: "ghost",  weapon: null                                                                                     },
        DEMON:  { sx: 0, sy: 5, frames: 3, fpf: FPS/10, score:  20, health:  4, speed:  80/FPS, damage:  60/FPS, selfharm: 0,      canbeshot: true,  canbehit: true,  invisibility: false,                     travelling: 0.5*FPS, thinking: 0.5*FPS, generator: { health: 16, speed: 3.0*FPS, max: 40, score: 200, sx: 32, sy: 5 }, name: "demon",  weapon: { speed: 240/FPS, reload: 2*FPS, damage: 10, sx: 24, sy: 5, fpf: FPS/10, monster: true } },
        GRUNT:  { sx: 0, sy: 6, frames: 3, fpf: FPS/10, score:  30, health:  8, speed: 120/FPS, damage:  60/FPS, selfharm: 0,      canbeshot: true,  canbehit: true,  invisibility: false,                     travelling: 0.5*FPS, thinking: 0.5*FPS, generator: { health: 16, speed: 3.5*FPS, max: 40, score: 300, sx: 32, sy: 6 }, name: "grunt",  weapon: null                                                                                     },
        WIZARD: { sx: 0, sy: 7, frames: 3, fpf: FPS/10, score:  30, health:  8, speed: 120/FPS, damage:  60/FPS, selfharm: 0,      canbeshot: true,  canbehit: true,  invisibility: { on: 3*FPS, off: 6*FPS }, travelling: 0.5*FPS, thinking: 0.5*FPS, generator: { health: 24, speed: 4.0*FPS, max: 20, score: 400, sx: 32, sy: 8 }, name: "wizard", weapon: null                                                                                     },
        DEATH:  { sx: 0, sy: 8, frames: 3, fpf: FPS/10, score: 500, health: 12, speed: 180/FPS, damage: 120/FPS, selfharm: 6/FPS,  canbeshot: false, canbehit: false, invisibility: false,                     travelling: 0.5*FPS, thinking: 0.5*FPS, generator: { health: 16, speed: 5.0*FPS, max: 10, score: 500, sx: 32, sy: 9 }, name: "death",  weapon: null                                                                                     }
      },
      TREASURE = {
        HEALTH:  { sx: 0, sy: 9, frames: 1, fpf: FPS/10, score:  10, health:  50,   sound: 'potion', shootable: true },
        POISON:  { sx: 1, sy: 9, frames: 1, fpf: FPS/10, score:   0, damage:  50,   sound: 'potion', shootable: true },
        FOOD1:   { sx: 2, sy: 9, frames: 1, fpf: FPS/10, score:  10, health:  20,   sound: 'food',   shootable: true },
        FOOD2:   { sx: 3, sy: 9, frames: 1, fpf: FPS/10, score:  10, health:  30,   sound: 'food',   shootable: true },
        FOOD3:   { sx: 4, sy: 9, frames: 1, fpf: FPS/10, score:  10, health:  40,   sound: 'food',   shootable: true },
        KEY:     { sx: 5, sy: 9, frames: 1, fpf: FPS/10, score:  20, key:    true,  sound: 'key'    },
        POTION:  { sx: 6, sy: 9, frames: 1, fpf: FPS/10, score:  50, potion: true,  sound: 'potion', shootable: true },
        GOLD:    { sx: 7, sy: 9, frames: 3, fpf: FPS/10, score: 100,                sound: 'gold'   }
      },
      DOOR = {
        HORIZONTAL: { sx: 10, sy: 9, speed: 0.05*FPS, horizontal: true,  vertical: false, dx: 2, dy: 0 },
        VERTICAL:   { sx: 11, sy: 9, speed: 0.05*FPS, horizontal: false, vertical: true,  dx: 0, dy: 8 },
        EXIT:       { sx: 12, sy: 9, speed: 3*FPS, fpf: FPS/30 },
      },
      FX = {
        GENERATOR_DEATH: { sx: 13, sy: 9, frames: 6, fpf: FPS/10 },
        MONSTER_DEATH:   { sx: 13, sy: 9, frames: 6, fpf: FPS/20 },
        WEAPON_HIT:      { sx: 19, sy: 9, frames: 2, fpf: FPS/20 },
        PLAYER_GLOW:     { frames: FPS/2, border: 5 }
      },
      PLAYERS   = [ PLAYER.WARRIOR, PLAYER.VALKYRIE, PLAYER.WIZARD, PLAYER.ELF ],
      MONSTERS  = [ MONSTER.GHOST, MONSTER.DEMON, MONSTER.GRUNT, MONSTER.WIZARD, MONSTER.DEATH ],
      TREASURES = [ TREASURE.HEALTH, TREASURE.POISON, TREASURE.FOOD1, TREASURE.FOOD2, TREASURE.FOOD3, TREASURE.KEY, TREASURE.POTION, TREASURE.GOLD ],
      CBOX = {
        FULL:    { x: 0,      y: 0,      w: TILE,   h: TILE          },
        PLAYER:  { x: TILE/4, y: TILE/4, w: TILE/2, h: TILE - TILE/4 },
        WEAPON:  { x: TILE/3, y: TILE/3, w: TILE/3, h: TILE/3        },
        MONSTER: { x: 1,      y: 1,      w: TILE-2, h: TILE-2        }, // give monsters 1px wiggle room to get through tight corridors
      },
      PIXEL = {
        NOTHING:        0x000000, // BLACK
        DOOR:           0xC0C000, // YELLOW
        WALL:           0x404000, // DARK YELLOW
        GENERATOR:      0xF00000, // RED
        MONSTER:        0x400000, // DARK RED
        START:          0x00F000, // GREEN
        TREASURE:       0x008000, // MEDIUM GREEN
        EXIT:           0x004000, // DARK GREEN
        MASK: {
          TYPE:         0xFFFF00,
          EXHIGH:       0x0000F0,
          EXLOW:        0x00000F
        }
      },
      FLOOR = { BROWN_BOARDS: 1, LIGHBROWN_BOARDS: 2, GREEN_BOARDS: 3, GREY_BOARDS: 4, WOOD: 5, LIGHT_STONE: 6, DARK_STONE: 7, BROWN_LAMINATE: 8, PURPLE_LAMINATE: 9, MIN: 1, MAX: 9 },
      WALL  = { BLUE: 1, BLUE_BRICK: 2, PURPLE_TILE: 3, BLUE_COBBLE: 4, PURPLE_COBBLE: 5, CONCRETE: 6, MIN: 1, MAX: 6 },
      EVENT = {
        START_LEVEL:         0,
        PLAYER_JOIN:         1,
        PLAYER_LEAVE:        2,
        PLAYER_EXITING:      3,
        PLAYER_EXIT:         4,
        PLAYER_DEATH:        5,
        PLAYER_NUKE:         6,
        PLAYER_FIRE:         7,
        PLAYER_HURT:         8,
        PLAYER_HEAL:         9,
        MONSTER_DEATH:      10,
        MONSTER_FIRE:       11,
        GENERATOR_DEATH:    12,
        DOOR_OPENING:       13,
        DOOR_OPEN:          14,
        TREASURE_COLLECTED: 15,
        PLAYER_COLLIDE:     16,
        MONSTER_COLLIDE:    17,
        WEAPON_COLLIDE:     18,
        FX_FINISHED:        19,
        HIGH_SCORE:         20,
        SCORE_CHANGED:      21, // team rules (PRD F4)
        EXTRA_LIFE:         22,
        PLAYER_RESPAWN:     23,
        PLAYER_SPECTATE:    24,
        GAME_OVER:          25
      },
      STORAGE = {
        VERSION: "gauntlet.version",
        NLEVEL:  "gauntlet.nlevel",
        SCORE:   "gauntlet.score",
        WHO:     "gauntlet.who"
      },
      DUNGEON_ONE  = 8,               // nlevel of the first real level (after Training 1-7) - where a new game starts after winning or a game over
      NAME_STORAGE = "gauntlet.name", // online display name (not in STORAGE, so a version change does not clear it)
      IN_GAME = ['starting', 'loading', 'playing', 'help', 'lost', 'won'], // the states of a game (online: ESC asks to close the room / to leave)
      DEBUG = {
        RESET:      Game.qsBool("reset"),
        GRID:       Game.qsBool("grid"),
        NOMONSTERS: Game.qsBool("nomonsters"),
        NODAMAGE:   Game.qsBool("nodamage"),
        NOAUTOHURT: Game.qsBool("noautohurt"),
        POTIONS:    Game.qsNumber("potions"),
        KEYS:       Game.qsNumber("keys"),
        LEVEL:      Game.qsNumber("level"),
        PLAYER:     (Game.qsValue("player") || "warrior").toUpperCase(),
        WALL:       Game.qsNumber("wall"),
        FLOOR:      Game.qsNumber("floor"),
        MUSIC:      Game.qsValue("music"),
        HEAP:       Game.qsBool("heap"),
        PERF:       Game.qsBool("perf"),      // measure the frame rate, frame times, snapshots, input delay and round trip (docs/architecture.md) - a summary in the console every minute
        PLAYERS:    Game.qsNumber("players"), // number of players to join at start (extra players have no controller until input for them exists)
        LIVES:      Game.qsNumber("lives")    // team lives at the start of the game (default 5, 0-9)
      };

  //---------------------------------------------------------------------------

  var PREFERRED_DIRECTIONS = {};
  PREFERRED_DIRECTIONS[DIR.UPLEFT]    = [ DIR.UPLEFT,    DIR.LEFT,     DIR.UP,        DIR.UPRIGHT,  DIR.DOWNLEFT  ];
  PREFERRED_DIRECTIONS[DIR.UPRIGHT]   = [ DIR.UPRIGHT,   DIR.RIGHT,    DIR.UP,        DIR.UPLEFT,   DIR.DOWNRIGHT ];
  PREFERRED_DIRECTIONS[DIR.DOWNLEFT]  = [ DIR.DOWNLEFT,  DIR.LEFT,     DIR.DOWN,      DIR.UPLEFT,   DIR.DOWNRIGHT ];
  PREFERRED_DIRECTIONS[DIR.DOWNRIGHT] = [ DIR.DOWNRIGHT, DIR.RIGHT,    DIR.DOWN,      DIR.DOWNLEFT, DIR.UPRIGHT   ];
  PREFERRED_DIRECTIONS[DIR.UP]        = [ DIR.UP,        DIR.UPLEFT,   DIR.UPRIGHT,   DIR.LEFT,     DIR.RIGHT     ];
  PREFERRED_DIRECTIONS[DIR.DOWN]      = [ DIR.DOWN,      DIR.DOWNLEFT, DIR.DOWNRIGHT, DIR.LEFT,     DIR.RIGHT     ];
  PREFERRED_DIRECTIONS[DIR.LEFT]      = [ DIR.LEFT,      DIR.UPLEFT,   DIR.DOWNLEFT,  DIR.UP,       DIR.DOWN      ];
  PREFERRED_DIRECTIONS[DIR.RIGHT]     = [ DIR.RIGHT,     DIR.UPRIGHT,  DIR.DOWNRIGHT, DIR.UP,       DIR.DOWN      ];

  var SLIDE_DIRECTIONS = {};
  SLIDE_DIRECTIONS[DIR.UPLEFT]    = [ DIR.UPLEFT,    DIR.UP,   DIR.LEFT  ];
  SLIDE_DIRECTIONS[DIR.UPRIGHT]   = [ DIR.UPRIGHT,   DIR.UP,   DIR.RIGHT ];
  SLIDE_DIRECTIONS[DIR.DOWNLEFT]  = [ DIR.DOWNLEFT,  DIR.DOWN, DIR.LEFT  ];
  SLIDE_DIRECTIONS[DIR.DOWNRIGHT] = [ DIR.DOWNRIGHT, DIR.DOWN, DIR.RIGHT ];
  SLIDE_DIRECTIONS[DIR.UP]        = [ DIR.UP    ];
  SLIDE_DIRECTIONS[DIR.DOWN]      = [ DIR.DOWN  ];
  SLIDE_DIRECTIONS[DIR.LEFT]      = [ DIR.LEFT  ];
  SLIDE_DIRECTIONS[DIR.RIGHT]     = [ DIR.RIGHT ];

  //===========================================================================
  // CONFIGURATION
  //===========================================================================

  var cfg = {

    runner: {
      fps:   FPS,
      stats: true
    },

    state: {
      initial: 'booting',
      events: [
        { name: 'ready',  from: 'booting',               to: 'menu'     }, // initial page loads images and sounds then transitions to 'menu'
        { name: 'start',  from: ['menu', 'lobby'],       to: 'starting' }, // start a new game from the menu (or from the online lobby - PRD F6)
        { name: 'load',   from: ['starting', 'playing', 'help', 'loading'], to: 'loading' }, // start loading a new level (either to start a new game, or next level while playing) (help/loading: only an online guest, following the host)
        { name: 'play',   from: 'loading',               to: 'playing'  }, // play the level after loading it
        { name: 'help',   from: ['loading', 'playing'],  to: 'help'     }, // pause the game to show a help topic
        { name: 'resume', from: 'help',                  to: 'playing'  }, // resume playing after showing a help topic
        { name: 'lose',   from: 'playing',               to: 'lost'     }, // player died
        { name: 'quit',   from: 'playing',               to: 'lost'     }, // player quit
        { name: 'win',    from: 'playing',               to: 'won'      }, // player won
        { name: 'finish', from: ['won', 'lost'],         to: 'menu'     }, // back to menu
        { name: 'host',       from: 'menu',              to: 'joining'      }, // online: enter a name, then create a room (PRD F7)
        { name: 'join',       from: 'menu',              to: 'joining'      }, // online: enter a room code and a name, then join the room
        { name: 'joined',     from: 'joining',           to: 'lobby'        }, // online: the room was created/joined
        { name: 'cancel',     from: ['joining', 'lobby'], to: 'menu'        }, // online: back to the menu (the host closes the room)
        { name: 'disconnect',                            to: 'disconnected' }, // online: the room closed or the connection was lost (from any state)
        { name: 'dismiss',    from: 'disconnected',      to: 'menu'         }, // online: OK on the disconnected message
        { name: 'backtolobby', from: ['starting', 'loading', 'playing', 'help', 'lost', 'won'], to: 'lobby' }, // online: the game is over - everybody goes back to the lobby (PRD F6)
        { name: 'leaveroom',   from: ['starting', 'loading', 'playing', 'help', 'lost', 'won'], to: 'menu'  }  // online: Y on "close the room?" (host) / "leave?" (guest) during a game
      ],
      error: function(eventName, from, to, args, errorCode, errorMessage, e) { // an online guest follows the host's state - a late/duplicate cue is not a bug (exceptions in callbacks still are)
        if ((game.mode === 'guest') && (errorCode !== StateMachine.Error.INVALID_CALLBACK))
          return console.warn("guest: ignored '" + eventName + "' in state '" + from + "'");
        throw e || errorMessage; // (the default behavior)
      }
    },

    pubsub: [
      { event: EVENT.MONSTER_DEATH,      action: function(monster, by, nuke) { this.onMonsterDeath(monster, by, nuke);     } },
      { event: EVENT.GENERATOR_DEATH,    action: function(generator, by)     { this.onGeneratorDeath(generator, by);       } },
      { event: EVENT.DOOR_OPENING,       action: function(door, speed)       { this.onDoorOpening(door, speed);            } },
      { event: EVENT.DOOR_OPEN,          action: function(door)              { this.onDoorOpen(door);                      } },
      { event: EVENT.TREASURE_COLLECTED, action: function(treasure, player)  { this.onTreasureCollected(treasure, player); } },
      { event: EVENT.WEAPON_COLLIDE,     action: function(weapon, entity)    { this.onWeaponCollide(weapon, entity);       } },
      { event: EVENT.PLAYER_COLLIDE,     action: function(player, entity)    { this.onPlayerCollide(player, entity);       } },
      { event: EVENT.MONSTER_COLLIDE,    action: function(monster, entity)   { this.onMonsterCollide(monster, entity);     } },
      { event: EVENT.PLAYER_NUKE,        action: function(player)            { this.onPlayerNuke(player);                  } },
      { event: EVENT.PLAYER_FIRE,        action: function(player)            { this.onPlayerFire(player);                  } },
      { event: EVENT.MONSTER_FIRE,       action: function(monster)           { this.onMonsterFire(monster);                } },
      { event: EVENT.PLAYER_EXITING,     action: function(player, exit)      { this.onPlayerExiting(player, exit);         } },
      { event: EVENT.PLAYER_EXIT,        action: function(player)            { this.onPlayerExit(player);                  } },
      { event: EVENT.FX_FINISHED,        action: function(fx)                { this.onFxFinished(fx);                      } },
      { event: EVENT.PLAYER_DEATH,       action: function(player)            { this.onPlayerDeath(player);                 } },
      { event: EVENT.SCORE_CHANGED,      action: function(player)            { this.teamRules.onScoreChanged(player);      } },
      { event: EVENT.EXTRA_LIFE,         action: function()                  { if (this.mode === 'host') this.net.addCue({ kind: 'extraLife' }); } }, // (online host: the guests show EXTRA LIFE! too)
      { event: EVENT.GAME_OVER,          action: function()                  { this.lose();                                } }
    ],

    images: [
      { id: 'backgrounds', url: "images/backgrounds.png" }, // http://opengameart.org/content/gauntlet-like-tiles
      { id: 'entities',    url: "images/entities.png"    }  // http://opengameart.org/forumtopic/request-for-tileset-spritesheet-similar-to-gauntlet-ii 
    ],

    sounds: [
      { id: 'lostcorridors',   name: 'sounds/music.lostcorridors',   formats: ['mp3', 'ogg'], volume: 1.0, loop: true             }, // http://luckylionstudios.com/
      { id: 'bloodyhalo',      name: 'sounds/music.bloodyhalo',      formats: ['mp3', 'ogg'], volume: 0.5, loop: true             }, // (ditto)
      { id: 'citrinitas',      name: 'sounds/music.citrinitas',      formats: ['mp3', 'ogg'], volume: 0.5, loop: true             }, //
      { id: 'fleshandsteel',   name: 'sounds/music.fleshandsteel',   formats: ['mp3', 'ogg'], volume: 0.5, loop: true             }, //
      { id: 'mountingassault', name: 'sounds/music.mountingassault', formats: ['mp3', 'ogg'], volume: 0.5, loop: true             }, //
      { id: 'phantomdrone',    name: 'sounds/music.phantomdrone',    formats: ['mp3', 'ogg'], volume: 0.5, loop: true             }, //
      { id: 'thebeginning',    name: 'sounds/music.thebeginning',    formats: ['mp3', 'ogg'], volume: 0.5, loop: true             }, //
      { id: 'warbringer',      name: 'sounds/music.warbringer',      formats: ['mp3', 'ogg'], volume: 0.5, loop: true             }, //
      { id: 'gameover',        name: 'sounds/gameover',              formats: ['mp3', 'ogg'], volume: 0.5                         }, //
      { id: 'victory',         name: 'sounds/victory',               formats: ['mp3', 'ogg'], volume: 1.0                         }, //
      { id: 'femalepain1',     name: 'sounds/femalepain1',           formats: ['mp3', 'ogg'], volume: 0.3                         }, // http://www.premiumbeat.com/sfx/
      { id: 'femalepain2',     name: 'sounds/femalepain2',           formats: ['mp3', 'ogg'], volume: 0.3                         }, // (ditto)
      { id: 'malepain1',       name: 'sounds/malepain1',             formats: ['mp3', 'ogg'], volume: 0.3                         }, //
      { id: 'malepain2',       name: 'sounds/malepain2',             formats: ['mp3', 'ogg'], volume: 0.3                         }, //
      { id: 'exitlevel',       name: 'sounds/exitlevel',             formats: ['mp3', 'ogg'], volume: 1.0,                        }, //
      { id: 'highscore',       name: 'sounds/highscore',             formats: ['mp3', 'ogg'], volume: 1.0,                        }, //
      { id: 'firewarrior',     name: 'sounds/firewarrior',           formats: ['mp3', 'ogg'], volume: 0.3, pool: ua.is.ie ? 2 : 4 }, //   NOTE: ie has limit of 40 <audio> so be careful with pool amounts
      { id: 'firevalkyrie',    name: 'sounds/firevalkyrie',          formats: ['mp3', 'ogg'], volume: 0.3, pool: ua.is.ie ? 2 : 4 }, //
      { id: 'firewizard',      name: 'sounds/firewizard',            formats: ['mp3', 'ogg'], volume: 0.3, pool: ua.is.ie ? 2 : 4 }, //
      { id: 'fireelf',         name: 'sounds/fireelf',               formats: ['mp3', 'ogg'], volume: 0.3, pool: ua.is.ie ? 2 : 4 }, //
      { id: 'collectgold',     name: 'sounds/collectgold',           formats: ['mp3', 'ogg'], volume: 0.5, pool: ua.is.ie ? 2 : 4 }, //
      { id: 'collectpotion',   name: 'sounds/collectpotion',         formats: ['mp3', 'ogg'], volume: 0.5, pool: ua.is.ie ? 2 : 4 }, //
      { id: 'collectkey',      name: 'sounds/collectkey',            formats: ['mp3', 'ogg'], volume: 0.5, pool: ua.is.ie ? 2 : 4 }, //
      { id: 'collectfood',     name: 'sounds/collectfood',           formats: ['mp3', 'ogg'], volume: 0.5, pool: ua.is.ie ? 2 : 4 }, //
      { id: 'generatordeath',  name: 'sounds/generatordeath',        formats: ['mp3', 'ogg'], volume: 0.3, pool: ua.is.ie ? 2 : 4 }, //
      { id: 'monsterdeath1',   name: 'sounds/monsterdeath1',         formats: ['mp3', 'ogg'], volume: 0.3, pool: ua.is.ie ? 2 : 4 }, //
      { id: 'monsterdeath2',   name: 'sounds/monsterdeath2',         formats: ['mp3', 'ogg'], volume: 0.3, pool: ua.is.ie ? 2 : 4 }, //
      { id: 'monsterdeath3',   name: 'sounds/monsterdeath3',         formats: ['mp3', 'ogg'], volume: 0.3, pool: ua.is.ie ? 2 : 4 }, //
      { id: 'opendoor',        name: 'sounds/opendoor',              formats: ['mp3', 'ogg'], volume: 0.3, pool: ua.is.ie ? 2 : 4 } //
    ],

    levels: [
      { name: 'Test Level',     url: "levels/testlevel.png", floor: FLOOR.LIGHT_STONE,      wall: WALL.BLUE_COBBLE,      music: 'bloodyhalo',      score:  1000, help: null }, 
      { name: 'Training',       url: "levels/trainer1.png",  floor: FLOOR.LIGHT_STONE,      wall: WALL.BLUE_COBBLE,      music: 'bloodyhalo',      score:  1000, help: "Shoot ghosts and find the exit" },
      { name: 'Training Two',   url: "levels/trainer2.png",  floor: FLOOR.LIGHT_STONE,      wall: WALL.BLUE_COBBLE,      music: 'bloodyhalo',      score:  1000, help: "Watch out for demon fire" },
      { name: 'Training Three', url: "levels/trainer3.png",  floor: FLOOR.LIGHT_STONE,      wall: WALL.BLUE_COBBLE,      music: 'bloodyhalo',      score:  1000, help: "Find keys to open doors" },
      { name: 'Training Four',  url: "levels/trainer4.png",  floor: FLOOR.LIGHT_STONE,      wall: WALL.BLUE_COBBLE,      music: 'bloodyhalo',      score:  1000, help: "Eat and drink to restore health" },
      { name: 'Training Five',  url: "levels/trainer5.png",  floor: FLOOR.LIGHT_STONE,      wall: WALL.BLUE_COBBLE,      music: 'bloodyhalo',      score:  1000, help: "Collect treasure for high score" },
      { name: 'Training Six',   url: "levels/trainer6.png",  floor: FLOOR.LIGHT_STONE,      wall: WALL.BLUE_COBBLE,      music: 'bloodyhalo',      score:  1000, help: "Destroy monster generators" },
      { name: 'Training Seven', url: "levels/trainer7.png",  floor: FLOOR.LIGHT_STONE,      wall: WALL.BLUE_COBBLE,      music: 'bloodyhalo',      score:  1000, help: "Use potions to destroy all monsters" },
      { name: 'Dungeon One',    url: "levels/level1.png",    floor: FLOOR.WOOD,             wall: WALL.CONCRETE,         music: 'citrinitas',      score:  1000, help: "Training is over!<br><br> Welcome to the Dungeon!" },
      { name: 'Dungeon Two',    url: "levels/level2.png",    floor: FLOOR.WOOD,             wall: WALL.CONCRETE,         music: 'citrinitas',      score:  2000, help: null },
      { name: 'Dungeon Three',  url: "levels/level3.png",    floor: FLOOR.DARK_STONE,       wall: WALL.BLUE,             music: 'fleshandsteel',   score:  3000, help: null },
      { name: 'Dungeon Four',   url: "levels/level4.png",    floor: FLOOR.DARK_STONE,       wall: WALL.BLUE,             music: 'fleshandsteel',   score:  4000, help: null },
      { name: 'Dungeon Five',   url: "levels/level5.png",    floor: FLOOR.BROWN_LAMINATE,   wall: WALL.CONCRETE,         music: 'phantomdrone',    score:  5000, help: null },
      { name: 'Dungeon Six',    url: "levels/level6.png",    floor: FLOOR.BROWN_LAMINATE,   wall: WALL.CONCRETE,         music: 'phantomdrone',    score:  6000, help: null },
      { name: 'Dungeon Seven',  url: "levels/level7.png",    floor: FLOOR.PURPLE_LAMINATE,  wall: WALL.PURPLE_COBBLE,    music: 'thebeginning',    score:  7000, help: null },
      { name: 'Dungeon Eight',  url: "levels/level8.png",    floor: FLOOR.WOOD,             wall: WALL.BLUE_BRICK,       music: 'mountingassault', score:  8000, help: null },
      { name: 'Dungeon Nine',   url: "levels/level9.png",    floor: FLOOR.PURPLE_LAMINATE,  wall: WALL.CONCRETE,         music: 'fleshandsteel',   score:  9000, help: null },
      { name: 'Dungeon Ten',    url: "levels/level10.png",   floor: FLOOR.WOOD,             wall: WALL.BLUE_BRICK,       music: 'warbringer',      score: 10000, help: "Final Level<br><br>Good Luck!" }
    ],

    keys: [
      { key: Game.Key.ONE,    mode: 'up',   state: 'menu',    action: function()    { this.start(PLAYER.WARRIOR);      } },
      { key: Game.Key.TWO,    mode: 'up',   state: 'menu',    action: function()    { this.start(PLAYER.VALKYRIE);     } },
      { key: Game.Key.THREE,  mode: 'up',   state: 'menu',    action: function()    { this.start(PLAYER.WIZARD);       } },
      { key: Game.Key.FOUR,   mode: 'up',   state: 'menu',    action: function()    { this.start(PLAYER.ELF);          } },
      { key: Game.Key.ESC,    mode: 'up',   state: IN_GAME,   action: function()    { this.onEscape();                 } },
      { key: Game.Key.RETURN, mode: 'up',   state: 'help',    action: function()    { this.resumeHelpByKey();          } },
      { key: Game.Key.SPACE,  mode: 'up',   state: 'help',    action: function()    { this.resumeHelpByKey();          } },
      { key: Game.Key.Y,      mode: 'up',   state: IN_GAME,   action: function()    { this.confirmLeave(true);         } },
      { key: Game.Key.N,      mode: 'up',   state: IN_GAME,   action: function()    { this.confirmLeave(false);        } },
      { key: Game.Key.H,      mode: 'up',   state: 'menu',    action: function()    { this.host();                     } },
      { key: Game.Key.J,      mode: 'up',   state: 'menu',    action: function()    { this.join();                     } },
      { key: Game.Key.RETURN, mode: 'up',   state: 'joining', action: function()    { this.submitOnlineForm();         } },
      { key: Game.Key.ESC,    mode: 'up',   state: 'joining', action: function()    { this.cancel();                   } },
      { key: Game.Key.LEFT,   mode: 'down', state: 'lobby',   action: function()    { this.moveLobbyCursor(-1);        } },
      { key: Game.Key.RIGHT,  mode: 'down', state: 'lobby',   action: function()    { this.moveLobbyCursor(1);         } },
      { key: Game.Key.RETURN, mode: 'up',   state: 'lobby',   action: function()    { this.selectCharacter(this.online.cursor); } },
      { key: Game.Key.S,      mode: 'up',   state: 'lobby',   action: function()    { this.startOnline();              } },
      { key: Game.Key.ESC,    mode: 'up',   state: 'lobby',   action: function()    { this.cancel();                   } },
      { keys: [Game.Key.RETURN, Game.Key.ESC, Game.Key.SPACE], mode: 'up', state: 'disconnected', action: function() { this.dismiss(); } }
    ]

  };

  //===========================================================================
  // UTILITY METHODS
  //===========================================================================

  function publish()   { game.publish.apply(game, arguments);   } // cosmetic short-hand
  function subscribe() { game.subscribe.apply(game, arguments); } // cosmetic short-hand

  function p2t(n) { return Math.floor(n/TILE); }; // pixel-to-tile conversion
  function t2p(n) { return (n * TILE);         }; // tile-to-pixel conversion

  function countdown(n, dn)  { return n ? Math.max(0, n - (dn || 1)) : 0; } // decrement by 1, but always stop at zero, even for floating point numbers

  function isUp(dir)         { return (dir === DIR.UP)     || (dir === DIR.UPLEFT)   || (dir === DIR.UPRIGHT);   };
  function isDown(dir)       { return (dir === DIR.DOWN)   || (dir === DIR.DOWNLEFT) || (dir === DIR.DOWNRIGHT); };
  function isLeft(dir)       { return (dir === DIR.LEFT)   || (dir === DIR.UPLEFT)   || (dir === DIR.DOWNLEFT);  };
  function isRight(dir)      { return (dir === DIR.RIGHT)  || (dir === DIR.UPRIGHT)  || (dir === DIR.DOWNRIGHT); };
  function isHorizontal(dir) { return (dir === DIR.LEFT)   || (dir === DIR.RIGHT);                               };
  function isVertical(dir)   { return (dir === DIR.UP)     || (dir === DIR.DOWN);                                };
  function isDiagonal(dir)   { return (dir === DIR.UPLEFT) || (dir === DIR.UPRIGHT) || (dir === DIR.DOWNLEFT) || (dir === DIR.DOWNRIGHT); };

  function animate(frame, fpf, frames) { return Math.round(frame/fpf)%frames; }
  function recordFx(x, y, type, delay) { // online host: an fx cue for the guests (no garbage when playing locally)
    if ((game.mode === 'host') && (type.cueFx !== undefined))
      game.net.addCue({ kind: 'fx', fx: type.cueFx, x: x, y: y, delay: delay || 0 });
  }

  function overlapEntity(x, y, w, h, entity) {
    return Game.Math.overlap(x, y, w, h, entity.x + entity.cbox.x,
                                         entity.y + entity.cbox.y,
                                         entity.cbox.w,
                                         entity.cbox.h);
  }

  //=========================================================================
  // PERFORMANCE - using arrays for (small) sets
  //=========================================================================

  function set_contains(arr, entity) { return arr.indexOf(entity) >= 0;    }
  function set_add(arr, entity)      { arr.push(entity);                   }
  function set_remove(arr, entity)   { arr.splice(arr.indexOf(entity), 1); }
  function set_clear(arr)            { arr.length = 0;                     }
  function set_copy(arr, source) {
    set_clear(arr);
    for(var n = 0, max = source.length ; n < max ; n++)
      arr.push(source[n]);
  }

  //=========================================================================
  // MINIMIZE GARBAGE COLLECTION
  //  - as long as its either self contained within a single method, or the
  //    caller doesn't hold onto a reference, we can re-use the same array
  //    repeatedly for the results of frequently called helper methods
  //=========================================================================

  var _overlappingCells = { cells:   [], getcells:   function() { set_clear(this.cells);   return this.cells;   } },
      _occupied         = { checked: [], getchecked: function() { set_clear(this.checked); return this.checked; } };

  //===========================================================================
  // THE GAME ENGINE
  //===========================================================================

  var game = {

    cfg: cfg,

    run: function(runner) {

      this.checkCoopConfig();
      StateMachine.create(cfg.state, this);
      Game.PubSub.enable(cfg.pubsub, this);
      Game.Key.map(cfg.keys, this);

      Game.loadResources(cfg.images, cfg.sounds, function(resources) {
        this.runner      = runner;
        this.storage     = this.clean(Game.storage());
        this.images      = resources.images;
        this.team        = { players: [ new Player(0), new Player(1), new Player(2), new Player(3) ], lives: 0, over: false, levelExiting: false, exitingSlot: null }; // (lives and over are set by teamRules.reset in onstart)
        this.teamRules   = this.createTeamRules();
        this.input       = this.createInput();
        this.pendingJoins = []; // controllers that asked to join while joining was on hold (e.g. during the exit animation)
        this.online      = { mode: null, session: null, view: null, code: null, myIndex: null, state: null, cursor: 0, busy: false, names: [], joinSlots: [], confirm: false, hostHidden: false, unstable: false }; // online room and lobby (PRD F7). names: slot -> display name (kept after the member left - for the notice), joinSlots: peer index -> reserved slot of a guest joining the game in progress
        this.mode        = 'local';         // 'local', or an online game: 'host' (simulates, sends snapshots) / 'guest' (draws the host's snapshots) (PRD F6)
        this.net         = Coop.NullNet;    // port game.net (docs/architecture.md) - the host's HostNet during an online game
        this.guest       = null;            // the guest's drawing state during an online game (see onGuestGameStart)
        this.perf        = DEBUG.PERF ? new Coop.Perf({ now: function() { return performance.now(); }, log: function(report) { console.log('[perf] ' + game.mode + ' ' + JSON.stringify(report)); } }) : null; // (?perf=1 only)
        this.loadToken   = 0;               // counts level loads (a late image load callback of an older load is ignored)
        this.fader       = null;            // the game over/victory fade (Animator) while it runs
        this.drawFrame   = 0;               // the frame of the last draw (the host's snapshot tick)
        this.snapshotSrc = null;            // the host's snapshot source (reused - see snapshotSource)
        this.viewport    = new Viewport();
        this.scoreboard  = new Scoreboard(cfg.levels[this.loadLevel()], this.loadHighScore(), this.loadHighWho(), this.team.players);
        this.render      = new Render(resources.images);
        this.sounds      = new Sounds(resources.sounds);
        this.ready();
      }.bind(this));

    },

    //---------------------------
    // STATE MACHINE TRANSITIONS
    //---------------------------

    createTeamRules: function() {
      var self = this;
      return new Coop.TeamRules(this.team, {
        isPlaying:     function()       { return self.is('playing'); },
        publish:       function(name)   { var args = [].slice.call(arguments, 1); publish.apply(null, [EVENT[name]].concat(args)); },
        spawnPosition: function(player) { // near the players who are still playing (same as joining a game in progress)
          var origin = Coop.Join.joinOrigin(self.team.players) || self.map.start;
          return self.map.findFreeSpot(origin.x, origin.y, player);
        }
      });
    },

    createInput: function() {
      var self  = this,
          input = new Coop.InputManager({
            keyTarget:   document,
            focusTarget: window,
            isHidden:    function()           { return document.hidden; },
            getGamepads: function()           { return navigator.getGamepads ? navigator.getGamepads() : []; },
            isCapturing: function()           { return self.is('playing'); },
            isAssigned:  function(controller) { return self.isAssigned(controller); }
          });
      input.onJoinRequest(this.onJoinRequest.bind(this));
      return input;
    },

    onready: function() {
      $('booting').hide();
      this.runner.start();
      if (Game.Math.between(DEBUG.LEVEL, 0, cfg.levels.length-1))
        this.start(PLAYER[DEBUG.PLAYER], DEBUG.LEVEL); 
      $('online-host').on('click', function() { if (this.is('menu')) this.host(); }.bind(this));
      $('online-join').on('click', function() { if (this.is('menu')) this.join(); }.bind(this));
      document.addEventListener('visibilitychange', function() { this.onVisibilityChange(document.hidden); }.bind(this), false);
      var room = Coop.Lobby.roomFromSearch(location.search);
      if ((room !== null) && this.is('menu'))
        this.join(room); // opened with an invite URL (?room=CODE)
    },

    onstats: function(updateMs, drawMs, updates) { // Game.Runner: after every animation frame
      if (this.perf) {
        this.perf.frame(updateMs, drawMs, updates);
        this.perf.tick();
      }
    },

    onVisibilityChange: function(hidden) { // online host: tell the guests why everything stopped (a hidden tab stops the game loop - PRD assumption)
      if ((this.mode === 'host') && this.online.session)
        this.online.session.setHidden(hidden);
    },

    onmenu: function(event, previous, current) {
      this.sounds.playMenuMusic();
    },

    onstart: function(event, previous, current, type, nlevel, controller) { // online: type is the lobby members [{ index, slot }] (host), nothing (guest)
      set_clear(this.pendingJoins);
      this.scoreboard.refreshSlots(this.team.players, this.slotMode()); // empty slots show PRESS START (online: WAITING) from now on (PRD F5)
      if (this.mode === 'guest')
        return; // the host's level_load tells which level to load
      this.teamRules.reset(DEBUG.LIVES); // 5 team lives (PRD F4)
      if (this.mode === 'host')
        this.joinMembers(type);
      else
        this.joinPlayers(type, controller || this.input.keyboard.P1); // keyboard P1 only when started with the 1-4 keys
      this.load(to.number(nlevel, this.loadLevel()));
    },

    slotMode: function() {
      return (this.mode === 'local') ? Coop.ScoreboardState.MODE.LOCAL : Coop.ScoreboardState.MODE.ONLINE;
    },

    joinMembers: function(members) { // online host: everybody in the lobby plays the character they chose (the host on keyboard P1, the guests on their remote input)
      var n, m, players = this.team.players;
      for(n = 0 ; n < players.length ; n++) {
        if (players[n].joined)
          players[n].leave();
        players[n].spectating = false;
      }
      for(n = 0 ; n < members.length ; n++) {
        m = members[n];
        if (m.index !== Coop.Protocol.PEER.HOST)
          this.input.clearRemote(m.index);
        players[m.slot].join(PLAYERS[m.slot], (m.index === Coop.Protocol.PEER.HOST) ? this.input.keyboard.P1 : this.input.remote(m.index));
      }
    },

    joinPlayers: function(type, controller) {
      var n, p, players = this.team.players,
          count = Game.Math.minmax(Math.floor(to.number(DEBUG.PLAYERS, 1)), 1, players.length);
      for(n = 0 ; n < players.length ; n++) {
        if (players[n].joined)
          players[n].leave();
        players[n].spectating = false;
      }
      players[PLAYERS.indexOf(type)].join(type, controller);
      for(n = 0 ; (n < players.length) && (count > 1) ; n++) { // DEBUG: extra players (without a controller) fill the free slots in order
        p = players[n];
        if (!p.joined) {
          p.join(PLAYERS[n], null);
          count--;
        }
      }
    },

    //---------------------------------------------
    // JOINING A GAME IN PROGRESS (local, PRD F2)
    //---------------------------------------------

    onJoinRequest: function(controller) { // an unassigned controller pressed its join button (keyboard P2: F, gamepad: START)
      if (this.mode !== 'local')
        return; // online: one player per browser (joining a game in progress online comes with stage 4)
      if (this.is('menu')) {
        if (controller.kind === 'gamepad')
          this.start(PLAYER.WARRIOR, undefined, controller); // gamepad START from the menu starts a new game
        return;
      }
      switch(Coop.Join.decide(this.current, this.team.levelExiting)) {
        case Coop.Join.DECISION.ACCEPT: this.joinPlayer(controller); break;
        case Coop.Join.DECISION.HOLD:   if (!set_contains(this.pendingJoins, controller)) set_add(this.pendingJoins, controller); break;
      }
    },

    joinPending: function() { // let players who were put on hold join, once joining is possible again
      var n;
      if (this.pendingJoins.length && this.canJoin()) {
        for(n = 0 ; n < this.pendingJoins.length ; n++) {
          if (this.pendingJoins[n].connected !== false) // a gamepad unplugged while waiting doesnt join
            this.joinPlayer(this.pendingJoins[n], this.reservedSlot(this.pendingJoins[n]));
        }
        set_clear(this.pendingJoins);
      }
    },

    canJoin: function() {
      return Coop.Join.decide(this.current, this.team.levelExiting) === Coop.Join.DECISION.ACCEPT;
    },

    joinPlayer: function(controller, slot) { // the next free character (online: the guest's reserved one), near the players who are still playing, with initial health/score/keys/potions
      var player, pos,
          players = this.team.players,
          origin  = Coop.Join.joinOrigin(players) || this.map.start; // (computed before the new player joins)
      slot = (slot === undefined) ? Coop.Join.nextFreeSlot(players) : slot;
      if ((slot < 0) || players[slot].joined) {
        if (controller.kind === 'remote')
          console.warn('online: the reserved character ' + slot + ' is already playing - guest ' + controller.peerIndex + ' cannot join'); // (the session prevents this)
        return null;
      }
      player = players[slot];
      player.join(PLAYERS[slot], controller);
      pos = this.map.findFreeSpot(origin.x, origin.y, player);
      this.map.occupy(pos.x, pos.y, player);
      this.input.stateFor(controller).sync(); // the join button may still be held - dont mistake it for a released potion button
      if (controller.kind === 'remote') { // online: a guest joined the game in progress (PRD F7)
        this.net.addCue({ kind: 'state', state: 'playing' }); // (the guest waits in loading until then)
        this.net.addCue({ kind: 'notice', notice: 'joined', slot: slot });
        this.showOnlineNotice('joined', slot);
      }
      return player;
    },

    reservedSlot: function(controller) { // the slot an online guest chose in the lobby (undefined: the next free one - local)
      return (controller.kind === 'remote') ? this.online.joinSlots[controller.peerIndex] : undefined;
    },

    onGuestJoin: function(index, slot) { // online host: a guest who came during the game has loaded the level - join now, or once joining is possible (PRD F7)
      var controller;
      if (this.mode !== 'host')
        return;
      this.input.clearRemote(index);
      controller = this.input.remote(index);
      this.online.joinSlots[index] = slot;
      switch(Coop.Join.decide(this.current, this.team.levelExiting)) {
        case Coop.Join.DECISION.ACCEPT: this.joinPlayer(controller, slot); break;
        case Coop.Join.DECISION.HOLD:   if (!set_contains(this.pendingJoins, controller)) set_add(this.pendingJoins, controller); break;
      } // (reject: the game is over - everybody goes back to the lobby)
    },

    showOnlineNotice: function(kind, slot) { // "[name] joined" / "[name] left" (2 seconds)
      this.scoreboard.showNotice(Coop.Lobby.noticeText(kind, this.online.names[slot], slot));
    },

    isAssigned: function(controller) {
      var n, players = this.team.players;
      for(n = 0 ; n < players.length ; n++) {
        if (players[n].joined && (players[n].controller === controller))
          return true;
      }
      return false;
    },

    placePlayers: function(map) { // place everybody who is not spectating near the start, in slot order, without overlapping
      var n, p, players = this.team.players;
      this.team.levelExiting = false;
      this.team.exitingSlot  = null;
      for(n = 0 ; n < players.length ; n++) {
        p = players[n];
        if (p.joined)
          p.keys = DEBUG.KEYS || 0; // keys are reset for everybody (spectators too)
        if (p.joined && !p.spectating)
          map.occupy(null, null, p); // off the map until placed (so the players placed first don't collide with old positions)
      }
      for(n = 0 ; n < players.length ; n++) {
        p = players[n];
        if (p.joined && !p.spectating)
          p.startLevel(map, map.findFreeSpot(map.start.x, map.start.y, p));
      }
    },

    onload: function(event, previous, current, nlevel) {
      var level    = cfg.levels[nlevel],
          self     = this,
          onloaded = function() {
            var map;
            $('booting').hide();
            if (!self.is('loading') || (self.loadToken !== token))
              return; // (left the game, or loaded another level - e.g. the online guest was told to - while the image was loading)
            if (self.mode === 'guest')
              return self.onGuestLevelLoaded(new Map(nlevel, true));
            map = new Map(nlevel);
            self.net.onLevelLoaded(map, function() { if (self.is('loading') && (self.loadToken === token)) self.play(map); }); // online host: wait for the guests (UC6)
          },
          token = ++this.loadToken;
      if (!level.source)
        $('booting').show();
      this.loadLevelImage(level, onloaded);
    },

    loadLevelImage: function(level, callback) { // calls back once the level image has loaded (at once if it already has - e.g. it was preloaded)
      var image;
      if (level.source)
        return callback && callback();
      if (level.waiting) { // (still loading - e.g. preloading)
        if (callback)
          level.waiting.push(callback);
        return;
      }
      level.waiting = callback ? [callback] : [];
      image = Game.createImage(level.url + "?cachebuster=" + VERSION, { onload: function() {
        var n, waiting = level.waiting;
        level.source  = image; // (only once loaded - Map reads the pixels)
        level.waiting = null;
        for(n = 0 ; n < waiting.length ; n++)
          waiting[n]();
      }});
      image.onerror = function() { // (e.g. the network dropped while preloading) - a later load tries again
        var n, waiting = level.waiting;
        level.waiting = null;
        if (waiting && waiting.length) {
          console.error('cannot load ' + level.url + ' - trying again');
          setTimeout(function() { for(n = 0 ; n < waiting.length ; n++) game.loadLevelImage(level, waiting[n]); }, 1000);
        }
      };
    },

    preloadNextLevel: function(nlevel) { // shorter waits between levels (the host and every guest load it)
      if (cfg.levels[nlevel + 1])
        this.loadLevelImage(cfg.levels[nlevel + 1]);
    },

    onplay: function(event, previous, current, map) {
      this.map = map;
      this.preloadNextLevel(map.nlevel);
      if (this.mode === 'guest') { // the host places the players and saves the progress
        publish(EVENT.START_LEVEL, map); // (viewport, scoreboard and music)
        return;
      }
      this.net.addCue({ kind: 'state', state: 'playing' });
      this.placePlayers(map);
      this.saveLevel(map.nlevel);
      this.saveHighScore(); // a convenient place to save in-progress high scores without writing to local storage at 60fps
      publish(EVENT.START_LEVEL, map);
      if (map.level.help)
        this.help(map.level.help);
    },

    onwin:  function(event, previous, current) { this.net.addCue({ kind: 'state', state: 'won'  }); this.winlosefade(15000); if (this.mode !== 'guest') this.saveLevel(DUNGEON_ONE); },
    onlose: function(event, previous, current) { this.net.addCue({ kind: 'state', state: 'lost' }); this.winlosefade(10000); this.sounds.onGameOver(); if ((this.mode !== 'guest') && (this.map.nlevel > DUNGEON_ONE)) this.saveLevel(DUNGEON_ONE); }, // the next game starts over from Dungeon One (in training: from the same training level)

    onresume: function(event, previous, current) { this.net.addCue({ kind: 'state', state: 'playing' }); },

    winlosefade: function(duration) {
      var finish   = function()      { if (game.fader !== animator) return; game.fader = null; game.runner.canvas.fade(1); game.endGame(); }, // (not when the fade was stopped by leaving the online game - Animator.stop calls onComplete)
          animate  = function(value) { game.runner.canvas.fade(1 - value);         },
          animator = new Animator({ duration: duration, transition: Animator.tx.easeOut, onComplete: finish }).addSubject(animate);
      this.fader = animator;
      animator.play();
      game.viewport.zoomout(true);
    },

    endGame: function() { // after the game over/victory fade: back to the menu, or (online) everybody back to the lobby
      if (this.mode === 'local') {
        if (this.can('finish'))
          this.finish();
      }
      else if (this.can('backtolobby')) {
        this.backtolobby();
      }
    },

    onbeforequit: function(event, previous, current) {
      if (this.mode !== 'local')
        return false; // online: ESC (closing the room / leaving) comes with stage 4
      if (!confirm('Quit Game?'))
        return false;
    },

    onquit: function(event, previous, current) {
      this.finish();
    },

    onfinish: function(event, previous, current) {
      this.saveHighScore();
      this.leaveGame();
    },

    onbacktolobby: function(event, previous, current) {
      if (this.mode === 'host') {
        this.saveHighScore();
        if (this.online.session)
          this.online.session.endGame(); // (lobby_state: started = false - the guests go back too)
      }
      this.leaveGame();
    },

    leaveGame: function() { // the game is over (or the online room was left): nobody plays, local mode again
      var n, fader, players = this.team.players;
      if (this.mode !== 'local')
        this.sounds.stopAllMusic(); // (left an online game - e.g. the room closed: the level music must not go on in the lobby or the message)
      if (this.mode === 'guest')
        this.scoreboard.refreshHighScore(this.loadHighScore(), this.loadHighWho()); // (the guest showed the host's high score)
      set_clear(this.pendingJoins);
      for(n = 0 ; n < players.length ; n++) {
        if (players[n].joined)
          players[n].leave();
      }
      this.mode  = 'local';
      this.net   = Coop.NullNet;
      this.guest = null;
      this.online.confirm = false; // (the next game starts without the question)
      this.refreshOverlay();
      fader = this.fader;
      this.fader = null; // (first - stopping calls the fade's onComplete, which then does nothing)
      if (fader)
        fader.stop(); // (left the online room during the fade)
      this.viewport.zoomout(false);
      this.runner.canvas.fade(1);
      this.scoreboard.refreshSlots(players, Coop.ScoreboardState.MODE.MENU); // back to PRESS N TO START
      this.scoreboard.refreshNames(null);
      this.scoreboard.clearNotice();
    },

    //---------------------------------------------
    // ONLINE: CREATING/JOINING A ROOM AND THE LOBBY (PRD F7)
    //---------------------------------------------

    lobbyView: function() { // created on first use (DOM only - the tests replace Coop.LobbyView)
      var self = this;
      if (!this.online.view) {
        this.online.view = new Coop.LobbyView($('lobby'), {
          submit: function()     { self.submitOnlineForm();     },
          back:   function()     { if (self.can('cancel'))  self.cancel();  },
          select: function(slot) { self.selectCharacter(slot);  },
          copy:   function()     { self.copyInviteUrl();        },
          start:  function()     { self.startOnline();          },
          leave:  function()     { if (self.can('cancel'))  self.cancel();  },
          ok:     function()     { if (self.can('dismiss')) self.dismiss(); }
        }, Coop.config.UI, Coop.Lobby.CHARACTERS);
      }
      return this.online.view;
    },

    onenterjoining: function(event, previous, current, code) {
      this.online.mode = (event === 'host') ? 'host' : 'join';
      this.online.busy = false;
      this.lobbyView().showForm({ mode: this.online.mode, code: code || '', name: this.storage[NAME_STORAGE] || '', error: null });
    },

    submitOnlineForm: function() {
      var request, self = this, online = this.online, view = this.lobbyView(), values = view.formValues(),
          error = (online.mode === 'join') ? Coop.Lobby.codeError(values.code) : null,
          session;
      if (!this.is('joining') || online.busy)
        return;
      if (error)
        return view.setFormState(false, error);
      if (values.name.trim())
        this.storage[NAME_STORAGE] = values.name.trim();
      else
        delete this.storage[NAME_STORAGE];
      online.busy = true;
      view.setFormState(true);
      session = online.session = this.createSession(online.mode);
      request = (online.mode === 'host') ? session.createRoom(values.name) : session.joinRoom(values.code, values.name);
      request.then(function(result) {
        if ((online.session !== session) || !self.is('joining')) // went back while connecting
          return self.closeSession(session, online.mode);
        online.busy    = false;
        online.code    = result.code;
        online.myIndex = (online.mode === 'host') ? Coop.Protocol.PEER.HOST : result.index;
        online.state   = (online.mode === 'host') ? session.state() : session.lobbyState;
        self.joined();
      }, function(err) {
        if (online.session !== session)
          return;
        online.session = null;
        online.busy    = false;
        if (self.is('joining'))
          view.setFormState(false, Coop.Protocol.ERROR_TEXT[err.code] || Coop.Lobby.MESSAGE.CONNECTION_FAILED);
      });
    },

    createSession: function(mode) {
      var session, self = this, online = this.online,
          options = {
            url:            Coop.RELAY_URL,
            perf:           this.perf,  // (?perf=1: snapshot times, input delay, round trip to the host)
            getHighScore:   function()       { return self.loadHighScore(); },
            onLobbyState:   function(state)  { if (online.session === session) self.onLobbyState(state); },
            onSelectResult: function(result) { if ((online.session === session) && !result.ok && self.is('lobby')) self.lobbyView().flash(Coop.Lobby.MESSAGE.TAKEN); },
            onClosed:       function(reason) { if (online.session === session) self.onOnlineClosed(reason); },
            onInput:        function(index, flags, seq) { if (online.session === session) self.input.setRemote(index, flags, seq); },   // (host)
            onPeerLeft:     function(index)  { if (online.session === session) self.onGuestLeft(index); },                       // (host)
            onGuestJoin:    function(index, slot) { if (online.session === session) self.onGuestJoin(index, slot); },          // (host)
            onHostVisibility: function(hidden) { if (online.session === session) online.hostHidden = hidden; },             // (guest)
            onGameStart:    function(nlevel, highScore) { if (online.session === session) self.onGuestGameStart(nlevel, highScore); }, // (guest)
            onLevelLoad:    function(nlevel) { if (online.session === session) self.onGuestLevelLoad(nlevel); },                 // (guest)
            onCue:          function(cue, stale) { if (online.session === session) self.onGuestCue(cue, stale); }               // (guest)
          };
      session = (mode === 'host') ? new Coop.HostSession(options) : new Coop.GuestSession(options);
      return session;
    },

    closeSession: function(session, mode) {
      if (mode === 'host')
        session.close(); // (closes the room - every guest gets "the host left")
      else
        session.leave();
    },

    onenterlobby: function(event, previous, current) {
      var n, members = this.online.state ? this.online.state.members : [];
      this.online.cursor = 0;
      for(n = 0 ; n < members.length ; n++) {
        if ((members[n].index === this.online.myIndex) && (members[n].slot !== null))
          this.online.cursor = members[n].slot;
      }
      this.refreshLobby();
    },

    refreshLobby: function() {
      var online = this.online;
      if (this.is('lobby')) {
        this.lobbyView().showLobby({
          code: online.code,
          url:  Coop.Lobby.inviteUrl(location.href, online.code),
          view: Coop.Lobby.view(online.state, online.myIndex, online.cursor)
        });
      }
    },

    moveLobbyCursor: function(dir) {
      this.online.cursor = Coop.Lobby.moveCursor(this.online.cursor, dir);
      this.refreshLobby();
    },

    selectCharacter: function(slot) { // the host decides (the guest's choice is checked by the host - select_result)
      var online = this.online;
      if (!this.is('lobby') || !online.state)
        return;
      online.cursor = slot;
      if (online.mode === 'host') {
        if (!online.session.selectCharacter(slot).ok)
          this.lobbyView().flash(Coop.Lobby.MESSAGE.TAKEN);
      }
      else {
        online.session.selectCharacter(slot);
      }
      this.refreshLobby();
    },

    copyInviteUrl: function() {
      var view = this.lobbyView();
      if (this.is('lobby'))
        view.copy(Coop.Lobby.inviteUrl(location.href, this.online.code)).then(function() { view.flash('COPIED!'); }, function() { view.flash(Coop.Lobby.MESSAGE.COPY_MANUALLY, 5000); });
    },

    onLobbyState: function(state) {
      var n, members = state.members;
      this.online.state = state;
      for(n = 0 ; n < members.length ; n++) {
        if (members[n].slot !== null)
          this.online.names[members[n].slot] = members[n].name; // (not removed when the member leaves - the "left" notice comes later)
      }
      if ((this.mode === 'guest') && !state.started && !this.is('won') && !this.is('lost') && this.can('backtolobby'))
        this.backtolobby(); // the host went back to the lobby (a guest in won/lost goes back after its own fade)
      this.refreshLobby();
    },

    startOnline: function() { // the host starts the game for everybody in the lobby (PRD F6)
      var members, self = this, online = this.online;
      if (!this.is('lobby') || (online.mode !== 'host'))
        return;
      members = online.session.startGame(this.loadLevel());
      if (!members)
        return;
      this.mode = 'host';
      this.net  = online.session.net(function() { return self.snapshotSource(); }, TILE);
      this.lobbyView().clear();
      this.start(members);
    },

    snapshotSource: function() { // what HostNet sends (read right after draw - see Coop.SnapshotBuilder)
      var self = this, src = this.snapshotSrc || (this.snapshotSrc = {
        tile:   TILE,
        ackSeq: function(p) { return (p.controller && (p.controller.kind === 'remote')) ? self.input.ackSeq(p.controller.peerIndex) : 0; }
      });
      src.tick     = this.drawFrame;
      src.nlevel   = this.map.nlevel;
      src.viewport = this.viewport;
      src.lives    = this.team.lives;
      src.players  = this.team.players;
      src.entities = this.map.entities;
      src.slow     = this.is('lost') || this.is('won');
      return src;
    },

    onGuestLeft: function(index) { // online host: a guest left during the game - their character leaves, the game goes on (team lives unchanged)
      var n, p, players = this.team.players, controller = this.input.remote(index);
      this.input.clearRemote(index);
      if (set_contains(this.pendingJoins, controller))
        set_remove(this.pendingJoins, controller); // (left while waiting to join)
      delete this.online.joinSlots[index];       // (the peer index may be reused by the next guest)
      for(n = 0 ; n < players.length ; n++) {
        p = players[n];
        if (p.joined && (p.controller === controller)) {
          p.leave();
          this.net.addCue({ kind: 'notice', notice: 'left', slot: p.slot });
          this.showOnlineNotice('left', p.slot);
          if (this.map)
            this.map.unoccupy(p);
          if (this.team.levelExiting && (this.team.exitingSlot === p.slot) && this.is('playing'))
            this.nextLevel(); // (left while walking into the exit - the others would wait forever)
          else if (this.is('playing') && !this.team.over && this.teamRules.allSpectating()) {
            this.team.over = true;
            this.lose();
          }
        }
      }
    },

    //---------------------------------------------
    // ONLINE GUEST: FOLLOWING THE HOST'S GAME (PRD F6)
    //---------------------------------------------

    onGuestGameStart: function(nlevel, highScore) { // (the level comes with level_load)
      if ((this.mode === 'guest') && (this.is('won') || this.is('lost')))
        this.backtolobby(); // the host started the next game while this guest's (later) fade was still running
      if (!this.is('lobby') || (this.online.mode !== 'join'))
        return;
      this.mode  = 'guest';
      this.net   = Coop.NullNet;
      this.guest = {
        adapter: new Coop.PlayerViewAdapter(PLAYERS, function() { return Game.createCanvas(STILE + 2*FX.PLAYER_GLOW.border, STILE + 2*FX.PLAYER_GLOW.border); }),
        view:    Coop.Interpolator.createView(),
        map:     null,  // the level being loaded (background only)
        play:    false  // the host said 'playing' before the level was loaded
      };
      this.scoreboard.refreshHighScore(highScore, this.scoreboard.high.who); // the host's high score (raised by the scores in the snapshots)
      this.lobbyView().clear();
      this.start();
    },

    onGuestLevelLoad: function(nlevel) {
      if ((this.mode !== 'guest') || !cfg.levels[nlevel] || !this.can('load'))
        return;
      this.guest.map  = null;
      this.guest.play = false;
      this.load(nlevel);
    },

    onGuestLevelLoaded: function(map) {
      this.guest.map = map;
      this.online.session.sendLevelReady(map.nlevel);
      if (this.guest.play)
        this.play(map);
    },

    onGuestCue: function(cue, stale) { // a cue from the host, when the guest's (delayed) picture reaches it (stale: too old to play a sound/fx - e.g. the tab came back to the front)
      var fx;
      if (this.mode !== 'guest')
        return;
      if (cue.kind === 'sound') {
        if (!stale)
          this.sounds.playCueSound(cue.sound);
      }
      else if (cue.kind === 'fx') {
        fx = FX[Coop.Protocol.FX[cue.fx]];
        if (!stale && fx && this.map && this.canUpdate)
          this.map.addFx(cue.x, cue.y, fx, cue.delay); // (the guest's map is background only - its entities are these fx)
      }
      else if (cue.kind === 'music') {
        if (cfg.levels[this.online.session.nlevel])
          this.sounds.playCueMusic(cue.action, this.online.session.nlevel); // (even when stale - the music must follow the host)
      }
      else if (cue.kind === 'extraLife') {
        this.scoreboard.onExtraLife();
      }
      else if (cue.kind === 'notice') {
        this.showOnlineNotice(cue.notice, cue.slot);
      }
      else if (cue.kind === 'state') {
        if (cue.state === 'playing') {
          if (this.is('help'))
            this.resume();
          else if (this.is('loading') && this.guest.map)
            this.play(this.guest.map);
          else if (this.is('loading'))
            this.guest.play = true;
        }
        else if ((cue.state === 'lost') && this.can('lose')) {
          this.lose();
        }
        else if ((cue.state === 'won') && this.can('win')) {
          this.win();
        }
      }
      else if ((cue.kind === 'help') && this.is('playing') && cfg.levels[cue.nlevel] && cfg.levels[cue.nlevel].help) {
        this.help(cfg.levels[cue.nlevel].help);
      }
    },

    oncancel: function(event, previous, current) {
      this.leaveOnline();
    },

    leaveOnline: function() {
      var online = this.online, session = online.session;
      if (this.mode === 'host')
        this.saveHighScore(); // the host left (ESC, Y) or lost the room during a game - keep the scores so far (like a local ESC)
      if (this.mode !== 'local')
        this.leaveGame(); // (the room closed during a game)
      online.session = null;
      online.state   = null;
      online.code    = null;
      online.myIndex = null;
      online.busy    = false;
      online.names.length     = 0;
      online.joinSlots.length = 0;
      online.confirm    = false;
      online.hostHidden = false;
      if (session)
        this.closeSession(session, online.mode);
      if (online.view)
        online.view.clear();
    },

    onOnlineClosed: function(reason) { // the room closed (host left, idle) or the connection was lost
      this.leaveOnline();
      this.disconnect(Coop.Lobby.closedText(reason));
    },

    onenterdisconnected: function(event, previous, current, text) { this.lobbyView().showMessage(text); },
    onleavedisconnected: function(event, previous, current)       { this.lobbyView().clear();           },

    onenterhelp: function(event, previous, current, msg) {
      $('help').update(msg).show();
      if (this.mode === 'guest')
        return; // (the host's 'playing' cue resumes)
      this.net.addCue({ kind: 'help', nlevel: this.map.nlevel });
      setTimeout(this.autoresume.bind(this), 4000);
    },
    onleavehelp: function(event, previous, current)      { $('help').hide();                                                           },

    autoresume: function() {
      this.resumeHelp();
    },

    resumeHelpByKey: function() { // online: only the automatic resume (one player's key must not resume everybody's game)
      if (this.mode === 'local')
        this.resumeHelp();
    },

    onEscape: function() { // local: quit (confirm) / resume the help. Online: ask in the game screen - the game goes on (confirm() would stop everybody's game)
      if (this.mode !== 'local')
        this.online.confirm = !this.online.confirm;
      else if (this.is('playing'))
        this.quit();
      else if (this.is('help'))
        this.resumeHelp();
    },

    confirmLeave: function(yes) { // Y / N on "close the room?" (host) / "leave?" (guest)
      if ((this.mode === 'local') || !this.online.confirm)
        return;
      this.online.confirm = false;
      if (yes && this.can('leaveroom')) {
        this.leaveOnline(); // (first - it stops the level music. Host: closes the room - every guest gets "the host left". Guest: the host's game goes on without them)
        this.leaveroom();   // (then the menu plays its music)
      }
    },

    refreshOverlay: function() { // online: the confirmation, "the host's screen is hidden", "connection is unstable", and the host's "keep this tab in front"
      var online = this.online, session = online.session, text;
      if ((this.mode === 'local') && !this.voverlay && (this.vhostwarn === false))
        return; // (nothing shown - local play makes no garbage here)
      online.unstable = (this.mode === 'guest') && !!session && (this.is('playing') || this.is('help')) && session.stalled();
      text = Coop.Overlay.text({ mode: this.mode, confirm: online.confirm, hostHidden: online.hostHidden, unstable: online.unstable });
      if (text !== this.voverlay)
        this.showText(this.overlayDom || (this.overlayDom = $('overlay')), this.voverlay = text);
      if ((this.mode === 'host') !== this.vhostwarn)
        this.showText(this.hostwarnDom || (this.hostwarnDom = $('hostwarn')), (this.vhostwarn = (this.mode === 'host')) ? Coop.Overlay.TEXT.HOST_WARNING : null);
    },

    showText: function(dom, text) { // (text - not HTML)
      if (text) {
        dom.textContent = text;
        dom.show();
      }
      else {
        dom.hide();
      }
    },

    resumeHelp: function() { // (an online guest resumes when the host does)
      if (this.is('help') && (this.mode !== 'guest'))
        this.resume();
    },

    onenterstate: function(event, previous, current) {
      $('gauntlet').setClassName(current); // allow css switching based on FSM state
      this.canUpdate = this.is('playing') || this.is('lost') || this.is('won');
      this.canDraw   = this.is('playing') || this.is('lost') || this.is('won') || this.is('help');
    },

    //-----------------------
    // UPDATE/DRAW GAME LOOP
    //-----------------------

    update: function(frame) {
      var n, p, players;
      this.input.poll(); // every frame (gamepads must be polled, and gamepad START can start a game from the menu)
      this.refreshOverlay();
      if (this.mode === 'guest')
        return this.updateGuest(frame);
      if (!this.is('playing'))
        this.inputLive = false;
      if (this.canUpdate) {
        players = this.team.players;
        if (this.is('playing')) {
          this.joinPending();
          this.teamRules.update(); // spectators come back when the team has lives again (PRD F4)
          this.applyInputs();
        }
        this.scoreboard.update(); // (the EXTRA LIFE! notice counts down while the game runs)
        for(n = 0 ; n < players.length ; n++) { // in slot order (if 2 players reach the exit in the same frame, the lower slot wins)
          p = players[n];
          if (p.joined)
            p.update(frame, p, this.map, this.viewport);
        }
        this.map.update(      frame, null, this.map, this.viewport); // (entities no longer use the player argument - monsters choose their own target)
        this.viewport.update( frame, null, this.map, this.viewport); // (shared camera follows all the players - PRD F3)
      }
    },

    updateGuest: function(frame) { // the host simulates - the guest sends its buttons (when they change) and runs its own fx and notices
      if (this.online.session) {
        this.online.session.sendInput(this.is('playing') ? this.input.localFlags() : 0);
        this.online.session.perfPing(); // (?perf=1 only)
      }
      if (this.canUpdate && this.map) {
        this.scoreboard.update(); // (EXTRA LIFE! goes away after 2 seconds)
        this.map.update(frame, null, this.map, this.viewport); // the host's fx (the guest's map has no other entities)
      }
    },

    measureInputDelay: function(view) { // ?perf=1 guest: this picture shows the host's state after my inputs up to ackSeq
      var n, members = this.online.state ? this.online.state.members : [], slot = null;
      for(n = 0 ; n < members.length ; n++) {
        if (members[n].index === this.online.myIndex)
          slot = members[n].slot;
      }
      for(n = 0 ; n < view.playerCount ; n++) {
        if (view.players[n].slot === slot)
          this.perf.inputShown(view.players[n].ackSeq);
      }
    },

    applyInputs: function() {
      var n, p, state, players = this.team.players;
      if (!this.inputLive) {      // first frame back in 'playing' (after loading/help) - buttons released meanwhile
        this.input.syncAll();     // must not count as a released potion button
        this.inputLive = true;
      }
      for(n = 0 ; n < players.length ; n++) {
        p = players[n];
        if (p.joined && p.controller) { // (?players=N debug players have no controller)
          state = this.input.stateFor(p.controller);
          p.applyInput(state.current, state.nukeReleased());
        }
      }
    },

    draw: function(ctx, frame) {
      var n, p, players;
      if (this.mode === 'guest')
        return this.drawGuest(ctx, frame);
      this.drawFrame = frame;
      if (this.canDraw) {
        players = this.team.players;
        this.render.map(     ctx, frame, this.viewport, this.map);
        this.render.entities(ctx, frame, this.viewport, this.map.entities);
        for(n = 0 ; n < players.length ; n++) {
          p = players[n];
          if (p.visible())
            this.render.player(ctx, frame, this.viewport, p);
          if (p.joined)
            this.scoreboard.refreshPlayer(p);
        }
        this.scoreboard.refreshSlots(players, this.slotMode()); // PRESS START (online: WAITING) / SPECTATING (only changes the DOM when a slot changes)
        this.scoreboard.refreshNames((this.mode === 'local') ? null : this.online.names);
        this.scoreboard.refreshLives(this.team.lives);
        this.net.afterDraw(frame); // online host: a snapshot every 3 frames (reads what was just drawn - see Render.entities)
      }
      this.debugHeap(frame);
    },

    drawGuest: function(ctx, frame) { // online guest: the host's snapshots, about 100ms behind (docs/functional-design.md A5)
      var n, p, players, g = this.guest, view = g.view, session = this.online.session;
      if (!session || !session.interpolatedView(view)) // (also hands over the cues the picture has reached - they may change the state)
        return;
      if (!this.canDraw || (this.mode !== 'guest') || !this.map || (view.nlevel !== this.map.nlevel))
        return;
      this.followSnapshot(view.viewport);
      this.render.map(ctx, frame, this.viewport, this.map);
      this.render.statics(ctx, view.tick, this.viewport, session.statics());
      this.render.snapshot(ctx, this.viewport, view);
      this.render.entities(ctx, frame, this.viewport, this.map.entities); // the host's fx
      if (this.perf)
        this.measureInputDelay(view);
      players = g.adapter.update(view);
      for(n = 0 ; n < players.length ; n++) {
        p = players[n];
        if (p.visible())
          this.render.player(ctx, view.tick, this.viewport, p);
        if (p.joined)
          this.scoreboard.refreshPlayer(p);
      }
      this.scoreboard.refreshSlots(players, Coop.ScoreboardState.MODE.ONLINE);
      this.scoreboard.refreshNames(this.online.names);
      this.scoreboard.refreshLives(view.lives);
    },

    followSnapshot: function(vp) { // the guest's camera is the host's (including the zoom out after the game)
      var viewport = this.viewport;
      if (vp.w !== viewport.w) {
        viewport.w  = vp.w;
        viewport.h  = vp.w * (VIEWPORT.TH / VIEWPORT.TW);
        viewport.tw = viewport.w / TILE;
        viewport.th = viewport.h / TILE;
        this.runner.setSize(Math.round(viewport.w), Math.round(viewport.h));
      }
      viewport.x = vp.x;
      viewport.y = vp.y;
    },

    //------------------------
    // PUB/SUB EVENT HANDLING
    //------------------------

    onPlayerDeath: function(player) {
      this.teamRules.onPlayerDeath(player); // respawn on the spot if the team has lives left, otherwise spectate (GAME_OVER once everybody spectates)
    },

    onPlayerNuke:   function(player) { this.map.nuke(this.viewport, player); },
    onFxFinished:   function(fx)     { this.map.remove(fx); },

    onPlayerFire: function(player) {
      this.map.addWeapon(player.x, player.y, player.type.weapon, player.dir, player);
    },

    onMonsterFire: function(monster) {
      this.map.addWeapon(monster.x, monster.y, monster.type.weapon, monster.dir, monster);
    },

    onPlayerExiting: function(player, exit) {
      if (this.map.last)
        this.teamRules.onWin(); // (first, so that nothing changes from now on - not even an extra life from the final bonus)
      else
        this.teamRules.onPlayerExiting(player); // everybody else waits (frozen, invulnerable) until the next level
      player.addscore(this.map.level.score); // only the player who reached the exit gets the bonus
      if (this.map.last)
        this.win();
    },

    onPlayerExit: function(player) {
      if (!this.map.last)
        this.nextLevel();
    },

    onDoorOpening: function(door, speed) {
      var nextdoor;
      if (nextdoor = this.map.door(door.x-TILE, door.y))
        nextdoor.open(speed);
      if (nextdoor = this.map.door(door.x+TILE, door.y))
        nextdoor.open(speed);
      if (nextdoor = this.map.door(door.x, door.y-TILE))
        nextdoor.open(speed);
      if (nextdoor = this.map.door(door.x, door.y+TILE))
        nextdoor.open(speed);
    },

    onDoorOpen: function(door) {
      this.map.remove(door);
    },

    onTreasureCollected: function(treasure, player) {
      this.map.remove(treasure);
    },

    onWeaponCollide: function(weapon, entity) {
      var x = weapon.x + (entity.x ? (entity.x - weapon.x)/2 : 0),
          y = weapon.y + (entity.y ? (entity.y - weapon.y)/2 : 0);

      if (weapon.type.player && (entity.monster || entity.generator))
        entity.hurt(weapon.type.damage, weapon);
      else if (Coop.Collision.destroysTreasure(weapon, entity))
        this.map.remove(entity); // food, poison and potions can be shot (no score)
      else if (weapon.type.monster && entity.player)
        entity.hurt(weapon.type.damage, weapon);
      else if (weapon.type.monster && entity.monster)
        entity.hurt(1, weapon);

      this.map.addFx(x, y, FX.WEAPON_HIT);
      this.map.remove(weapon);
    },

    onPlayerCollide: function(player, entity) {
      if (entity.player) // bumped into another player - nothing happens (and Player.exit is a method, so dont mistake them for an exit below)
        return;
      if (entity.monster || entity.generator)
        entity.hurt(player.type.damage, player);
      else if (entity.treasure)
        player.collect(entity);
      else if (entity.door && player.keys && entity.open())
        player.keys--;
      else if (entity.exit)
        player.exit(entity);
    },

    onMonsterCollide: function(monster, entity) {
      if (entity.player && entity.vulnerable()) { // (no selfharm against invulnerable or waiting players - cant use them to kill monsters)
        entity.hurt(monster.type.damage, monster);
        if (monster.type.selfharm)
          monster.hurt(monster.type.selfharm, monster);
      }
    },

    onMonsterDeath: function(monster, by, nuke) {
      if (by)
        by.addscore(monster.type.score);
      this.map.addMultipleFx(3, monster, FX.MONSTER_DEATH, TILE/2, nuke ? FPS/2 : FPS/6);
      this.map.remove(monster);
    },

    onGeneratorDeath: function(generator, by) {
      if (by)
        by.addscore(generator.type.score);
      this.map.addMultipleFx(20, generator, FX.GENERATOR_DEATH, TILE, FPS/2);
      this.map.remove(generator);
    },

    //------
    // MISC
    //------

    saveLevel: function(nlevel) { this.storage[STORAGE.NLEVEL] = nlevel;             },
    loadLevel: function()       { return to.number(this.storage[STORAGE.NLEVEL], 1); },
    nextLevel: function()       { var n = this.map.nlevel + 1; this.load(n >= cfg.levels.length ? 1                     : n); },
    prevLevel: function()       { var n = this.map.nlevel - 1; this.load(n <= 0                 ? cfg.levels.length - 1 : n); },

    loadHighScore: function() { return to.number(this.storage[STORAGE.SCORE], 10000); },
    loadHighWho:   function() { return this.storage[STORAGE.WHO];                     },

    saveHighScore: function() {
      var n, p, best = null, players = this.team.players;
      for(n = 0 ; n < players.length ; n++) {
        p = players[n];
        if (p.joined && (!best || (p.score > best.score)))
          best = p;
      }
      if (best && (best.score > this.loadHighScore())) {
        this.storage[STORAGE.SCORE] = best.score;
        this.storage[STORAGE.WHO]   = best.type.name;
      }
    },

    debugWall:  function(back) { DEBUG.WALL  = (DEBUG.WALL  || this.map.level.wall)  + (back ? -1 : 1); if (DEBUG.WALL  > WALL.MAX)  DEBUG.WALL  = WALL.MIN;  if (DEBUG.WALL  < WALL.MIN)  DEBUG.WALL  = WALL.MAX;  console.log("WALL = "  + DEBUG.WALL);  this.map.background = null; },
    debugFloor: function(back) { DEBUG.FLOOR = (DEBUG.FLOOR || this.map.level.floor) + (back ? -1 : 1); if (DEBUG.FLOOR > FLOOR.MAX) DEBUG.FLOOR = FLOOR.MIN; if (DEBUG.FLOOR < FLOOR.MIN) DEBUG.FLOOR = FLOOR.MAX; console.log("FLOOR = " + DEBUG.FLOOR); this.map.background = null; },
    debugGrid:  function()     { DEBUG.GRID = !DEBUG.GRID;  this.map.background = null; },

    debugHeap: function(frame) {
      if (DEBUG.HEAP && window.performance && window.performance.memory && window.performance.memory.usedJSHeapSize) {
        var mb = Math.round(window.performance.memory.usedJSHeapSize/(1024*1024));
        if (mb < this.lastmb) {
          console.log("garbage collected from " + this.lastmb + " to " + mb + " = " + (this.lastmb - mb) + " MB in " + (frame - (this.lastgb||0)) + " frames");
          this.lastgb = frame;
        }
        this.lastmb = mb;
      }
    },

    checkCoopConfig: function() {
      if ((typeof Coop === 'undefined') || !Coop.config || !Coop.TeamRules || !Coop.Targeting || !Coop.Collision || !Coop.Camera || !Coop.Spawn || !Coop.InputState || !Coop.Join || !Coop.InputManager || !Coop.ScoreboardState || !Coop.NullNet || !Coop.Interpolator || !Coop.PlayerViewAdapter)
        throw new Error("js/coop/*.js must be loaded before js/gauntlet.js (see index.html)");
      var config = Coop.config;
      if ((config.FPS !== FPS) || (config.TILE !== TILE) || (config.VIEWPORT.TW !== VIEWPORT.TW) || (config.VIEWPORT.TH !== VIEWPORT.TH))
        console.error("Coop.config (FPS/TILE/VIEWPORT) does not match gauntlet.js constants");
      this.setupCueTables();
    },

    setupCueTables: function() { // the SOUND/FX numbers of the online cues must name real sounds/fx (docs/architecture.md). Each FX type gets its number (cueFx - the sounds get theirs in Sounds)
      var n, ids = cfg.sounds.map(function(sound) { return sound.id; });
      for(n = 0 ; n < Coop.Protocol.SOUND.length ; n++) {
        if (ids.indexOf(Coop.Protocol.SOUND[n]) < 0)
          console.error("Coop.Protocol.SOUND: unknown sound " + Coop.Protocol.SOUND[n]);
      }
      for(n = 0 ; n < Coop.Protocol.FX.length ; n++) {
        if (FX[Coop.Protocol.FX[n]])
          FX[Coop.Protocol.FX[n]].cueFx = n;
        else
          console.error("Coop.Protocol.FX: unknown fx " + Coop.Protocol.FX[n]);
      }
    },

    clean: function(storage) {
      if (DEBUG.RESET || (storage[STORAGE.VERSION] != VERSION)) {
        for(var key in STORAGE)
          delete storage[STORAGE[key]];
        storage[STORAGE.VERSION] = VERSION;
      }
      return storage;
    }

  };

  //===========================================================================
  // THE MAP
  //===========================================================================

  var Map = Class.create({

    initialize: function(nlevel, backgroundOnly) { // backgroundOnly: the online guest (walls and floor only - the host sends the entities)
      this.setupLevel(nlevel, backgroundOnly);
    },

    cell: function(x, y) {
      return this.cells[p2t(x) + (p2t(y) * this.tw)];
    },

    door: function(x, y) {
      var obj = this.cell(x,y).occupied[0];  // optimization - we know doors will always be first (and only) entity in a cell
      return obj && obj.door ? obj : null;
    },

    tpos: { }, // a persistent intermediate object to avoid GC allocations (caller is responsible for using result immediately and not hanging on to a reference)

    trymove: function(entity, dir, speed, ignore, dryrun) {
      var collision;
      this.tpos.x = entity.x + (isLeft(dir) ? -speed : isRight(dir) ? speed : 0);
      this.tpos.y = entity.y + (isUp(dir)   ? -speed : isDown(dir)  ? speed : 0);
      collision = this.occupied(this.tpos.x + entity.cbox.x, this.tpos.y + entity.cbox.y, entity.cbox.w, entity.cbox.h, ignore || entity, entity);
      if (!collision && !dryrun) {
        this.occupy(this.tpos.x, this.tpos.y, entity);
      }
      return collision;
    },

    canmove: function(entity, dir, speed, ignore) {
      if (false === this.trymove(entity, dir, speed, ignore, true))
        return this.tpos; // caller is responsible for using result immediately and NOT holding a reference to the object
      else
        return false;
    },

    occupy: function(x, y, obj) {

      // always move, assume caller took care to avoid collisions
      obj.x = x;
      obj.y = y;

      // for temporal objects (weapons, fx, etc) that dont need collision detection we're done.
      if (obj.temporal)
        return;

      var c, max, cell, before = obj.cells, after = this.overlappingCells(x, y, TILE, TILE);

      // optimization - if overlapping cells are same as they were before then bail out early
      if ((before.length === after.length)                  && 
          (                       (before[0] === after[0])) &&
          ((before.length < 2) || (before[1] === after[1])) &&
          ((before.length < 3) || (before[2] === after[2])) &&
          ((before.length < 4) || (before[3] === after[3]))) {
        return;
      }

      // otherwise remove object from previous cells that are no longer occupied
      for(c = 0, max = before.length ; c < max ; c++) {
        cell = before[c];
        if (!set_contains(after, cell))
          set_remove(cell.occupied, obj);
      }

      // and add object to new cells that were not previously occupied
      for(c = 0, max = after.length ; c < max ; c++) {
        cell = after[c];
        if (!set_contains(before, cell))
          set_add(cell.occupied, obj);
      }

      // and remember for next time
      set_copy(before, after);

      return obj;
    },

    unoccupy: function(obj) { // remove from collision cells but keep position (e.g. spectating player), safe to call twice
      var c, max, cell;
      for(c = 0, max = obj.cells.length ; c < max ; c++) {
        cell = obj.cells[c];
        if (set_contains(cell.occupied, obj)) // set_remove would remove the wrong item if obj was missing
          set_remove(cell.occupied, obj);
      }
      set_clear(obj.cells); // otherwise occupy() at the same position would bail out early and never re-add obj to its cells
    },

    findFreeSpot: function(x, y, entity) { // nearest tile position (in pixels) where entity does not collide with anything
      var self = this,
          spot = Coop.Spawn.findFreeSpot(p2t(x), p2t(y), Coop.config.TEAM.SPAWN_SEARCH_RADIUS, function(tx, ty) {
            if ((tx < 0) || (ty < 0) || (tx >= self.tw) || (ty >= self.th))
              return false;
            return !self.occupied(t2p(tx) + entity.cbox.x, t2p(ty) + entity.cbox.y, entity.cbox.w, entity.cbox.h, entity);
          });
      return { x: t2p(spot.tx), y: t2p(spot.ty) };
    },

    overlappingCells: function(x, y, w, h) {

      var cells = _overlappingCells.getcells();

      if ((x === null) || (y === null))
        return cells;

      x = Math.floor(x); // ensure working in integer math in this function to avoid floating point errors giving us the wrong cells
      y = Math.floor(y);

      var nx = ((x%TILE) + w) > TILE ? 1 : 0,
          ny = ((y%TILE) + h) > TILE ? 1 : 0;

      set_add(cells,   this.cell(x,        y));
      if (nx > 0)
        set_add(cells, this.cell(x + TILE, y));
      if (ny > 0)
        set_add(cells, this.cell(x,        y + TILE));
      if ((nx > 0) && (ny > 0))
        set_add(cells, this.cell(x + TILE, y + TILE));

      return cells;

    },

    occupied: function(x, y, w, h, ignore, mover) {

      var cells   = this.overlappingCells(x, y, w, h),
          checked = _occupied.getchecked(), // avoid checking against the same item multiple times (if that item spans multiple cells)
          players = game.team.players,
          cell, item, p,
          c, nc = cells.length,
          i, ni;

      // have to check for any player FIRST, so even if player is near a wall or other monster he will still get hit (otherwise its possible to use monsters as semi-shields against other monsters)
      // (which players can be hit by the mover is decided by Coop.Collision - e.g. player weapons pass through all players)
      for(i = 0, ni = players.length ; i < ni ; i++) {
        p = players[i];
        if (!Coop.Collision.skipPlayer(mover, ignore, p) && overlapEntity(x, y, w, h, p))
          return p;
      }

      // now loop again checking for walls and other entities
      for(c = 0 ; c < nc ; c++) {
        cell = cells[c];
        if (cell.wall !== undefined)
          return true;
        for(i = 0, ni = cell.occupied.length ; i < ni ; i++) {
          item = cell.occupied[i];
          if ((item != ignore) && !item.player && !set_contains(checked, item)) { // players were already checked above
            set_add(checked, item);
            if (overlapEntity(x, y, w, h, item))
              return item;
          }
        }
      }

      return false;
    },

    //-------------------------------------------------------------------------

    nuke: function(viewport, player) {
      var n, max, entity, distance, limit = TILE*player.type.magic;
      for(n = 0, max = this.entities.length ; n < max ; n++) {
        entity = this.entities[n];
        if (entity.monster && entity.active) {
          distance = Math.max(Math.abs(player.x - entity.x), Math.abs(player.y - entity.y)); // rough, but fast, approximation for slower, sqrt(x*x + y*y)
          if (distance < limit)
            entity.hurt(player.type.magic * (1 - distance/limit), player, true);
        }
      }
    },

    //-------------------------------------------------------------------------

    update: function(frame, player, map, viewport) {
      var n, max, entity;
      for(n = 0, max = this.entities.length ; n < max ; n++) {
        entity = this.entities[n];
        if (entity.active && entity.update)
          entity.update(frame, player, map, viewport);
      }
    },

    //-------------------------------------------------------------------------

    setupLevel: function(nlevel, backgroundOnly) {

      var level  = cfg.levels[nlevel],
          source = level.source,
          tw     = source.width,
          th     = source.height,
          self   = this;

      this.nlevel   = nlevel;
      this.level    = level;
      this.last     = nlevel === (cfg.levels.length-1);
      this.tw       = tw;
      this.th       = th;
      this.w        = tw * TILE;
      this.h        = th * TILE;
      this.start    = null;
      this.cells    = [];
      this.entities = [];
      this.pool     = { weapons: [], monsters: [], fx: [] }

      function is(pixel, type) { return ((pixel & PIXEL.MASK.TYPE) === type); };
      function type(pixel)     { return  (pixel & PIXEL.MASK.EXHIGH) >> 4;    };

      function isnothing(pixel)      { return is(pixel, PIXEL.NOTHING);   };
      function iswall(pixel)         { return is(pixel, PIXEL.WALL);      };
      function isstart(pixel)        { return is(pixel, PIXEL.START);     };
      function isdoor(pixel)         { return is(pixel, PIXEL.DOOR);      }; 
      function isexit(pixel)         { return is(pixel, PIXEL.EXIT);      };
      function isgenerator(pixel)    { return is(pixel, PIXEL.GENERATOR); };
      function ismonster(pixel)      { return is(pixel, PIXEL.MONSTER);   };
      function istreasure(pixel)     { return is(pixel, PIXEL.TREASURE);  };
      function walltype(tx,ty,map)   { return (iswall(map.pixel(tx,   ty-1)) ? 1 : 0) | (iswall(map.pixel(tx+1, ty))   ? 2 : 0) | (iswall(map.pixel(tx,   ty+1)) ? 4 : 0) | (iswall(map.pixel(tx-1, ty))   ? 8 : 0); };
      function shadowtype(tx,ty,map) { return (iswall(map.pixel(tx-1, ty))   ? 1 : 0) | (iswall(map.pixel(tx-1, ty+1)) ? 2 : 0) | (iswall(map.pixel(tx,   ty+1)) ? 4 : 0); };
      function doortype(tx,ty,map)   { return iswall(map.pixel(tx, ty-1)) || isdoor(map.pixel(tx, ty-1)) ? DOOR.VERTICAL : DOOR.HORIZONTAL; };

      Game.parseImage(source, function(tx, ty, pixel, map) {

        var cell, x = t2p(tx),
                  y = t2p(ty),
                  n = tx + (ty * tw);

        self.cells[n] = cell = { occupied: [] };

        if (isstart(pixel))
          self.start = { x: x, y: y }

        if (iswall(pixel))
          cell.wall = walltype(tx, ty, map);
        else if (isnothing(pixel))
          cell.nothing = true;
        else
          cell.shadow = shadowtype(tx, ty, map);

        if (backgroundOnly)
          return;
        if (isexit(pixel))
          self.addExit(x, y, DOOR.EXIT);
        else if (isdoor(pixel))
          self.addDoor(x, y, doortype(tx,ty,map));
        else if (isgenerator(pixel))
          self.addGenerator(x, y, MONSTERS[type(pixel) < MONSTERS.length ? type(pixel) : 0]);
        else if (istreasure(pixel))
          self.addTreasure(x, y, TREASURES[type(pixel) < TREASURES.length ? type(pixel) : 0]);
        else if (ismonster(pixel))
          self.addMonster(x, y, MONSTERS[type(pixel) < MONSTERS.length ? type(pixel) : 0]);
      });

    },

    //-------------------------------------------------------------------------

    addGenerator: function(x, y, type)             { return DEBUG.NOGENERATORS ? null : this.add(x, y, Generator, null,               type);             },
    addTreasure:  function(x, y, type)             { return DEBUG.NOTREASURE   ? null : this.add(x, y, Treasure,  null,               type);             },
    addDoor:      function(x, y, type)             { return DEBUG.NODOORS      ? null : this.add(x, y, Door,      null,               type);             },
    addExit:      function(x, y, type)             { return DEBUG.NOEXITS      ? null : this.add(x, y, Exit,      null,               type);             },
    addWeapon:    function(x, y, type, dir, owner) { return DEBUG.NOWEAPONS    ? null : this.add(x, y, Weapon,    this.pool.weapons,  type, dir, owner); },
    addMonster:   function(x, y, type, generator)  { return DEBUG.NOMONSTERS   ? null : this.add(x, y, Monster,   this.pool.monsters, type, generator);  },
    addFx:        function(x, y, type, delay)      { recordFx(x, y, type, delay); return DEBUG.NOFX ? null : this.add(x, y, Fx, this.pool.fx, type, delay); }, // (online host: the guests play the fx too)

    add: function(x, y, klass, pool) {
      var cfunc, entity, args = [].slice.call(arguments, 4);
      if (pool && pool.length) {
        entity = pool.pop();
        entity.initialize.apply(entity, args);
        entity.gen = ((entity.gen || 0) + 1) & 0xFF; // reused: a different monster/weapon from the guest's point of view (no interpolation between them)
      }
      else {
        cfunc  = klass.bind.apply(klass, [null].concat(args)); // sneaky way to use Function.apply(args) on a constructor
        entity = new cfunc();
        entity.pool  = pool;           // entities track which pool they belong to (if any)
        entity.cells = [];             // entities track which cells they currently occupy
        this.entities.push(entity);
      }
      this.occupy(x, y, entity);
      entity.active = true;
      return entity;
    },

    remove: function(obj) {
      obj.active = false;
      this.occupy(null, null, obj);
      if (obj.pool)
        obj.pool.push(obj);
    },

    addMultipleFx: function(count, target, type, d, dt) {
      var n, x, y, collision;
      this.addFx(target.x, target.y, type);
      for(n = 0 ; n < 1000 ; n++) {
        x = target.x + Game.Math.randomInt(-d, d);
        y = target.y + Game.Math.randomInt(-d, d);
        collision = this.occupied(x, y, TILE, TILE, target);
        if (collision !== true) { // allow it unless its explicitly a wall
          this.addFx(x, y, type, Game.Math.randomInt(0, dt));
          if (--count === 0)
            break;
        }
      }
    }

  }); // Map

  //===========================================================================
  // MONSTERS
  //===========================================================================

  var Monster = Class.create({

    initialize: function(type, generator) {
      this.generator  = generator;
      this.type       = type;
      this.dir        = Game.Math.randomInt(0, 7); // start off in random direction, will quickly target player instead
      this.health     = type.health;
      this.thinking   = 0;
      this.travelling = 0;
      this.reloading  = 0;
      this.dx         = Game.Math.randomInt(-2, 2);  // a little random offset to break up lines of monsters
      this.dy         = Game.Math.randomInt(-4, 0);  // (ditto)
      this.df         = Game.Math.randomInt(0, 100); // a little random frame offset to keep monster animations out-of-sync
    },

    monster: true,
    cbox:    CBOX.MONSTER,

    update: function(frame, player, map, viewport) {

      // dont bother trying to update monsters that are far away (a double viewport away)
      if (viewport.outside(this.x - viewport.w, this.y - viewport.h, 2*viewport.w, 2*viewport.h))
        return;

      // keep reloading (if applicable)
      this.reloading = countdown(this.reloading);

      // dont bother trying to update a monster that is still 'thinking'
      if (this.thinking && --this.thinking)
        return;

      // chase the nearest player that can be attacked, otherwise move away from the nearest visible one (PRD F1)
      var players = game.team.players,
          target  = Coop.Targeting.nearestActive(players, this.x, this.y) || Coop.Targeting.nearestVisible(players, this.x, this.y);
      if (!target)
        return; // everybody is spectating (the game is about to be lost)

      // am i going towards a live player, or AWAY from a dead one, if away, my speed should be slow (the player is dead, I'm no longer interested in him)
      var away  = !target.active(),
          speed = away ? 1 : this.type.speed;

      // let travelling monsters travel
      if (this.travelling > 0)
        return this.step(map, target, this.dir, speed, countdown(this.travelling), !away);

      // otherwise find a new direction
      var dirs, n, max;
      dirs = PREFERRED_DIRECTIONS[this.directionTo(target, away)];
      for(n = 0, max = dirs.length ; n < max ; n++) {
        if (this.step(map, target, dirs[n], speed, n < 2 ? 0 : this.type.travelling * (n-2), !away))
          return;
      }

    },

    step: function(map, target, dir, speed, travelling, allowfire) {
      var collision = map.trymove(this, dir, speed);
      if (!collision) {
        this.dir = dir;
        if (allowfire && this.type.weapon && this.fire(map, target)) {
          this.thinking   = this.type.thinking;
          this.travelling = 0;
        }
        else {
          this.thinking   = 0;
          this.travelling = travelling;
        }
        return true;
      }
      else if (collision.player) {
        publish(EVENT.MONSTER_COLLIDE, this, collision);
        return true;
      }

      // if we couldn't move in that direction at full speed, try a baby step before giving up
      if (speed > 1)
        return this.step(map, target, dir, 1, travelling, allowfire);

      this.thinking   = this.type.thinking;
      this.travelling = 0;
      return false;
    },

    fire: function(map, target) {
      var dx, dy, dd;
      if (this.type.weapon) {
        if (!this.reloading) {
          dx = Math.abs(p2t(this.x) - p2t(target.x));
          dy = Math.abs(p2t(this.y) - p2t(target.y));
          dd = Math.abs(dx-dy);
          if (((dx < 2) && isVertical(this.dir))   ||
              ((dy < 2) && isHorizontal(this.dir)) ||
              ((dd < 2) && isDiagonal(this.dir))) {
            this.reloading = this.type.weapon.reload;
            publish(EVENT.MONSTER_FIRE, this);
            return true;
          }
        }
      }
      return false;
    },

    hurt: function(damage, by, nuke) {
      if ((by.weapon && this.type.canbeshot) || (by.player && this.type.canbehit) || (by == this) || nuke) {
        this.health = Math.max(0, this.health - damage);
        if (this.health === 0)
          this.die(by.player ? by : by.weapon && by.type.player ? by.owner : null, nuke);
      }
    },

    die: function(by, nuke) {
      if (this.generator)
        this.generator.remove(this);
      publish(EVENT.MONSTER_DEATH, this, by, nuke);
    },

    directionTo: function(target, away) {

      var up    = target.y < this.y - this.type.speed,
          down  = target.y > this.y + this.type.speed,
          left  = target.x < this.x - this.type.speed,
          right = target.x > this.x + this.type.speed;

      if (up && left)
        return away ? DIR.DOWNRIGHT : DIR.UPLEFT;
      else if (up && right)
        return away ? DIR.DOWNLEFT : DIR.UPRIGHT;
      else if (down && left)
        return away ? DIR.UPRIGHT : DIR.DOWNLEFT;
      else if (down && right)
        return away ? DIR.UPLEFT : DIR.DOWNRIGHT;
      else if (up)
        return away ? DIR.DOWN : DIR.UP;
      else if (down)
        return away ? DIR.UP : DIR.DOWN;
      else if (left)
        return away ? DIR.RIGHT : DIR.LEFT;
      else if (right)
        return away ? DIR.LEFT : DIR.RIGHT;
      else
        return this.dir;
    },

    onrender: function(frame) {
      if (this.type.invisibility && ((frame+this.df)%(this.type.invisibility.on + this.type.invisibility.off) < this.type.invisibility.on))
        return false;

      this.frame = this.dir + (8 * animate(frame + this.df, this.type.fpf, this.type.frames));
    }

  });

  //===========================================================================
  // GENERATORS
  //===========================================================================

  var Generator = Class.create({

    initialize: function(mtype) {
      this.mtype   = mtype;
      this.type    = mtype.generator;
      this.health  = this.type.health;
      this.pending = 0;
      this.count   = 0;
    },

    generator: true,
    cbox:      CBOX.FULL,

    update: function(frame, player, map, viewport) {
      var pos;
      if ((this.count < this.type.max) && (--this.pending <= 0)) {
        pos = map.canmove(this, Game.Math.randomInt(0,7), TILE);
        if (pos) {
          map.addMonster(pos.x, pos.y, this.mtype, this);
          this.count++;
          this.pending = Game.Math.randomInt(1, this.type.speed);
        }
      }
    },

    hurt: function(damage, by) {
      this.health = Math.max(0, this.health - damage);
      if (this.health === 0)
        this.die(by.player ? by : by.weapon && by.type.player ? by.owner : null);
    },

    die: function(by) {
      publish(EVENT.GENERATOR_DEATH, this, by);
    },

    remove: function(monster) {
      this.count--;
    },

    onrender: function(frame) {
      this.frame = (2 - Math.floor(3 * (this.health / (this.type.health + 1))));
    }

  });

  //===========================================================================
  // WEAPONS
  //===========================================================================

  var Weapon = Class.create({

    initialize: function(type, dir, owner) {
      this.type  = type;
      this.dir   = dir;
      this.owner = owner;
    },

    weapon:   true,
    temporal: true,
    cbox:     CBOX.WEAPON,

    update: function(frame, player, map, viewport) {
      var collision = map.trymove(this, this.dir, this.type.speed, this.owner);
      if (collision) {
        this.owner.reloading = countdown(this.owner.reloading, this.type.reload/2); // speed up reloading process if previous weapon hit something, makes player feel powerful
        publish(EVENT.WEAPON_COLLIDE, this, collision);
      }
    },

    onrender: function(frame) {
      this.frame = this.type.rotate ? animate(frame, this.type.fpf, 8) : this.dir;
    }

  });

  //===========================================================================
  // TREASURE
  //===========================================================================

  var Treasure = Class.create({

    initialize: function(type) {
      this.type = type;
    },

    treasure: true,
    cbox: CBOX.FULL,

    onrender: function(frame) {
      this.frame = animate(frame, this.type.fpf, this.type.frames);
    }

  });

  //===========================================================================
  // DOOR
  //===========================================================================

  var Door = Class.create({

    initialize: function(type) {
      this.type =  type;
      this.dx   = -type.dx;
      this.dy   = -type.dy;
      this.dw   =  type.dx*3;
      this.dh   =  type.dy;
    },

    door:  true,
    cbox:  CBOX.FULL,

    update: function(frame, player, map, viewport) {
      if (this.opening && (--this.opening === 0)) {
        publish(EVENT.DOOR_OPEN, this);
      }
    },

    open: function(speed) {
      if (!this.opening) {
        this.opening = (speed || 0) + this.type.speed;
        publish(EVENT.DOOR_OPENING, this, this.opening);
        return true;
      }
    }

  });

  //===========================================================================
  // EXIT
  //===========================================================================

  var Exit = Class.create({

    initialize: function(type) {
      this.type = type;
    },

    exit: true,
    cbox: CBOX.FULL

  });

  //===========================================================================
  // FX
  //===========================================================================

  var Fx = Class.create({

    initialize: function(type, delay) {
      this.type  = type;
      this.start = null;
      this.delay = delay || 0;
    },

    fx:       true,
    temporal: true,

    update: function(frame, player, map, viewport) {
      if (this.delay && --this.delay)
        return;
      this.start = this.start || frame; 
      this.frame = animate(frame - this.start, this.type.fpf, this.type.frames + 1);
      if (this.frame === this.type.frames)
        publish(EVENT.FX_FINISHED, this);
    },

    onrender: function(frame) {
      if (this.delay)
        return false;
    }

  });

  //===========================================================================
  // THE PLAYER
  //===========================================================================

  var Player = Class.create({

    initialize: function(slot) {
      this.slot       = slot; // 0-3, matches the index in game.team.players (and the character in PLAYERS)
      this.joined     = false;
      this.spectating = false;
      this.x          = null; // not on the map until placed at the start of a level
      this.y          = null;
      this.canvas     = Game.createCanvas(STILE + 2*FX.PLAYER_GLOW.border, STILE + 2*FX.PLAYER_GLOW.border);
      this.ctx        = this.canvas.getContext('2d');
      this.cells      = []; // entities track which cells they currently occupy
    },

    player: true,
    cbox:   CBOX.PLAYER,

    active:     function() { return this.joined && !this.dead && !this.exiting && !this.frozen; },
    vulnerable: function() { return this.active() && !this.invulnerableFrames;                  }, // invulnerable for 2 seconds after respawning
    visible: function() { return this.joined && !this.spectating;            }, // on the map (alive, exiting, or the last player lying dead)

    join: function(type, controller) {
      this.controller = controller || null; // ControllerRef from Coop.InputManager (null: no input, e.g. ?players=N debug players)
      this.x          = null;               // off the map until placed
      this.y          = null;
      this.type       = type;
      this.joined     = true;
      this.spectating = false;
      this.dead       = false;
      this.exiting    = false;
      this.frozen     = false; // waiting while another player is exiting the level (or after winning)
      this.invulnerableFrames = 0;
      this.nextExtraLifeAt    = Coop.config.TEAM.EXTRA_LIFE_SCORE;
      this.firing     = false;
      this.moving     = {};
      this.reloading  = 0;
      this.hurting    = 0;
      this.healing    = 0;
      this.keys       = DEBUG.KEYS    || 0;
      this.potions    = DEBUG.POTIONS || 0;
      this.score      = 0;
      this.dir        = Game.Math.randomInt(0, 7);
      this.health     = type.health;
      publish(EVENT.PLAYER_JOIN, this);
    },

    leave: function() {
      this.joined = false;
      publish(EVENT.PLAYER_LEAVE, this);
    },

    startLevel: function(map, pos) { // called by game.placePlayers (in slot order) at the start of each level
      map.occupy(pos.x, pos.y, this);
      this.dead    = false;
      this.exiting = false;
      this.frozen  = false;
      this.invulnerableFrames = 0;
    },

    respawn: function(x, y) { // called by Coop.TeamRules (team lives) - keys, potions and score are kept
      this.dead       = false;
      this.spectating = false;
      this.frozen     = false;
      this.health     = this.type.health;
      this.hurting    = 0;
      this.invulnerableFrames = Coop.config.TEAM.RESPAWN_INVULNERABLE_FRAMES;
      game.map.occupy(x, y, this); // (always - a spectator has no cells, see Map.unoccupy)
    },

    spectate: function() { // called by Coop.TeamRules when the team has no lives left - keep position, but stop colliding
      this.dead       = true;
      this.spectating = true;
      game.map.unoccupy(this);
    },

    update: function(frame, player, map, viewport) {

      if (this.dead)
        return;

      if (this.exiting) {
        if (--this.exiting.count === 0)
          publish(EVENT.PLAYER_EXIT, this);
        return;
      }

      if (this.frozen) { // waiting for another player to exit the level (the hurt/heal glow still fades)
        this.hurting = countdown(this.hurting);
        this.healing = countdown(this.healing);
        return;
      }

      this.invulnerableFrames = countdown(this.invulnerableFrames);
      this.autohurt(frame);

      this.hurting   = countdown(this.hurting);
      this.healing   = countdown(this.healing);
      this.reloading = countdown(this.reloading);

      if (this.firing) {
        if (!this.reloading) {
          this.reloading = this.type.weapon.reload;
          publish(EVENT.PLAYER_FIRE, this);
        }
        return; // can't fire and move at same time
      }

      if (is.invalid(this.moving.dir))
        return;

      var d, dmax, dir, collision,
          directions = SLIDE_DIRECTIONS[this.moving.dir];

      for(d = 0, dmax = directions.length ; d < dmax ; d++) {
        dir = directions[d];
        if (!this.fitsOnScreen(dir, map, viewport))
          continue; // shared camera: dont move anybody off screen (PRD F3) - try the next (slide) direction instead
        collision = map.trymove(this, dir, this.type.speed);
        if (collision)
          publish(EVENT.PLAYER_COLLIDE, this, collision); // if we collided with something, publish event and then try next available direction...
        else
          return; // ... otherwise we moved, so we're done trying
      }

    },

    fitsOnScreen: function(dir, map, viewport) { // would moving in dir keep every player on screen? (same target position as map.trymove)
      var speed = this.type.speed,
          nx    = this.x + (isLeft(dir) ? -speed : isRight(dir) ? speed : 0),
          ny    = this.y + (isUp(dir)   ? -speed : isDown(dir)  ? speed : 0);
      return Coop.Camera.fitsAfterMove(game.team.players, this.slot, nx, ny, map.w, map.h, viewport.w, viewport.h);
    },

    collect: function(treasure) {
      this.addscore(treasure.type.score);
      if (treasure.type.potion)
        this.potions++;
      else if (treasure.type.key)
        this.keys++;
      else if (treasure.type.health)
        this.heal(treasure.type.health);
      else if (treasure.type.damage)
        this.hurt(treasure.type.damage);
      publish(EVENT.TREASURE_COLLECTED, treasure, this);
    },

    exit: function(exit) {
      if (!this.exiting && !game.team.levelExiting) { // only the first player to reach an exit takes the team to the next level
        game.team.levelExiting = true;               // (set before publishing PLAYER_EXITING so that nobody else can exit this level)
        game.team.exitingSlot  = this.slot;
        this.health  = this.health + (this.health < this.type.health ? 100 : 0);
        this.exiting = { max: exit.type.speed, count: exit.type.speed, fpf: exit.type.fpf, dx: (exit.x - this.x), dy: (exit.y - this.y) };
        publish(EVENT.PLAYER_EXITING, this, exit);
      }
    },

    applyInput: function(input, nukeReleased) { // input is a PlayerInput from Coop.InputManager
      if (this.dead || this.frozen) { // spectating, or waiting for another player to exit - dont even turn around
        this.moving.up = this.moving.down = this.moving.left = this.moving.right = false;
        this.setDir();
        this.firing = false;
        return;
      }
      this.moving.up    = input.up;
      this.moving.down  = input.down;
      this.moving.left  = input.left;
      this.moving.right = input.right;
      this.setDir();
      this.firing = input.fire;
      if (nukeReleased) // potions are used when the button is released (as before)
        this.nuke();
    },

    fire:      function(on) { this.firing       = on;                 },
    moveUp:    function(on) { this.moving.up    = on;  this.setDir(); },
    moveDown:  function(on) { this.moving.down  = on;  this.setDir(); },
    moveLeft:  function(on) { this.moving.left  = on;  this.setDir(); },
    moveRight: function(on) { this.moving.right = on;  this.setDir(); },

    setDir: function() {
      if (this.moving.up && this.moving.left)
        this.dir = this.moving.dir = DIR.UPLEFT;
      else if (this.moving.up && this.moving.right)
        this.dir = this.moving.dir = DIR.UPRIGHT;
      else if (this.moving.down && this.moving.left)
        this.dir = this.moving.dir = DIR.DOWNLEFT;
      else if (this.moving.down && this.moving.right)
        this.dir = this.moving.dir = DIR.DOWNRIGHT;
      else if (this.moving.up)
        this.dir = this.moving.dir = DIR.UP;
      else if (this.moving.down)
        this.dir = this.moving.dir = DIR.DOWN;
      else if (this.moving.left)
        this.dir = this.moving.dir = DIR.LEFT;
      else if (this.moving.right)
        this.dir = this.moving.dir = DIR.RIGHT;
      else
        this.moving.dir = null; // no moving.dir, but still facing this.dir
    },

    addscore: function(n) {
      this.score = this.score + (n||0);
      publish(EVENT.SCORE_CHANGED, this); // (team rules: an extra team life every 10,000 points)
    },

    heal: function(health) {
      this.health  = this.health + health;
      this.healing = FX.PLAYER_GLOW.frames;
      publish(EVENT.PLAYER_HEAL, this, health);
    },

    hurt: function(damage, by, automatic) {
      if (this.vulnerable() && !DEBUG.NODAMAGE) { // (monsters, weapons, poison and the automatic health loss)
        damage = automatic ? damage : damage/this.type.armor;
        this.health = Math.max(0, this.health - damage);
        if (!automatic) {
          this.hurting = FX.PLAYER_GLOW.frames;
          publish(EVENT.PLAYER_HURT, this, damage);
        }
        if (this.health === 0)
          this.die();
      }
    },

    autohurt: function(frame) {
      if (!DEBUG.NOAUTOHURT && (frame % (FPS/2)) === 0) // players automatically lose 1 health every 1/2 second
        this.hurt(1, this, true);
    },

    weak: function() {
      return this.health < 100;
    },

    die: function() {
      this.dead = true;
      publish(EVENT.PLAYER_DEATH, this);
    },

    nuke: function() {
      if (this.potions && this.joined && !this.dead && !this.frozen) { // not while spectating, or waiting for another player to exit
        this.potions--;
        publish(EVENT.PLAYER_NUKE, this);
      }
    },

    onrender: function(frame) {
      if (this.invulnerableFrames && (Math.floor(this.invulnerableFrames / 4) % 2)) // flash while invulnerable after respawning
        return false;
      if (this.dead)
        this.frame = 32;
      else if (this.exiting)
        this.frame = this.type.sx + animate(this.exiting.count, this.exiting.fpf, 8);
      else if (is.valid(this.moving.dir) || this.firing)
        this.frame = this.type.sx + this.dir + (8 * animate(frame, this.type.fpf, this.type.frames));
      else
        this.frame = this.type.sx + this.dir;
    }

  });

  //===========================================================================
  // THE SCOREBOARD
  //===========================================================================

  var Scoreboard = Class.create({

    initialize: function(level, score, who, players) {

      subscribe(EVENT.PLAYER_JOIN,  this.onPlayerJoin.bind(this));
      subscribe(EVENT.PLAYER_LEAVE, this.onPlayerLeave.bind(this));
      subscribe(EVENT.START_LEVEL,  this.onStartLevel.bind(this));
      subscribe(EVENT.EXTRA_LIFE,   this.onExtraLife.bind(this));

      this.players  = players;  // (game.team.players - to know when everybody has left)
      this.slots    = [];       // the state shown in each slot (Coop.ScoreboardState.SLOT), by slot
      this.mode     = Coop.ScoreboardState.MODE.MENU; // the last mode given to refreshSlots (used when a player joins or leaves)
      this.vlives   = null;     // the number of team lives shown
      this.vnames   = [];       // the display names shown, by slot (online)
      this.vonline  = false;    // the display names are shown (online)
      this.notice   = new Coop.ScoreboardState.Notice();
      this.vnotice  = null;     // the notice text shown
      this.dom      = $('scoreboard');
      this.level    = this.dom.down('.level');
      this.lives    = $('lives').select('img.life');
      this.noticeDom = $('notice');
      this.warrior  = this.playerDom(PLAYER.WARRIOR,  $('warrior'));
      this.valkyrie = this.playerDom(PLAYER.VALKYRIE, $('valkyrie')),
      this.wizard   = this.playerDom(PLAYER.WIZARD,   $('wizard')),
      this.elf      = this.playerDom(PLAYER.ELF,      $('elf'))
      this.high     = { dom: this.highScoreDom() };

      var p1 = this.warrior.down('.press b'),
          p2 = this.valkyrie.down('.press b'),
          p3 = this.wizard.down('.press b'),
          p4 = this.elf.down('.press b'),
          pressN = new Animator({ repeat: 'toggle', duration: 500 }).addSubject(function(value) {
            p1.fade(value);
            p2.fade(value);
            p3.fade(value);
            p4.fade(value);
          });
      pressN.play();

      this.refreshHighScore(score, who);
      this.refreshLevel(level);

    },

    playerDom: function(type, root) {
      type.dom = {
        root:    root,
        score:   root.down('.score .value'),
        health:  root.down('.health .value'),
        keys:    root.select('.treasure .key'),
        potions: root.select('.treasure .potion'),
        status:  root.down('.status'),
        who:     root.down('.who'),
        weak:    new Animator({ repeat: 'toggle', duration: 500, onComplete: function() { root.removeAttribute('style'); } }).addSubject(new CSSStyleSubject(root, "weak", "background-color: #000000; border-color: #000000;"))
      }
      return root;
    },

    highScoreDom: function() {
      var score = this.dom.down('.high .value'),
          who   = this.dom.down('.high'),
          flash = new Animator({ repeat: 'toggle', duration: 500, onComplete: function() { who.fade(1); } }).addSubject(function(value) { who.fade(1 - value*0.8); });
      return { score: score, who: who, flash: flash };
    },

    onStartLevel: function(map) {
      this.refreshLevel(map.level);
    },

    onPlayerJoin: function(player) {
      player.vhealth = player.vweak = player.vscore = player.vkeys = player.vpotions = null; // reset any cached 'visual' values
      this.refreshSlots(this.players, this.mode); // (at once - nothing is drawn while the first level is loading)
      player.type.dom.score.update(this.formatScore(0));
      player.type.dom.health.update(this.formatHealth(0));
      this.refreshTreasure(player.type.dom.keys, 0);
      this.refreshTreasure(player.type.dom.potions, 0);
    },

    onPlayerLeave: function(player) {
      player.type.dom.weak.stop();
      this.refreshSlots(this.players, this.mode);
      if (!this.anyJoined())
        this.deactivateHighScore(); // only when everybody has left (the game is over) - not when one player leaves a game in progress
    },

    anyJoined: function() {
      for(var n = 0 ; n < this.players.length ; n++) {
        if (this.players[n].joined)
          return true;
      }
      return false;
    },

    refreshSlots: function(players, mode) { // PRESS START (empty slot during a game), SPECTATING, or the player's values (PRD F5)
      var n, k, p, state, view, classes = Coop.ScoreboardState.CLASSES;
      this.mode = mode;
      for(n = 0 ; n < players.length ; n++) {
        p     = players[n];
        state = Coop.ScoreboardState.slotState(p, mode);
        if (state !== this.slots[n]) {
          this.slots[n] = state;
          view = Coop.ScoreboardState.VIEW[state];
          for(k = 0 ; k < classes.length ; k++)
            PLAYERS[n].dom.root.toggleClassName(classes[k], view.classes.indexOf(classes[k]) >= 0); // (by slot - an empty slot has no type)
          PLAYERS[n].dom.status.update(view.status);
        }
      }
    },

    refreshNames: function(names) { // online: the display names under the character names (text - not HTML). names: by slot, or null (local)
      var n, name, online = !!names;
      if (online !== this.vonline)
        this.dom.toggleClassName('online', this.vonline = online);
      for(n = 0 ; n < PLAYERS.length ; n++) {
        name = (online && names[n]) || '';
        if (name !== this.vnames[n])
          PLAYERS[n].dom.who.textContent = this.vnames[n] = name;
      }
    },

    refreshLives: function(lives) {
      if (lives !== this.vlives)
        this.refreshTreasure(this.lives, this.vlives = lives);
    },

    onExtraLife: function() {
      this.showNotice(Coop.ScoreboardState.NOTICE.EXTRA_LIFE);
    },

    showNotice: function(text) { // shown for Coop.config.UI.NOTICE_FRAMES (2 seconds)
      this.notice.show(text, Coop.config.UI.NOTICE_FRAMES);
      this.refreshNotice();
    },

    update: function() {
      this.notice.tick();
      this.refreshNotice();
    },

    clearNotice: function() {
      this.notice.clear();
      this.refreshNotice();
    },

    refreshNotice: function() {
      if (this.notice.text !== this.vnotice) {
        if (this.vnotice = this.notice.text)
        {
          this.noticeDom.textContent = this.vnotice; // (the online notices contain display names - text, not HTML)
          this.noticeDom.show();
        }
        else
          this.noticeDom.hide();
      }
    },

    formatHealth: function(n) { return to.string(Math.floor(n)); },
    formatScore:  function(n) { return ("000000" + Math.floor(n)).slice(-6); },

    inc: function(previous, current) {
      previous = previous || 0;
      return (current > previous) ?
        Math.min(current, previous + Math.ceil((current - previous)/10)) :
        Math.max(current, previous + Math.floor((current - previous)/10));
    },

    refreshLevel: function(level) {
      this.level.update(level.name);
    },

    refreshHighScore: function(score, who) {
      if (score != this.high.score)
        this.high.dom.score.update(this.formatScore(this.high.score = score));
      if (who != this.high.who)
        this.high.dom.who.setClassName("high " + (this.high.who = who));
    },

    activateHighScore:   function() { this.high.active = true;  this.high.dom.flash.play(); },
    deactivateHighScore: function() { this.high.active = false; this.high.dom.flash.stop(); },

    refreshPlayer: function(player) {
      this.refreshPlayerHealth(player);
      this.refreshPlayerWeak(player);
      this.refreshPlayerScore(player);
      this.refreshPlayerKeys(player);
      this.refreshPlayerPotions(player);
    },

    refreshPlayerScore: function(player) {
      if (player.score != player.vscore) {
        player.type.dom.score.update(this.formatScore(player.vscore = this.inc(player.vscore, player.score)));
        if (player.vscore > this.high.score) {
          this.refreshHighScore(player.vscore, player.type.name);
          if (!this.high.active) {
            this.activateHighScore();
            publish(EVENT.HIGH_SCORE, player);
          }
        }
      }
    },

    refreshPlayerHealth: function(player) {
      if (player.health != player.vhealth)
        player.type.dom.health.update(this.formatHealth(player.vhealth = this.inc(player.vhealth, player.health)));
    },

    refreshPlayerWeak: function(player) {
      var weak = player.weak() && !player.spectating; // (a spectator has no health, but is not in danger)
      if (weak != player.vweak) {
        if (player.vweak = weak)
          player.type.dom.weak.play();
        else
          player.type.dom.weak.stop();
      }
    },

    refreshPlayerKeys: function(player) {
      if (player.keys != player.vkeys)
        this.refreshTreasure(player.type.dom.keys, player.vkeys = player.keys);
    },

    refreshPlayerPotions: function(player) {
      if (player.potions != player.vpotions)
        this.refreshTreasure(player.type.dom.potions, player.vpotions = player.potions);
    },

    refreshTreasure: function(elements, n) {
      var k, max;
      for(k = 0, max = elements.length ; k < max ; k++)
        elements[k].showIf(k < n);
    }

  });

  //===========================================================================
  // THE VIEWPORT
  //===========================================================================

  var Viewport = Class.create({

    initialize: function() {
      this.focus = { x: 0, y: 0 }; // the last valid centroid of the players (kept while nobody is on the map, e.g. zooming out after the game is lost)
      subscribe(EVENT.START_LEVEL, this.onStartLevel.bind(this));
    },

    onStartLevel: function(map) {
      this.size(VIEWPORT.TW, map);
      this.focus.x = map.start.x;
      this.focus.y = map.start.y;
      this.center(this.focus, map);
      this.zoomingout = false;
    },

    outside: function(x, y, w, h) {
      return !Game.Math.overlap(x, y, w, h, this.x, this.y, this.w, this.h);
    },

    center: function(pos, map) {
      this.move(pos.x - this.w/2, pos.y - this.h/2, map);
    },

    move: function(x, y, map) {
      Coop.Camera.clamp(x, y, map.w, map.h, this.w, this.h, this); // (shared with Coop.Camera.fitsAfterMove, so both agree on where the screen is)
    },

    size: function(tw, map) {
      this.tw = Game.Math.minmax(tw, 18, map.th < map.tw ? map.tw : map.th * (VIEWPORT.TW/VIEWPORT.TH));
      this.th = this.tw * (VIEWPORT.TH / VIEWPORT.TW);
      this.w  = this.tw * TILE;
      this.h  = this.th * TILE;
      game.runner.setSize(this.w, this.h);
    },

    zoom: function(tx, pos, map) {
      this.size(this.tw + tx, map);
      this.center(pos, map);
    },

    zoomout: function(on) {
      this.zoomingout = on
    },

    update: function(frame, player, map, viewport) { // shared camera: follow the centroid of every player on the map (PRD F3)
      Coop.Camera.centroid(game.team.players, -1, 0, 0, this.focus); // (unchanged if nobody is on the map)
      this.center(this.focus, map);
      if (this.zoomingout)
        this.zoom(1/TILE, this.focus, map);
    }

  });

  //===========================================================================
  // RENDERING CODE
  //===========================================================================

  var Render = Class.create({

    initialize: function(sprites) {
      this.sprites = sprites;
    },

    sprite: function(ctx, sprites, viewport, sx, sy, x, y, w, h) {
      ctx.drawImage(sprites, sx * STILE, sy * STILE, STILE, STILE, x - viewport.x, y - viewport.y, w || TILE, h || TILE);
    },

    tile: function(ctx, sprites, sx, sy, tx, ty) {
      ctx.drawImage(sprites, sx * STILE, sy * STILE, STILE, STILE, tx * TILE, ty * TILE, TILE, TILE);
    },

    map: function(ctx, frame, viewport, map) {
      var w = Math.min(map.w, viewport.w),
          h = Math.min(map.h, viewport.h);
      map.background = map.background || Game.renderToCanvas(map.w, map.h, this.maptiles.bind(this, map));
      ctx.drawImage(map.background, viewport.x, viewport.y, w, h, 0, 0, w, h);
    },

    maptiles: function(map, ctx) {
      var n, cell, tx, ty, tw, th, sprites = this.sprites.backgrounds;
      for(ty = 0, th = map.th ; ty < th ; ty++) {
        for(tx = 0, tw = map.tw ; tx < tw ; tx++) {
          cell = map.cell(tx * TILE, ty * TILE);
          if (is.valid(cell.wall))
            this.tile(ctx, sprites, cell.wall, DEBUG.WALL || map.level.wall, tx, ty);
          else if (cell.nothing)
            this.tile(ctx, sprites, 0, 0, tx, ty);
          else
            this.tile(ctx, sprites, DEBUG.FLOOR || map.level.floor, 0, tx, ty);
          if (cell.shadow)
            this.tile(ctx, sprites, cell.shadow, WALL.MAX+1, tx, ty);
        }
      }
      if (DEBUG.GRID)
        this.grid(ctx, map);
    },

    grid: function(ctx, map) {
      var tx, ty, tw, th;
      ctx.strokeStyle = 'black';
      ctx.beginPath();
      for(ty = 0, th = map.th ; ty < th ; ty++) {
        ctx.moveTo( 0,     ty * TILE);
        ctx.lineTo( map.w, ty * TILE);
      }
      for(tx = 0, tw = map.tw ; tx < tw ; tx++) {
        ctx.moveTo( tx * TILE, 0     );
        ctx.lineTo( tx * TILE, map.h );
      }
      ctx.stroke();
    },

    player: function(ctx, frame, viewport, player) {

      if (player.onrender(frame) !== false) {

        var sprites = this.sprites.entities,
            sx      = player.type.sx + player.frame,
            sy      = player.type.sy,
            x       = player.x,
            y       = player.y - 2, // wiggle, wiggle, wiggle
            exiting = player.exiting ? (player.exiting.max - player.exiting.count) / player.exiting.max : 0,
            dx      = player.exiting ? (exiting * 2 * player.exiting.dx) : 0,
            dy      = player.exiting ? (exiting * 2 * player.exiting.dy) : 0,
            shrink  = player.exiting ? (exiting * 2 * TILE)              : 0,
            weak    = player.weak(),
            hurt    = player.hurting,
            heal    = player.healing,
            border  = 0,
            maxglow = FX.PLAYER_GLOW.border;

        if (exiting > 0.5) // player is 'gone' once halfway through exit
          return;

        if (hurt || heal) {
          border = Math.ceil(maxglow * ((hurt || heal) / FX.PLAYER_GLOW.frames));
          player.ctx.fillStyle = hurt ? 'red' : 'green';
          player.ctx.fillRect(0, 0, player.canvas.width, player.canvas.height);
          player.ctx.globalCompositeOperation = 'destination-in';
          player.ctx.drawImage(sprites, sx * STILE, sy * STILE, STILE, STILE, maxglow - border, maxglow - border, STILE + 2*border, STILE + 2*border);
          player.ctx.globalCompositeOperation = 'source-over';
        }
        else {
          player.ctx.clearRect(0, 0, player.canvas.width, player.canvas.height);
        }

        player.ctx.globalAlpha = 1 - (weak ? player.type.dom.weak.state*0.9 : 0); // piggy back the DOM scoreboard animator (but dont go completely transparent)
        player.ctx.drawImage(sprites, sx * STILE, sy * STILE, STILE, STILE, maxglow, maxglow, STILE, STILE);

        ctx.drawImage(player.canvas, 0, 0, STILE + 2*maxglow, STILE + 2*maxglow, x + dx - maxglow + shrink/2 - viewport.x, y + dy - maxglow + shrink/2 - viewport.y, TILE + 2*maxglow - shrink, TILE + 2*maxglow - shrink);
      }
    },

    entities: function(ctx, frame, viewport, entities) {
      var n, max, entity, sf, sprites = this.sprites.entities;
      for(n = 0, max = entities.length ; n < max ; n++) {
        entity = entities[n];
        if (entity.active) {
          entity.rendered = !entity.onrender || (entity.onrender(frame) !== false); // (the online host only sends what is drawn - e.g. not an invisible monster)
          if (entity.rendered && !viewport.outside(entity.x, entity.y, TILE, TILE))
            this.sprite(ctx, sprites, viewport, entity.type.sx + (entity.frame || 0), entity.type.sy, entity.x + (entity.dx || 0), entity.y + (entity.dy || 0), TILE + (entity.dw || 0), TILE + (entity.dh || 0));
        }
      }
    },

    statics: function(ctx, tick, viewport, statics) { // online guest: doors, treasure, generators and exits (treasure animates from the host's tick)
      var id, max, s, sprites = this.sprites.entities;
      for(id = 0, max = statics.length ; id < max ; id++) {
        s = statics[id];
        if (s && !viewport.outside(s.x, s.y, s.w, s.h))
          this.sprite(ctx, sprites, viewport, s.sx + (s.anim ? animate(tick, s.anim.fpf, s.anim.frames) : 0), s.sy, s.x, s.y, s.w, s.h);
      }
    },

    snapshot: function(ctx, viewport, view) { // online guest: monsters and weapons from the (interpolated) snapshot
      var n, e, sprites = this.sprites.entities;
      for(n = 0 ; n < view.entityCount ; n++) {
        e = view.entities[n];
        this.sprite(ctx, sprites, viewport, e.sx, e.sy, e.x, e.y, e.w, e.h);
      }
    }

  });

  //===========================================================================
  // SOUND FX and MUSIC
  //===========================================================================

  var Sounds = Class.create({

    initialize: function(sounds) {
      this.sounds      = sounds;
      this.sounds.menu = this.sounds.lostcorridors;
      this.sounds.game = this.sounds.thebeginning;
      this.sounds.fire = this.sounds.firewizard;     // re-use wizard firing sound for monster (demon) fire
      this.sounds.nuke = this.sounds.generatordeath; // TODO: find a big bang explosion
      this.playing     = {};                         // online guest: the last pain sound of each id (not played on top of each other - see playCueSound)
      this.toggleMute(this.isMute());
      for(var n = 0 ; n < Coop.Protocol.SOUND.length ; n++) { // the sound cue number of each sound effect (the aliases above share it - background music has none)
        if (this.sounds[Coop.Protocol.SOUND[n]])
          this.sounds[Coop.Protocol.SOUND[n]].cueSound = n;
      }

      $('sound').on('click', this.onClickMute.bind(this)).show();

      var onUserGesture = this.onUserGesture.bind(this);
      document.addEventListener('keydown',    onUserGesture, false);
      document.addEventListener('mousedown',  onUserGesture, false);
      document.addEventListener('touchstart', onUserGesture, false);

      subscribe(EVENT.START_LEVEL,        this.hostOnly(this.onStartLevel.bind(this)));
      subscribe(EVENT.PLAYER_FIRE,        this.hostOnly(this.onPlayerFire.bind(this)));
      subscribe(EVENT.MONSTER_FIRE,       this.hostOnly(this.onMonsterFire.bind(this)));
      subscribe(EVENT.PLAYER_EXITING,     this.hostOnly(this.onPlayerExiting.bind(this)));
      subscribe(EVENT.PLAYER_HURT,        this.hostOnly(this.onPlayerHurt.bind(this)));
      subscribe(EVENT.PLAYER_NUKE,        this.hostOnly(this.onPlayerNuke.bind(this)));
      subscribe(EVENT.DOOR_OPEN,          this.hostOnly(this.onDoorOpen.bind(this)));
      subscribe(EVENT.TREASURE_COLLECTED, this.hostOnly(this.onTreasureCollected.bind(this)));
      subscribe(EVENT.MONSTER_DEATH,      this.hostOnly(this.onMonsterDeath.bind(this)));
      subscribe(EVENT.GENERATOR_DEATH,    this.hostOnly(this.onGeneratorDeath.bind(this)));
      subscribe(EVENT.HIGH_SCORE,         this.hostOnly(this.onHighScore.bind(this)));
    },

    hostOnly: function(handler) { // the online guest plays the host's sound/music cues instead (its own events - e.g. START_LEVEL, HIGH_SCORE from its scoreboard - would play them twice)
      var self = this;
      return function() {
        if (game.mode !== 'guest')
          return handler.apply(self, arguments);
      };
    },

    onStartLevel:        function(map)               { this.music('level'); this.playGameMusic(this.levelMusic(map.nlevel)); this.nlevel = map.nlevel;         },
    onPlayerFire:        function(player)            { this.playSfx(this.sounds["fire" + player.type.name]);                                                     },
    onMonsterFire:       function(monster)           { this.playSfx(this.sounds.fire);                                                                           },
    onDoorOpen:          function(door)              { this.playSfx(this.sounds.opendoor);                                                                       },
    onTreasureCollected: function(treasure, player)  { this.playSfx(this.sounds["collect" + treasure.type.sound]);                                               },
    onMonsterDeath:      function(monster, by, nuke) { this.playSfx(nuke ? this.sounds.generatordeath : this.sounds["monsterdeath" + Game.Math.randomInt(1,3)]); },
    onGeneratorDeath:    function(generator, by)     { this.playSfx(this.sounds.generatordeath);                                                                 },
    onHighScore:         function(player)            { this.playSfx(this.sounds.highscore);                                                                      },
    onPlayerNuke:        function(player)            { this.playSfx(this.sounds.nuke);                                                                           },

    onGameOver: function() { // called by game.onlose (not on every PLAYER_DEATH, other players may still be playing)
      if (game.mode === 'guest')
        return; // (the host's stop and gameover cues follow its lost cue)
      this.music('stop');
      this.stopAllMusic();
      this.playSfx(this.sounds.gameover);
    },

    onPlayerExiting: function(player, exit) {
      this.playSfx(this.sounds.exitlevel);
      if (this.nlevel === (cfg.levels.length-1)) {
        this.music('stop');
        this.stopAllMusic(); // (was sounds.game.stop() - the same while the game music plays)
        this.playSfx(this.sounds.victory);
      }
      else if (cfg.levels[this.nlevel].music != cfg.levels[this.nlevel+1].music) {
        this.music('fade');
        this.sounds.game.fade(3000);
      }
    },

    onPlayerHurt: function(player, damage) {
      if (!player.hurtSound || player.hurtSound.ended) // only play 1 at a time
        player.hurtSound = this.playSfx(this.sounds[player.type.sex + "pain" + Game.Math.randomInt(1,2)]);
    },

    levelMusic: function(nlevel) { return this.sounds[DEBUG.MUSIC || cfg.levels[nlevel].music]; },

    music: function(action) { // online host: the guests change their music too (not in stopAllMusic/playGameMusic - muting the host must not stop the guests' music)
      if (game.mode === 'host') // (no garbage when playing locally)
        game.net.addCue({ kind: 'music', action: action });
    },

    playSfx: function(s) { // a sound effect - online, the host records it for the guests before the mute check (a muted host still sends it)
      if (game.mode === 'host') { // (no garbage when playing locally)
        if (s.cueSound !== undefined)
          game.net.addCue({ kind: 'sound', sound: s.cueSound });
        else
          console.warn("sound effect without a cue number");
      }
      return this.play(s);
    },

    playCueSound: function(n) { // online guest: the host's sound effect
      var id = Coop.Protocol.SOUND[n], previous = this.playing[id];
      if (!this.sounds[id]) // (an unknown number: no id)
        return;
      if (id.indexOf('pain') < 0)
        return this.play(this.sounds[id]);
      if (!previous || previous.ended) // like onPlayerHurt: only 1 at a time (the host does not hold them back while it is muted)
        this.playing[id] = this.play(this.sounds[id]);
    },

    playCueMusic: function(action, nlevel) { // online guest: the host's music change (nlevel: the level the guest plays)
      if (action === 'level')
        this.playGameMusic(this.levelMusic(nlevel));
      else if (action === 'fade')
        this.sounds.game.fade(3000);
      else if (action === 'stop')
        this.stopAllMusic();
      else if (action === 'menu')
        this.playMenuMusic(); // (the host records no 'menu' cue yet - back in the lobby everybody has their own music)
    },

    onUserGesture: function() { // browsers block audio until the user interacts - so the menu music (played at startup) may not have started yet
      if ((game.is('menu') || game.is('joining') || game.is('lobby')) && this.sounds.menu.audio.paused) // (a guest who opened an invite URL never saw the menu - the menu music plays until the game starts)
        this.playMenuMusic(); // (play does nothing while muted)
    },

    onClickMute: function(event) {
      this.toggleMute(this.isNotMute());
      this.toggleMusic();
    },

    toggleMute: function(on) {
      AudioFX.mute = game.storage.mute = on;
      $('sound').setClassName(AudioFX.mute ? 'off' : 'on');
    },

    toggleMusic: function() {
      if (AudioFX.mute)
        this.stopAllMusic();
      else if (game.is('menu'))
        this.playMenuMusic();
      else if (game.is('loading') || game.is('playing') || game.is('lost'))
        this.playGameMusic();
    },

    isMute:    function()  { return to.bool(game.storage.mute);     },
    isNotMute: function()  { return !this.isMute();                 },
    play:      function(s) { if (this.isNotMute()) return s.play(); },

    stopAllMusic: function() {
      this.sounds.menu.stop();
      this.sounds.game.stop();
    },

    playMenuMusic: function() {
      this.stopAllMusic();
      this.play(this.sounds.menu);
    },

    playGameMusic: function(sound) {
      if (!sound || (sound !== this.sounds.game) || sound.audio.ended || sound.audio.paused) { // skip if specified game sound is already playing (leave it playing, dont restart it)
        this.stopAllMusic();
        this.play(this.sounds.game = sound || this.sounds.game);
      }
    }

  });

  //===========================================================================
  // FINALLY, return the game to the Game.Runner
  //===========================================================================

  return game;

  //===========================================================================

}

