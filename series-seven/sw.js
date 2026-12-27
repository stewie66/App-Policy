// Keeps the whole app on this device, so it opens without the internet.
// build.mjs fills these in: a version, and each file with a hash of what's in it.
const VERSION = '1d030c0ef7a9';
const FILES = [
  [
    "app.js",
    "sha384-ei13TIldH5jzSC3uF4bkd4DBxnTUz4xdjEN7iwZxIy0TqulJqgpN9o36jFeE91y5"
  ],
  [
    "card.js",
    "sha384-J8b/2GPu9LeTpGIyWqmPk3do2aEmILBsI3axd3+IOifKuUc4kOUDI9TRg8uE8xY2"
  ],
  [
    "engine/psion.js",
    "sha384-ioi2GYV2N5aQ94KIQL4Xy2px7GDnSgkBh+E+0cHTZRNMiZAorfMPsXR+ybu8RAE/"
  ],
  [
    "engine/psion.wasm",
    "sha384-94JkOA2pEzOxmfl7Nk5DaWZLNHsAsdhLtuZ1+DxGj3nRtDu8Yf2F7cpyE+xfLRIC"
  ],
  [
    "icons.js",
    "sha384-y7IZ2yOxaoxLWl8c+b2ANtz8jSfrmg4rwoZJmq7OZvnhnssdWze+H1H/y3PyH1Nt"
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
    "sha384-t4vsZdg4N9tcvPjQBKRucrK9Rzgn8m1tZdq6TJVqaAB2q5AqdM4T+8LcP7XPodNR"
  ],
  [
    "input.js",
    "sha384-4wzs8PK2kTqa+HdRcd2IyMh3KnalQJgBFFIKbQndDG8LHLIkRbsh9i7qLuEcUoxR"
  ],
  [
    "keyboard.js",
    "sha384-0qlyc4mzxjHYMpHW17AoHpIFsqteayu+nKeKjm0qs/DnJPauEkqg6mMumkmBxXMU"
  ],
  [
    "keys.js",
    "sha384-70As9LnjlZQtTJdyV6wvwH0lTMtE/t4cZxovXCetY0cR/iHC/O+U2Mzt5BmdOAlU"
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
    "machine.js",
    "sha384-H+7Yq+GXzhPkre/ndfd+CZMZgakNd0z/VaOBJ+Z5kxix0T+71JxBFnIBI4F0oAIz"
  ],
  [
    "manifest.webmanifest",
    "sha384-+h2R4glzNL/6iOtaRm4O4Hbm02bu912BHi1o0lwpqvcXURNRpVEmYIFISpUsJr1v"
  ],
  [
    "saver.js",
    "sha384-oDBNYRmbhbRI6KoSfhOI7wy9B0tz6CitGYRgDfGAoqdL2NA55oUDUXBNAJr7++8t"
  ],
  [
    "storage.js",
    "sha384-OQJ7Wb3UbR1Qw1paaupTtoKLlyoTW/nlZJ5cy4pAn4xGNF6waIg9TeMBH4VmFP0t"
  ],
  [
    "style.css",
    "sha384-2VcA1uo1X4nK+WxwroVg/eDets926SBArP07aUbucUie4n68N3IAXxHMTzDsQHps"
  ],
  [
    "worker.js",
    "sha384-iZ+bOKXn/bsEU/6fe58U22SJdJufpQc1dkbqiudTVlPVhBREYwq5xBv3o41hMF4D"
  ]
];

const PREFIX = 'series-seven-';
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
