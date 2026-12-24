import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const serverPort = Number(process.env.SERVER_PORT ?? 3000);

/**
 * Ensures /controller and /controller?room=CODE (without trailing slash) serve
 * controller/index.html during Vite dev instead of falling back to the screen page.
 */
function controllerRoutePlugin(): Plugin {
  const rewrite = (
    req: { url?: string },
    _res: unknown,
    next: () => void,
  ) => {
    if (req.url && /^\/controller(\?.*)?$/.test(req.url)) {
      req.url = req.url.replace(/^\/controller/, '/controller/index.html');
    } else if (req.url && /^\/controller\/(\?.*)?$/.test(req.url)) {
      req.url = req.url.replace(/^\/controller\//, '/controller/index.html');
    }
    next();
  };
  return {
    name: 'phonepadel-controller-route',
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

export default defineConfig(({command}) => ({
  define: {
    __MODEL_FILES__: command==='build' ? readFileSync('.game-build/models.json','utf8') : '{}',
    __IMAGE_FILES__: command==='build' ? readFileSync('.game-build/images.json','utf8') : '{}',
  },
  plugins: [controllerRoutePlugin()],
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
    },
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      // Rotate immutable URLs after correcting production MIME headers.
      output: {
        entryFileNames: 'assets/[name]-v2-[hash].js',
        chunkFileNames: 'assets/[name]-v2-[hash].js',
        assetFileNames: 'assets/[name]-v2-[hash][extname]',
      },
      input: {
        screen: resolve(__dirname, 'index.html'),
        controller: resolve(__dirname, 'controller/index.html'),
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/ws': {
        target: `ws://127.0.0.1:${serverPort}`,
        ws: true,
        changeOrigin: false,
        headers: {
          'X-Forwarded-By': 'vite',
        },
      },
      '/api': {
        target: `http://127.0.0.1:${serverPort}`,
        changeOrigin: false,
      },
    },
  },
}));
