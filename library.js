/* Search and category filtering on the static pages. The list itself is already
   in the HTML, so everything below is enhancement: with JavaScript off, every
   file is still listed and every category still has its own page. */
(function () {
  'use strict';

  var search = document.getElementById('q');
  var select = document.getElementById('category');
  var list = document.getElementById('items');
  var count = document.getElementById('count');
  var status = document.getElementById('status');
  var noMatch = document.getElementById('no-match');
  if (!search || !count || !status) return;

  var entries = list
    ? Array.prototype.slice.call(list.querySelectorAll('.item')).map(function (li) {
      return {
        node: li,
        text: (li.getAttribute('data-search') || li.textContent || '').toLowerCase(),
        category: (li.getAttribute('data-category') || '').toLowerCase(),
      };
    })
    : [];
  var total = entries.length;
  var timer = null;

  function plural(n) { return n === 1 ? 'file' : 'files'; }

  function apply() {
    var query = search.value.trim().toLowerCase();
    var category = select ? select.value.toLowerCase() : '';
    var shown = 0;
    entries.forEach(function (entry) {
      var match = (!query || entry.text.indexOf(query) !== -1)
        && (!category || entry.category === category);
      entry.node.hidden = !match;
      if (match) shown += 1;
    });
    var filtered = Boolean(query || category);
    count.textContent = filtered
      ? shown + ' of ' + total + ' ' + plural(total)
      : total + ' ' + plural(total);
    status.textContent = filtered
      ? shown + ' ' + (shown === 1 ? 'file matches' : 'files match') + '.'
      : 'Showing all ' + total + ' ' + plural(total) + '.';
    if (noMatch) noMatch.hidden = !(shown === 0 && total > 0);
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(apply, 150);
  }

  search.addEventListener('input', schedule);
  if (select) select.addEventListener('change', schedule);
}());
