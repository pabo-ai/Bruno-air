// Offline cache: the whole game is precached on first visit, so it starts
// without a connection afterwards. Bump VERSION when files change.
const VERSION = 'bruno-air-v15';
const FILES = [
"./",
"index.html",
"manifest.webmanifest",
"js/main.js",
"js/ui/hud.js",
"js/ui/input.js",
"js/ui/ui.js",
"js/world/clouds.js",
"js/world/heightfn.js",
"js/world/maps.js",
"js/world/sky.js",
"js/world/structures.js",
"js/world/terrain.js",
"js/world/terrainWorker.js",
"js/world/vegetation.js",
"js/world/water.js",
"js/world/weather.js",
"js/world/world.js",
"js/emergency/emergency.js",
"js/emergency/models.js",
"js/physics/atmosphere.js",
"js/physics/rigidbody.js",
"js/fx/audio.js",
"js/fx/debris.js",
"js/fx/fragments.js",
"js/fx/scars.js",
"js/fx/particles.js",
"js/sim/scenarios.js",
"js/sim/occupants.js",
"js/combat/combat.js",
"js/world/base.js",
"js/world/apron.js",
"js/world/traffic.js",
"js/player/soldier.js",
"js/damage/deform.js",
"js/replay/replay.js",
"js/camera/cameras.js",
"js/core/math.js",
"js/core/textures.js",
"js/aircraft/aircraft.js",
"js/aircraft/builder.js",
"js/aircraft/definitions.js",
"js/aircraft/flightmodel.js",
"vendor/three/LICENSE.txt",
"vendor/three/three.module.js",
"vendor/three/addons/objects/Sky.js",
"vendor/three/addons/postprocessing/EffectComposer.js",
"vendor/three/addons/postprocessing/MaskPass.js",
"vendor/three/addons/postprocessing/OutputPass.js",
"vendor/three/addons/postprocessing/Pass.js",
"vendor/three/addons/postprocessing/RenderPass.js",
"vendor/three/addons/postprocessing/ShaderPass.js",
"vendor/three/addons/postprocessing/UnrealBloomPass.js",
"vendor/three/addons/shaders/CopyShader.js",
"vendor/three/addons/shaders/LuminosityHighPassShader.js",
"vendor/three/addons/shaders/OutputShader.js",
"vendor/three/addons/utils/BufferGeometryUtils.js",
"icons/apple-touch-icon.png",
"icons/favicon.png",
"icons/icon-192.png",
"icons/icon-512.png",
"icons/maskable-512.png"
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // own files: always try the network first (so updates arrive at once),
    // and fall back to the offline copy when there is no connection
    e.respondWith(fetch(req, { cache: 'no-cache' }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })));
  } else if (/fonts\.(googleapis|gstatic)\.com/.test(url.host)) {
    // web fonts: cache when online, serve from cache offline
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => {
      const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); return res;
    }).catch(() => r)));
  }
});
