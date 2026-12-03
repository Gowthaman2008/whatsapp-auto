export const contentTypes = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8',
  '.json':'application/json; charset=utf-8', '.pdf':'application/pdf',
  '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.jpeg':'image/jpeg', '.jpg':'image/jpeg', '.avif':'image/avif',
  '.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf',
  '.wasm':'application/wasm','.gz':'application/gzip','.txt':'text/plain; charset=utf-8', '.md':'text/plain; charset=utf-8'
};

export function assetHeaders(path) {
  const i=path.lastIndexOf('.');
  return {
    'Content-Type':contentTypes[path.slice(i).toLowerCase()] || 'application/octet-stream',
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'strict-origin-when-cross-origin',
    'Cache-Control':path.startsWith('/vendor/') || path.startsWith('/fonts/') ? 'private, max-age=86400' : 'private, no-cache'
  };
}
