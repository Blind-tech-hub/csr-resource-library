/* Progressive enhancement for the public library.
   The page already works without JavaScript: the list and the search are rendered
   on the server. This only makes the search filter while you type. */
(function () {
  'use strict';

  var form = document.querySelector('.filters');
  var search = document.getElementById('q');
  var category = document.getElementById('category');
  var list = document.getElementById('items');
  var count = document.getElementById('count');
  var status = document.getElementById('status');
  if (!form || !search || !category || !count || !status) return;

  var timer = null;
  var sequence = 0;

  function formatSize(bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n + ' bytes';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  }

  function formatDate(iso) {
    try {
      return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (err) {
      return '';
    }
  }

  function el(tag, text, className) {
    var node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function buildList(items) {
    var ul = document.createElement('ul');
    ul.className = 'items';
    ul.id = 'items';
    items.forEach(function (item) {
      var li = el('li', null, 'item');
      var heading = el('h3');
      var titleLink = el('a', item.title);
      titleLink.href = '/item/' + encodeURIComponent(item.id);
      heading.appendChild(titleLink);
      li.appendChild(heading);

      var meta = el('p', null, 'meta');
      meta.appendChild(el('span', item.category || 'Uncategorised', 'category'));
      meta.appendChild(document.createTextNode(' \u00b7 ' + formatSize(item.size) + ' \u00b7 '));
      var time = el('time', formatDate(item.uploadedAt));
      time.setAttribute('datetime', item.uploadedAt);
      meta.appendChild(time);
      li.appendChild(meta);

      if (item.description) li.appendChild(el('p', item.description, 'snippet'));

      var actions = el('p', null, 'actions');
      var download = el('a', 'Download ' + item.filename);
      download.href = '/file/' + encodeURIComponent(item.id) + '/' + encodeURIComponent(item.filename || 'file');
      download.setAttribute('download', '');
      actions.appendChild(download);
      actions.appendChild(el('span', ' (' + formatSize(item.size) + ')', 'size'));
      li.appendChild(actions);

      ul.appendChild(li);
    });
    return ul;
  }

  function replaceList(items, total, filtered) {
    var existing = document.getElementById('items');
    if (items.length === 0) {
      if (existing) existing.remove();
      var empty = document.querySelector('.empty');
      if (!empty) {
        empty = el('p', null, 'empty');
        count.parentNode.insertBefore(empty, count.nextSibling);
      }
      empty.textContent = filtered
        ? 'No files match your search. Try a shorter word, or clear the search.'
        : 'No files have been uploaded yet.';
    } else {
      var emptyNode = document.querySelector('.empty');
      if (emptyNode) emptyNode.remove();
      var fresh = buildList(items);
      if (existing) existing.replaceWith(fresh);
      else count.parentNode.insertBefore(fresh, count.nextSibling);
    }
    count.textContent = filtered
      ? items.length + ' of ' + total + ' files'
      : total + (total === 1 ? ' file' : ' files');
    status.textContent = filtered
      ? items.length + (items.length === 1 ? ' file matches' : ' files match') + '.'
      : 'Showing all ' + total + (total === 1 ? ' file' : ' files') + '.';
  }

  function refresh() {
    var q = search.value.trim();
    var cat = category.value;
    var filtered = Boolean(q || cat);
    var mine = ++sequence;
    var params = new URLSearchParams();
    if (q) params.set('q', q);
    if (cat) params.set('category', cat);

    fetch('/api/items?' + params.toString(), { headers: { accept: 'application/json' } })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (mine !== sequence || !data || !data.ok) return;
        replaceList(data.items || [], data.total || 0, filtered);
      })
      .catch(function () {
        if (mine !== sequence) return;
        status.textContent = 'Live search is not available. Press "Show results" to search.';
      });
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(refresh, 250);
  }

  search.addEventListener('input', schedule);
  category.addEventListener('change', schedule);
}());
