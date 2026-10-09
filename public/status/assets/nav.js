(function () {
  'use strict';

  var nav = document.querySelector('nav[aria-label="Primary"]') || document.querySelector('.topbar nav');
  if (!nav) return;

  var toggle = nav.querySelector('.nav-toggle');
  var links = nav.querySelector('.nav-links');
  if (nav.getAttribute('aria-label') !== 'Primary' && links) {
    nav.setAttribute('aria-label', 'Primary');
    if (toggle) {
      toggle.removeAttribute('onclick');
      toggle.setAttribute('aria-controls', 'site-nav');
    }
    if (!links.id) links.id = 'site-nav';
    var legacyGames = links.querySelector('a[href="/#games"]');
    if (legacyGames) {
      var details = document.createElement('details');
      details.className = 'nav-games';
      var summary = document.createElement('summary');
      summary.textContent = 'Games';
      summary.setAttribute('data-nav-prefix', '/a-house-divided/ /metroforge/ /electioneer/ /games/');
      var menu = document.createElement('div');
      menu.className = 'nav-games-menu';
      [
        ['/a-house-divided/', 'A House Divided'],
        ['/metroforge/', 'MetroForge'],
        ['/electioneer/', 'Margin of Victory'],
        ['/games/grand-century/', 'Grand Century'],
        ['/games/rialto/', 'Rialto'],
        ['/games/verdigris/', 'Verdigris'],
        ['/games/ink-and-influence/', 'Ink & Influence'],
      ].forEach(function (item) {
        var link = document.createElement('a');
        link.href = item[0];
        link.textContent = item[1];
        menu.appendChild(link);
      });
      details.appendChild(summary);
      details.appendChild(menu);
      legacyGames.replaceWith(details);
    }
    links.querySelectorAll(':scope > a').forEach(function (item) {
      var href = item.getAttribute('href') || '';
      if (href.indexOf('/store/') === 0) item.setAttribute('data-nav-prefix', '/store/');
      else if (href.indexOf('/news/') === 0) item.setAttribute('data-nav-prefix', '/news/');
      else if (href.indexOf('/account') === 0) item.setAttribute('data-nav-prefix', '/account');
      else if (href.indexOf('/download/') === 0) item.setAttribute('data-nav-prefix', '/download/');
      else if (href.indexOf('/status') === 0) item.setAttribute('data-nav-prefix', '/status');
    });
  }
  var path = window.location.pathname || '/';

  function matchesPrefix(prefixes) {
    return prefixes.split(/\s+/).some(function (prefix) {
      if (!prefix) return false;
      var normalized = prefix.endsWith('/') ? prefix : prefix + '/';
      return path === prefix || path.indexOf(normalized) === 0;
    });
  }

  nav.querySelectorAll('[data-nav-prefix]').forEach(function (item) {
    if (!matchesPrefix(item.getAttribute('data-nav-prefix'))) return;
    item.classList.add('active');
    item.setAttribute('aria-current', 'page');
    // Highlight the Games summary for game routes, but keep its menu closed
    // until the visitor deliberately opens it. An active route should not
    // cover the page hero on first load.
  });

  if (toggle && links) {
    toggle.addEventListener('click', function () {
      var open = links.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    });

    links.addEventListener('click', function (event) {
      if (event.target.closest('a')) {
        links.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'Open menu');
      }
    });

    document.addEventListener('click', function (event) {
      if (nav.contains(event.target)) return;
      links.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Open menu');
    });
  }
}());
