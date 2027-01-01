/* NpBeat, premier fichier chargé : un navigateur trop ancien reçoit une explication au lieu d'une page blanche.
   Écrit exprès dans l'ancien JavaScript, pour être compris partout. Seuils : iOS 16.4, Chrome et Edge 103, Firefox 113, Samsung Internet 20. */
(function () {
  var ok = false;
  try { new RegExp('(?<=a)b'); ok = !!(window.OfflineAudioContext && window.DecompressionStream && [].findLast && window.Worker); } catch (e) {}
  if (ok) return;
  var pomme = /iPhone|iPad|iPod/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  window.NPBEAT_VIEUX = 1;
  function dire() {
    var b = document.createElement('div'); b.id = 'vieux'; b.setAttribute('role', 'alert');
    b.style.cssText = 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:99;overflow:auto;padding:34px 21px;background:#fbf9fa;color:#2b2224;font:500 17px/1.5 system-ui,sans-serif';
    b.innerHTML = '<h1 style="font-size:24px;margin:0 0 13px">Ce navigateur est trop ancien pour NpBeat</h1><p style="margin:0 0 13px">' + (pomme ? 'Il faut iOS ou iPadOS 16.4 au moins. Ouvre Réglages, Général, Mise à jour logicielle, puis reviens ici.' : 'Mets-le à jour, ou ouvre NpBeat dans une version récente de Chrome, Edge, Firefox, Safari ou Samsung Internet.') + '</p><p style="margin:0">Rien n’est effacé : tes titres déjà enregistrés sur cet appareil restent en place.</p>';
    document.body.appendChild(b);
  }
  if (document.body) dire(); else document.addEventListener('DOMContentLoaded', dire);
})();
