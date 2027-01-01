window.NPBEAT_PWA = 1;
/* Encadrée par un site étranger, l'application ne montre rien : un clic ne peut pas y être détourné */
if (top !== self) document.documentElement.style.display = 'none';
window.NPBEAT_VIDEO = new URL('video/', location.href.split(/[?#]/)[0]).href;
addEventListener('load', () => navigator.serviceWorker?.register('../sw.js', { scope: '../' }).catch(() => {}));
