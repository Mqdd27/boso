// Offline cache. Precaches the app shell, static files and pack JSON at install; pack audio is
// cached the first time it plays. Each deploy gets a new cache and the old one is dropped.
import { self } from '$app/service-worker';
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';

const CACHE = `boso-${version}`;
const abs = (p: string) => '/' + p.replace(/^\//, '');
const isAudio = (path: string) => /^\/packs\/[^/]+\/audio\//.test(path);
// ponytail: audio is cached on first play, not precached; precache it once packs are small enough
// or add a "download course" button if learners need audio for lessons they never opened online.
const PRECACHE = [...immutable, ...assets].map((a) => abs(a.path)).filter((p) => !isAudio(p));
const precached = new Set(PRECACHE);

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll(['/', ...PRECACHE]))
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	);
});

async function respond(request: Request, path: string): Promise<Response> {
	const cache = await caches.open(CACHE);
	if (precached.has(path)) {
		const hit = await cache.match(path);
		if (hit) return hit;
	}
	if (isAudio(path)) {
		const hit = await cache.match(path);
		if (hit) return hit;
		// <audio> sends Range requests and a 206 can't be cached, so fetch the whole file.
		const res = await fetch(path);
		if (res.ok) await cache.put(path, res.clone());
		return res;
	}
	try {
		return await fetch(request);
	} catch (err) {
		// Offline: every page is the same SPA shell.
		const shell = request.mode === 'navigate' && (await cache.match('/'));
		if (shell) return shell;
		throw err;
	}
}

self.addEventListener('fetch', (event) => {
	const { request } = event;
	const url = new URL(request.url);
	if (request.method !== 'GET' || url.origin !== location.origin) return;
	if (url.pathname.startsWith('/api/')) return;
	event.respondWith(respond(request, url.pathname));
});
