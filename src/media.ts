declare const __IMAGE_FILES__: Record<string,string>;
const images = typeof __IMAGE_FILES__ === 'undefined' ? {} : __IMAGE_FILES__;
export const mediaRoot = 'https://nikhil0512-committs.github.io/PhonePadel';

export function imageUrl(path: string): string {
  return images[path] ? mediaRoot + images[path] : path;
}

if (typeof window !== 'undefined' && Object.keys(images).length) {
  window.addEventListener('error', event => {
    const img = event.target;
    if (img instanceof HTMLImageElement && img.src.startsWith(mediaRoot + '/media/')) {
      img.src = img.src.slice(mediaRoot.length);
    }
  }, true);
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Browser HTTP caching also works in restricted browsing modes.
    });
  }
}
