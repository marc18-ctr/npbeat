/* Adresse principale : elle ouvre l'application. Les anciens liens (grille #g=, liste #file=, ?v=) et le partage d'une icône
   installée quand la page vidéo était ici (?url=, ?text=) vont à la page vidéo. Les deux destinations sont fixes : rien de l'adresse ne peut mener ailleurs. */
(function () {
  var q = new URLSearchParams(location.search), h = location.hash, yt = /(youtu\.be\/|youtube\.com\/)/;
  var video = /^#(g|file)=/.test(h) || q.has('v') || yt.test(q.get('url') || '') || yt.test(q.get('text') || '');
  location.replace(video ? 'app/video/' + location.search + h : 'app/');
})();
