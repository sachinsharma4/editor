const CACHE_NAME = 'texmark-pwa-v1';
const CDN_ASSETS = [
            'https://unpkg.com/lucide@latest',
            'https://cdn.jsdelivr.net/npm/marked/marked.min.js',
            'https://cdn.jsdelivr.net/npm/dompurify@3.0.11/dist/purify.min.js',
            'https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/katex.min.css',
            'https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/katex.min.js'
          ];

          self.addEventListener('install', (event) => {
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => {
                return Promise.allSettled(CDN_ASSETS.map((url) => cache.add(url)));
              }).then(() => self.skipWaiting())
            );
          });

          self.addEventListener('activate', (event) => {
            event.waitUntil(self.clients.claim());
          });

          function queueShareInIDB(payload) {
            return new Promise((resolve) => {
              const req = indexedDB.open('EditorVaultDB', 1);
              req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains('files')) {
                  db.createObjectStore('files', { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains('shared_inbox')) {
                  db.createObjectStore('shared_inbox', { keyPath: 'id', autoIncrement: true });
                }
              };
              req.onsuccess = (e) => {
                const db = e.target.result;
                const tx = db.transaction('shared_inbox', 'readwrite');
                tx.objectStore('shared_inbox').add({ ...payload, receivedAt: Date.now() });
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
              };
              req.onerror = () => resolve();
            });
          }

          self.addEventListener('fetch', (event) => {
            const url = new URL(event.request.url);

            // Intercept Web Share Target POST requests
            if (event.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
              event.respondWith((async () => {
                try {
                  const formData = await event.request.formData();
                  const title = formData.get('title') || '';
                  const text = formData.get('text') || '';
                  const sharedUrl = formData.get('url') || '';
                  const files = formData.getAll('shared_files');

                  let fileName = title ? title.replace(/[^a-zA-Z0-9._-]/g, '_') + '.md' : 'shared_note.md';
                  let fileContent = [title ? '# ' + title : '', text, sharedUrl].filter(Boolean).join('\\n\\n');

                  if (files && files.length > 0 && files[0] && typeof files[0].text === 'function') {
                    fileName = files[0].name || fileName;
                    fileContent = await files[0].text();
                  }

                  const payload = { title, text, url: sharedUrl, fileName, fileContent };
                  await queueShareInIDB(payload);

                  const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
                  for (const client of clientsList) {
                    client.postMessage({ type: 'WEB_SHARE_TARGET', payload });
                  }
                } catch (err) {
                  console.error('Share target SW error:', err);
                }
                return Response.redirect('./?shared=1', 303);
              })());
              return;
            }

            // Stale-while-revalidate for GET requests
            if (event.request.method === 'GET') {
              event.respondWith(
                caches.match(event.request).then((cached) => {
                  const networkFetch = fetch(event.request).then((res) => {
                    if (res && res.status === 200) {
                      const copy = res.clone();
                      caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
                    }
                    return res;
                  }).catch(() => cached);
                  return cached || networkFetch;
                })
              );
            }
          });
        

        
