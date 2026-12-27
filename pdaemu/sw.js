// Keeps the whole app on this device, so it opens without the internet.
// build.mjs fills these in: a version, and each file with a hash of what's in it.
const VERSION = '6b619cf58c4f';
const FILES = [
  [
    "app.js",
    "sha384-bnVhE4ZPmtQumho5hNtXQaNxkOCliZ+oBSxtUFCFLNAc+oA13ePAzBPLuP5YYeCL"
  ],
  [
    "audio.js",
    "sha384-zwlaR7IU1mh71YMvOZCOvVbGEC21V/cHDf1Z8Mw8+Opt0tvAkpCBNePdPEMGRKeO"
  ],
  [
    "card.js",
    "sha384-J8b/2GPu9LeTpGIyWqmPk3do2aEmILBsI3axd3+IOifKuUc4kOUDI9TRg8uE8xY2"
  ],
  [
    "engine/psion.js",
    "sha384-tB1oRK2iJziYR2GXn8t7hSAM2txml8PJkn6H2bwKmfnU7MgWsTYAQFcvN5EcG8RH"
  ],
  [
    "engine/psion.wasm",
    "sha384-qnOdreFQC2Niz4KYvimkIkU9zOzo11FXNVRFczowDrQJumo/PBHqCkvcXbzyQNRz"
  ],
  [
    "files.js",
    "sha384-RTxsw2X+ISaF+eF7SPM8aU3dXUIhINeWJ3Dd0ZgKsQslxDaYip9CJcqDG4VxD8vO"
  ],
  [
    "icons.js",
    "sha384-5JsWlPOq2FqIzfojqV0ZevuUeSWxvvzCY0Las0aovTv613USncOuXrAXZ5BVJ6dW"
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
    "sha384-TIzNgg0GGy3R5yDZ9Ax37rNoBCaK5uGGBzl6ZC/VTW9EADo/8HXy2jWhLfl80/jz"
  ],
  [
    "input.js",
    "sha384-5TJkO6A79E+Mo8T0oy9ApSGwIDmznSWOwBTliOH/5C54g0/bxjyiZiPnXuA2N9v1"
  ],
  [
    "keyboard.js",
    "sha384-BjD1IK/s2PYhPTmVCO0NAsvq2qbq5TEdSxeb/Wr/hXidqhA1b1OcZGd3m6tAAZtu"
  ],
  [
    "keys.js",
    "sha384-68exXUapQ8KiDCAXW8SDMVZGCg8P2mPefWfR8GwYiOWjfAvVj99K1lX83eRhLsdC"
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
    "sha384-6TZC2Tx3gZ7aEiv9NuxmZUb4i/GqdmWHM1TTbyVvDk68AvEebZN3S7zuC9HjyMTU"
  ],
  [
    "manifest.webmanifest",
    "sha384-vLP8FGi+p4shWY9D/CroN61Ih2VGoTv0pzMBfo8dJa34JfNa24wyuOGXbk0dT/ZW"
  ],
  [
    "models.js",
    "sha384-+G4olFqrA8dpPzGrtVh15Y/cZPHj4DxKwWYsK4mmhx/HYwYAr/CWxNHhZdoXBzEY"
  ],
  [
    "plp.js",
    "sha384-Fk2rojyhgBpOFMaPAWzL/4PcyL5YZB3Aq0fAZ0pOqaWqaA+qm7O7BB7pxY5vcwAw"
  ],
  [
    "psiwin.js",
    "sha384-AaMrubjOYbhPvP71wBcbFmcylXVdPudswV3GFTMiPBHfxc0F75h3S+EhYkuowGr8"
  ],
  [
    "saver.js",
    "sha384-HpJqN7kIfimbM00Wp+kpp9ZsB1mk4y7/aC1UN5mdwZj5If6HRtP6kPVmV6O9PuxI"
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
    "storage.js",
    "sha384-55RXv9jBcAi3Dew2wLeLYdarlZ9jfbdOTuGS+YTu/DOI/X/8sTT6lv7du1ZAyFSM"
  ],
  [
    "style.css",
    "sha384-BYupECElUj1JG5ncJOTaNmpPTvTbAdef8kVyhPpSZbd+T9SCnrUJ6kvujmUJpvy4"
  ],
  [
    "worker.js",
    "sha384-PYDWwsZhOdf3HvdBnMGLdj0GjsaFUdPO/+OUpx4STwESM2PxAPWtjBDSvmm1NHfj"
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
