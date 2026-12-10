# Game sources and notices

The assignment links to these four repositories. Each `original/` directory preserves the runtime files and license from the listed commit.

| Directory | Upstream revision | Files | Game code license |
| --- | --- | ---: | --- |
| `water` | [mashukui/web-games at b718ed3c2b92aea243023a7cd07668481584027f](https://github.com/mashukui/web-games/tree/b718ed3c2b92aea243023a7cd07668481584027f) | 4 | [MIT, © 2026 mashukui](water/original/LICENSE) |
| `gems` | [gamelabz/html5-game-match-3 at 54013e77223fa7a2f426a1c08253382899630f0d](https://github.com/gamelabz/html5-game-match-3/tree/54013e77223fa7a2f426a1c08253382899630f0d) | 4 | [MIT, © 2026 gamelabz](gems/original/LICENSE) |
| `2048` | [Hanazar-Games/2048-Original at d5623620faa81a7f11dc92fa1dca235a64e96063](https://github.com/Hanazar-Games/2048-Original/tree/d5623620faa81a7f11dc92fa1dca235a64e96063) | 40 | [MIT, © 2014 Gabriele Cirulli](2048/original/LICENSE.txt) |
| `retro` | [607011/Retroban at 4769498c5a939304983255149391743d5e8b68db](https://github.com/607011/Retroban/tree/4769498c5a939304983255149391743d5e8b68db) | 382 | [MIT, © 2024 Oliver Lau](retro/original/LICENSE) |

## Experiment versions

Each `modified/` directory contains only the files changed for that game. The server loads all other files from `original/`. To assemble a standalone modified version, copy the original tree and overlay the modified files at their matching paths.

| Game | Study-specific source |
| --- | --- |
| Water Sort | [Visibility of covered liquid layers](water/modified/water-sort/index.html) |
| Gem Match | [Four-gem rewards and blast effects](gems/modified/game.js) |
| 2048 | [Visual merge example in the instructions](2048/modified/index.html) |
| Retroban | [Non-goal corner warning and Undo reminder](retro/modified/js/game.js) |

## Embedded assets

- **Water Sort.** The upstream shared runtime includes the GoatCounter v5 integration script as `analytics.js`. Martin Tournoij licenses this script under the ISC license. [Bundled ISC notice](notices/GoatCounter-ISC.txt) · [Upstream license](https://github.com/arp242/goatcounter/blob/main/LICENSE)
- **2048.** The Clear Sans webfonts are © 2012 Intel Corporation and distributed under Apache License 2.0. [Bundled license](notices/Clear-Sans.txt) · [Intel Clear Sans](https://github.com/intel/clear-sans)
- **Retroban.** C64 Pro Mono is © 2010–2019 Style. The typeface carries its own license for web embedding and bundling in freely provided software. The font files retain the upstream bytes and filenames. [Embedded font license](notices/C64-Pro-Mono.txt) · [Style64 license](https://style64.org/c64-truetype/license)
- **Retroban puzzles.** Levels come from the pinned repository’s `puzzles/xsb-concat/` directory, with the original author credits and solutions. The upstream repository lists no separate license for the full puzzle collection. [Original collections](https://github.com/607011/Retroban/tree/4769498c5a939304983255149391743d5e8b68db/puzzles/xsb-concat) · [Upstream collection importer](https://github.com/607011/Retroban/blob/4769498c5a939304983255149391743d5e8b68db/puzzles/download.js)

The four library cover illustrations in `web/art/` were generated with OpenAI ImageGen for GameHub. They are shown in the library, outside the playable versions.
