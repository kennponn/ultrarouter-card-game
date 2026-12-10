(() => {
  if (!window.isSecureContext || !navigator.serviceWorker) return;
  const workers = navigator.serviceWorker;
  const url = new URL('game-images-sw.js', document.baseURI);
  const controlsGame = () => workers.controller?.scriptURL === url.href;
  const registration = workers.register(url, {updateViaCache: 'none'});
  if (controlsGame()) {
    registration.catch(() => {});
    return;
  }
  document.documentElement.dataset.startingImageCache = '';
  window.gameImagesReady = new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer);
      workers.removeEventListener('controllerchange', onChange);
      delete document.documentElement.dataset.startingImageCache;
      resolve();
    };
    const onChange = () => { if (controlsGame()) finish(); };
    const timer = setTimeout(finish, 2000);
    workers.addEventListener('controllerchange', onChange);
    registration.then(onChange, finish);
  });
})();
