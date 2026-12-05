// Carries the visitor's campaign tags (utm_*) and the outside site that sent them (ref) onto links into
// the app, so the app can record where a signup came from (camp4.dev/privacy, "How you found us").
// Without this, every app visit from camp4.dev looks like it came from camp4.dev. No cookie, no storage:
// the values are read from this page's own URL and referrer and added to the link at the moment it's
// followed (capture phase, so links the page renders later are covered too).
(function () {
  var KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  var here = new URLSearchParams(location.search);
  var carry = [];
  KEYS.forEach(function (k) {
    var v = here.get(k);
    if (v) carry.push([k, v]);
  });
  try {
    var host = new URL(document.referrer).hostname.toLowerCase();
    if (host !== 'camp4.dev' && host.slice(-10) !== '.camp4.dev') carry.push(['ref', document.referrer]);
  } catch (e) { /* no referrer, or not a URL: nothing to carry */ }
  if (!carry.length) return;

  function tag(a) {
    var u;
    try { u = new URL(a.href); } catch (e) { return; }
    if (u.hostname !== 'app.camp4.dev') return;
    carry.forEach(function (kv) {
      if (!u.searchParams.has(kv[0])) u.searchParams.set(kv[0], kv[1]);
    });
    a.href = u.toString();
  }
  function onLink(e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (a) tag(a);
  }
  // click: ordinary follow; auxclick: middle-click into a new tab; contextmenu: "open in new tab".
  ['click', 'auxclick', 'contextmenu'].forEach(function (t) { document.addEventListener(t, onLink, true); });
})();
