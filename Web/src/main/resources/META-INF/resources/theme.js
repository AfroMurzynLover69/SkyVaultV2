(function () {
  'use strict';

  var themes = ['mono', 'nord', 'forest', 'amber'];
  var saved = null;
  try {
    saved = localStorage.getItem('skyvaultTheme');
  } catch (error) {
    // Storage can be blocked; the default theme still applies.
  }
  document.documentElement.dataset.theme = themes.indexOf(saved) >= 0 ? saved : 'mono';
})();
