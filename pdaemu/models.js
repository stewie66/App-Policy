// The kinds of Psion this can be, a port of PsionModel, StripIcon and PsionROM.

import { Key, stroke } from './keys.js';

/** Each icon is `[name, title, where to tap it]`. The strips are outside the screen. */
const series7Icons = {
  left: [
    ['menu', 'Menu', -35, 30], ['clipboard', 'Clipboard', -35, 90], ['zoomIn', 'Zoom In', -35, 150],
    ['zoomOut', 'Zoom Out', -35, 210], ['system', 'System', -35, 450],
  ],
  right: [
    ['email', 'Email', 675, 30], ['web', 'Web', 675, 90], ['sheet', 'Sheet', 675, 150],
    ['contacts', 'Contacts', 675, 210], ['agenda', 'Agenda', 675, 270], ['time', 'Time', 675, 330],
    ['jotter', 'Jotter', 675, 390], ['extras', 'Extras', 675, 450],
  ],
  bottom: [],
};
const series5mxIcons = {
  left: [
    ['menu', 'Menu', -22, 25], ['clipboard', 'Clipboard', -22, 70], ['infrared', 'Infrared', -22, 120],
    ['zoomIn', 'Zoom In', -22, 165], ['zoomOut', 'Zoom Out', -22, 215],
  ],
  right: [],
  bottom: [
    ['system', 'System', -20, 262], ['word', 'Word', 47, 262], ['sheet', 'Sheet', 130, 262],
    ['contacts', 'Contacts', 230, 262], ['agenda', 'Agenda', 300, 262], ['email', 'Email', 370, 262],
    ['calc', 'Calc', 440, 262], ['jotter', 'Jotter', 510, 262], ['extras', 'Extras', 600, 262],
  ],
};
/** A Series 3mx has no pen, so each is a key: `[name, title, scan code]`. */
const series3mxIcons = {
  left: [],
  right: [],
  bottom: [
    ['system', 'System'], ['data', 'Data'], ['word', 'Word'], ['agenda', 'Agenda'], ['time', 'Time'],
    ['world', 'World'], ['calc', 'Calc'], ['sheet', 'Sheet'], ['jotter', 'Jotter'],
  ].map(([name, title], index) => [name, title, 96 + index]),
};

/** Where a Series 3mx's programs look for their files, by the files' endings. */
const programFolders = {
  wrd: 'WRD', dbf: 'DAT', agn: 'AGN', wld: 'WLD', spr: 'SPR', jot: 'JOT', wve: 'WVE', opl: 'OPL', opo: 'OPO',
  app: 'APP', opa: 'APP', als: 'APP', img: 'IMG',
};

/**
 * `core` is the core's number for it. The start times are how long EPOC takes to start, in seconds
 * of Psion time: as new, and with files already in its memory. `framesPerKey` is how long a key has
 * to stay as it is: a Series 5mx or 3mx looks at its keyboard now and then, and misses anything
 * quicker. The strips' sizes are in screen pixels, and the memory card's is in megabytes. `off` is
 * the stroke that switches it off.
 *
 * A Series 3mx is an older kind. It has no pen, its serial port isn't connected to anything here, so
 * there's no PDALink, and files have names like LETTER.WRD. It can't open the sample files.
 * `folderFor` is the folder on the memory card that suits a file.
 */
const epoc32 = {
  folderFor: () => '',
  cardSize: 32, hasPen: true, hasSerialLink: true, hasShortFileNames: false, hasSamples: true,
  functionKeyName: 'Fn', off: stroke(Key.escape, Key.function),
};
const big = {
  ...epoc32,
  cardDisk: 'E', screenWidth: 640, screenHeight: 480, savedStartTime: 8, framesPerKey: 1,
  icons: series7Icons, sideStripWidth: 71, bottomStripHeight: 0,
};
export const models = {
  series7: { ...big, id: 'series7', name: 'Series 7', core: 0, fullStartTime: 16 },
  netBook: { ...big, id: 'netBook', name: 'netBook', core: 1, fullStartTime: 20 },
  series5mx: {
    ...epoc32,
    id: 'series5mx', name: 'Series 5mx', core: 2, cardDisk: 'D', screenWidth: 640, screenHeight: 240,
    fullStartTime: 42, savedStartTime: 10, framesPerKey: 3,
    icons: series5mxIcons, sideStripWidth: 45, bottomStripHeight: 35,
  },
  series3mx: {
    id: 'series3mx', name: 'Series 3mx', core: 3, cardDisk: 'A', cardSize: 8, screenWidth: 480, screenHeight: 160,
    fullStartTime: 12, savedStartTime: 10, framesPerKey: 3,
    icons: series3mxIcons, sideStripWidth: 0, bottomStripHeight: 35,
    hasPen: false, hasSerialLink: false, hasShortFileNames: true, hasSamples: false,
    folderFor: (name) => programFolders[name.toLowerCase().split('.').at(-1)] ?? '',
    functionKeyName: 'Psion', off: stroke('1'.charCodeAt(0), Key.function),
  },
};

/** No ROM is bigger. */
export const LARGEST_ROM = 16 * 1024 * 1024;
export const NOT_A_ROM =
  'This isn’t a ROM this app can use. Choose a ROM file from a Series 7, Series 5mx or Series 3mx, or a netBook’s OS.IMG.';

/** By SHA-1. */
export const knownROMs = {
  '8e78d474185b443d10267d18446f2524b49fdfcc': '1.05 (254), build 756',
  '288e9ecaf67f56794e65bf2cf90fbd54a5c8eb4a': '1.05 (254), build 754',
  '0f5ed7ef439d3a2a0cbbf6c1c00df08ebeeb69b5': '1.05 (254), UK',
  '88aa561053b1bb8e07893a4025ca001e0dfa3768': '1.05 (254), US',
  'ff48e95bb8639e8a74fc3ddc59a9b1305275913f': '1.05 (450), UK',
  '9fd54b3a5d2a193fcde2b4c005beab919441a3e7': '1.05 (453), US',
  '4860c8152f819f5ac0645075211fecd2de3d39ba': '1.05 (456), French',
  '9c7336307a2dcc440f11a2737fb928e4b341549f': '1.05 (457), German',
  '39777d181cc1a9fd6859d158f81d173f16e1c03e': '1.05 (462), Spanish',
  '0ea2e3131f5cb2c105b4d5ec3bfafbf5e9e31a89': '1.05 (250), UK',
  '0f08c42d646c71f9999c1212bfc84fba2133c0a3': '1.05 (254), UK',
  '4c082321264e1ae7fe77699e59b8960460690fa6': '1.05 (255), UK',
  '9120d8f209d8763adfbab89a39c02cfd4ebf5c26': '1.05 (255), UK',
  '8d67b5ed347bd6e202d6dda26c5752c87dc805e5': '1.05 (260), UK',
  '2e84c690e462858c571f5651fc8e258043b4fe8b': '1.05 (292), French',
  '8e4284da7a2060d60c8dfc42357a730849f459cb': '1.05 (315), French',
  '8c657414513ed57ccf6beddc65dca1fe5ab600fb': '6.16f, English',
  '7fee6ac2d386f61c7a01cf91033a79a9c2532c6e': '6.17f, Dutch',
  '26588937d811adf08b973a0188927707d1f6a6e4': '6.20f, French',
};
