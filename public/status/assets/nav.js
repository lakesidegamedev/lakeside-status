/* Lakeside Games — shared navigation
   One progressive enhancement for every page:
   - mobile menu toggle (with aria state and outside click / Escape)
   - accessible Games disclosure (click, Escape, outside click, arrow keys)
   - current-section highlighting based on the URL
   - footer year
*/
(function () {
  "use strict";

  var nav = document.querySelector("nav[aria-label='Primary']") || document.querySelector(".site-nav") || document.querySelector(".topbar nav");
  if (!nav) return;

  var toggle = nav.querySelector(".nav-toggle") || document.querySelector(".nav-toggle");
  var panel = nav.querySelector(".site-nav") || nav.querySelector(".nav-links");
  if (!panel && nav.classList.contains("site-nav")) panel = nav;
  var header = nav.closest(".site-header") || nav.closest(".topbar") || document.querySelector(".site-header");
  var games = nav.querySelector(".nav-games");
  var gamesSummary = games ? games.querySelector("summary") : null;

  if (!panel) return;
  if (!panel.id) panel.id = "site-nav";
  if (toggle) {
    toggle.setAttribute("aria-controls", panel.id);
    toggle.setAttribute("aria-expanded", panel.classList.contains("open") ? "true" : "false");
  }

  function setMenu(open) {
    panel.classList.toggle("open", open);
    if (toggle) {
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    }
  }

  function closeGames() {
    if (games && games.open) games.open = false;
  }

  if (toggle) {
    toggle.addEventListener("click", function () {
      setMenu(!panel.classList.contains("open"));
      if (panel.classList.contains("open")) closeGames();
    });
  }

  // Any link click closes the mobile panel.
  panel.addEventListener("click", function (event) {
    if (event.target.closest("a")) {
      setMenu(false);
      closeGames();
    }
  });

  document.addEventListener("click", function (event) {
    if (header && header.contains(event.target)) return;
    if (nav.contains(event.target)) return;
    setMenu(false);
    closeGames();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      setMenu(false);
      closeGames();
      if (toggle && document.activeElement && nav.contains(document.activeElement)) {
        toggle.focus();
      }
    }
  });

  // A disclosure that also works from the keyboard without trapping focus.
  if (games && gamesSummary) {
    gamesSummary.addEventListener("keydown", function (event) {
      var items = games.querySelectorAll(".nav-games-menu a");
      if (!items.length) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        games.open = true;
        items[0].focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        games.open = true;
        items[items.length - 1].focus();
      }
    });

    games.addEventListener("keydown", function (event) {
      var items = Array.prototype.slice.call(games.querySelectorAll(".nav-games-menu a"));
      var index = items.indexOf(document.activeElement);
      if (index === -1) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        items[(index + 1) % items.length].focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        items[(index - 1 + items.length) % items.length].focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === "End") {
        event.preventDefault();
        items[items.length - 1].focus();
      }
    });

    // Keep the disclosure honest when the viewport changes.
    window.addEventListener("resize", function () {
      if (window.innerWidth > 960) setMenu(false);
    }, { passive: true });
  }

  // Highlight the current section, including nested paths.
  var path = window.location.pathname || "/";
  function matches(prefix) {
    var value = String(prefix || "").trim();
    if (!value) return false;
    var normalized = value.endsWith("/") ? value : value + "/";
    return path === value || path.indexOf(normalized) === 0;
  }

  var items = nav.querySelectorAll("[data-nav-prefix]");
  for (var i = 0; i < items.length; i++) {
    var prefixes = (items[i].getAttribute("data-nav-prefix") || "").split(/\s+/);
    var active = prefixes.some(matches);
    if (!active) continue;
    items[i].classList.add("active");
    items[i].setAttribute("aria-current", "page");
  }

  var year = document.querySelectorAll("[data-year]");
  for (var j = 0; j < year.length; j++) year[j].textContent = String(new Date().getFullYear());
}());
