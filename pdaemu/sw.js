// Keeps the whole app on this device, so it opens without the internet.
// build.mjs fills these in: a version, and each file with a hash of what's in it.
const VERSION = '694079b2c191';
const FILES = [
  [
    "app.js",
    "sha384-niURxv/Y6mQQE2Wi8hB3SCNA2y0tFiXoB+ev4JYtldUvGM1qvIiWgDIn19Eq0yl2"
  ],
  [
    "audio.js",
    "sha384-zwlaR7IU1mh71YMvOZCOvVbGEC21V/cHDf1Z8Mw8+Opt0tvAkpCBNePdPEMGRKeO"
  ],
  [
    "card.js",
    "sha384-rYrYx27SXGMz0Wn9BQs1Q+UEtnogM+uxLlyWeaLk+WUlzz4skra8FTH0GRLB0Qf8"
  ],
  [
    "cardfiles.js",
    "sha384-BV7ihUjuSzOcwzANNaRimHBPmb5yNQgeEykAyge5BYKkhnL/LyxTL5JD5j3l2KAW"
  ],
  [
    "engine/psion.js",
    "sha384-ndPrlcnQcN/U+Z0PrFalGRPZFVSVWXOmJj7iMBLnJBb87mG2ANYXJYIeDgfTTEbG"
  ],
  [
    "engine/psion.wasm",
    "sha384-KVL3DgtwZ4oKHV4Lxh746N7ol8QMwZitToBzWR3CIcVgl/v9mkcXqTTbYam51VFw"
  ],
  [
    "files.js",
    "sha384-WfuCoK7RkcgvpVlB+VOUMN6UBhD4w76f1rD1akahSX8GT0McejQ23aWD8Qu2Xhgl"
  ],
  [
    "icons.js",
    "sha384-87O4na26WrSGxRr1dfujKR2mwJazLZfeWsv7QDrkLyFfDzmJP9dMrlVPv7jLQmL9"
  ],
  [
    "icons/icon-180.png",
    "sha384-ayC99yQqiT1Vh0me/i3Kw2YKwKxHu6tQnS9PsVRGGVyDqpeev3mB1mznTJy90tNi"
  ],
  [
    "icons/icon-192.png",
    "sha384-akV2ip0Ycx56G/jUwMiRJ6NrYk7o3TamlJUQreprE555Xymb9Ja15aCK4FZMrXjG"
  ],
  [
    "icons/icon-512.png",
    "sha384-y3LsBiQGj9KwWbeRaSQ9ypjNrCnC9vQPaagPP79Z7ssoy1a2SdPqUj1o8Mf0ETpw"
  ],
  [
    "./",
    "sha384-9R81dYSveyGBbsfuccPvBzoP0GN4pL+LYPtm3PKxfphH2YOrNSOXM/A1Sc/M2+27"
  ],
  [
    "input.js",
    "sha384-5TJkO6A79E+Mo8T0oy9ApSGwIDmznSWOwBTliOH/5C54g0/bxjyiZiPnXuA2N9v1"
  ],
  [
    "keyboard.js",
    "sha384-KptZ9WdAxDddkA84/Znyw3VWzs8UzSVmOe4vVxBrFmvGVLK17yRUGxF1Xg5eKS1x"
  ],
  [
    "keys.js",
    "sha384-xO9kH4KiOpXP/M32paaCZqE+ku1vmCgH+U8sCDIFqJdpbedSfSTzGSLO+0cRb1B8"
  ],
  [
    "licences/more-licences.txt",
    "sha384-kYO0+MJpgDgbeX/CaC9EI13vCx01MgOlgEcLiy1N68iO4PBjE9UvhNdJAKRKXRxR"
  ],
  [
    "licences/mpl-2.0.txt",
    "sha384-TkwvxJGXcleBldKwT8F4j0i5hhSUAeyum1T/CbykU58Ia6kWyexVf8UnznT5ZhP6"
  ],
  [
    "licences/psion-web-emulator.txt",
    "sha384-yZRmL/tUfQ6jOqVG848iOE4UC9bCYmFD+0S28K71Dl5gay0Po3jCfcILFTwnTUd3"
  ],
  [
    "licences/third-party-notices.txt",
    "sha384-hyr0tNz7gMOgjUAuKYVNlsFjvPJeho1PNBSsHC/T+UP7hLbcauJXvJgVYFOsH5JO"
  ],
  [
    "link.js",
    "sha384-fkwWzPWH79lncP8CsHKU1Okpe/NPtjpB03IiBJp45ranlcy5Q7YtTl4DXDRpeIAZ"
  ],
  [
    "machine.js",
    "sha384-v9MnectZI9fEMn0UBuGRPpvnX95NjO4vXY1iurD220PN8D4H9ZeW1rJnI3lAuIGY"
  ],
  [
    "manifest.webmanifest",
    "sha384-mQT8rP4CZEapTCGRWcF/i2MkCIwYp3k0YbclP5zFXfXt7UEvVsBPC8F6lcuZ5CvY"
  ],
  [
    "models.js",
    "sha384-gX4+m0mYf2P4YqKt9JQuyiCYizLZPD0WpZJrW8goiqEO5xkY+/m1dYXsKeTc+ZRy"
  ],
  [
    "plp.js",
    "sha384-Fk2rojyhgBpOFMaPAWzL/4PcyL5YZB3Aq0fAZ0pOqaWqaA+qm7O7BB7pxY5vcwAw"
  ],
  [
    "psiwin.js",
    "sha384-GPRJpOgqaHEuO//jNeB+p0hq/xG7GYWZf5oQoxWVd1z+TAJN+6fkzN8+n1P7xFds"
  ],
  [
    "samples.json",
    "sha384-KspOSCdY8CcDfaQ8NLgBkBuNcFFZqj9JsoMx5Uzg//zFMsyqI21hG6UNr6Ogs00c"
  ],
  [
    "saver.js",
    "sha384-HpJqN7kIfimbM00Wp+kpp9ZsB1mk4y7/aC1UN5mdwZj5If6HRtP6kPVmV6O9PuxI"
  ],
  [
    "sheets.js",
    "sha384-Eny9s+jmIG9WD/qRimwRWLpmfyoFxR187TuLBUBOmxbe0R/1KzYZc1ptmDsoN2Eb"
  ],
  [
    "sound.js",
    "sha384-1f9krfB+c9lgL69t3ikKjUbsJFN56B+W5RWnKcBW7J3JJ49PQHNJ7LtRNCvMot1r"
  ],
  [
    "speaker.js",
    "sha384-5I0h9L2dYsEOHiLGULjnu8ZyslKdvsJoSuNH64Ow+iAG5TC0/u2nXUQp6gnVxmXp"
  ],
  [
    "states.js",
    "sha384-DHl/jWmH97qYQwsSQf32QCBo6RN4Qt6jLAI8DezO28QOy+WcxGf6j4z3/rhVy+3W"
  ],
  [
    "storage.js",
    "sha384-H0e7IxFQ/z+73R4+3r8gIiyZ/JhftPaOVqGpqT+qpdbCmRFAkepJB6eKWmeDfbtP"
  ],
  [
    "style.css",
    "sha384-kVP2CeQhZliQVjoeDn9f7eIkrf+/+ZqitxHPnhD8RoZ1nRQR0bKi7Kd7ND3kIAV1"
  ],
  [
    "worker.js",
    "sha384-MRSXC/L6fWmqqoPfAd1+Zw1FvxhZE4Lk1axX3WuO0w58J/zs0gZXMsG/3qS/OztL"
  ]
];

const PREFIX = 'pdaemu-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // The hashes make sure these files belong together, even if the site is being updated.
    await Promise.all(FILES.map(async ([path, integrity]) => {
      const response = await fetch(path, { cache: 'reload', integrity });
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
      await cache.put(path, response);
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(request, { ignoreSearch: true })) ?? fetch(request);
  })());
});
