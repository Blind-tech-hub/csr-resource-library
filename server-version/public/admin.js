/* Uploader page. Plain JavaScript, no framework, no build step. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var form = $('upload-form');
  var fileInput = $('file');
  var titleInput = $('title');
  var categoryInput = $('category');
  var descriptionInput = $('description');
  var submitButton = $('submit');
  var statusEl = $('status');
  var listStatus = $('list-status');
  var usageEl = $('usage');
  var bar = $('bar');
  var progressEl = $('progress');
  var rows = $('rows');
  var emptyEl = $('empty');
  var datalist = $('category-list');
  var announced = {};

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

  function setStatus(text, kind) {
    statusEl.textContent = text;
    statusEl.className = 'status' + (kind ? ' ' + kind : '');
  }

  function setBar(percent) {
    bar.style.width = percent + '%';
    progressEl.value = percent;
    progressEl.textContent = percent + ' per cent';
  }

  function el(tag, text, className) {
    var node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function publicUrl(path) {
    return window.location.origin + path;
  }

  function loadConfig() {
    return fetch('/api/config', { headers: { accept: 'application/json' } })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data || !data.ok) throw new Error('config');
        usageEl.textContent = 'Store: ' + formatSize(data.usedBytes) + ' used of ' + formatSize(data.limitBytes)
          + ' (' + data.itemCount + (data.itemCount === 1 ? ' file' : ' files') + '). '
          + 'Files over the limit are refused, and the reason is shown here.';
      })
      .catch(function () {
        usageEl.textContent = 'Could not read how much space is used. Uploads still work; the size check happens on the server.';
      });
  }

  function loadItems() {
    return fetch('/api/items', { headers: { accept: 'application/json' } })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data || !data.ok) throw new Error('items');
        renderRows(data.items || []);
        renderCategories(data.categories || []);
      })
      .catch(function () {
        listStatus.textContent = 'Could not load the list of uploaded files. Reload the page to try again.';
      });
  }

  function renderCategories(categories) {
    datalist.textContent = '';
    categories.forEach(function (name) {
      var option = document.createElement('option');
      option.value = name;
      datalist.appendChild(option);
    });
  }

  function renderRows(items) {
    rows.textContent = '';
    emptyEl.hidden = items.length > 0;
    items.forEach(function (item) {
      var tr = document.createElement('tr');

      var titleCell = document.createElement('td');
      var titleLink = el('a', item.title);
      titleLink.href = publicUrl('/item/' + encodeURIComponent(item.id));
      titleCell.appendChild(titleLink);
      titleCell.appendChild(el('p', item.filename, 'meta'));
      if (item.category) titleCell.appendChild(el('p', item.category, 'meta'));
      tr.appendChild(titleCell);

      tr.appendChild(el('td', formatSize(item.size)));
      tr.appendChild(el('td', formatDate(item.uploadedAt)));

      var linkCell = document.createElement('td');
      var link = el('a', 'Open public page');
      link.href = publicUrl('/item/' + encodeURIComponent(item.id));
      linkCell.appendChild(link);
      tr.appendChild(linkCell);

      var deleteCell = document.createElement('td');
      var button = el('button', 'Delete', 'danger');
      button.type = 'button';
      button.setAttribute('aria-label', 'Delete ' + item.title);
      button.addEventListener('click', function () { removeItem(item, button); });
      deleteCell.appendChild(button);
      tr.appendChild(deleteCell);

      rows.appendChild(tr);
    });
  }

  function removeItem(item, button) {
    var sure = window.confirm('Delete "' + item.title + '"?\n\nIt disappears from the library straight away. This cannot be undone.');
    if (!sure) {
      listStatus.textContent = 'Nothing was deleted.';
      return;
    }
    button.disabled = true;
    fetch('/api/item/' + encodeURIComponent(item.id), { method: 'DELETE' })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data && data.ok) {
          listStatus.textContent = 'Deleted "' + item.title + '". It is no longer on the library.';
          return Promise.all([loadItems(), loadConfig()]);
        }
        button.disabled = false;
        listStatus.textContent = (data && data.error) || 'That file could not be deleted.';
      })
      .catch(function () {
        button.disabled = false;
        listStatus.textContent = 'The delete did not go through. Check the connection and try again.';
      });
  }

  function resetProgress() {
    announced = {};
    setBar(0);
  }

  function upload() {
    var file = fileInput.files && fileInput.files[0];
    if (!file) {
      setStatus('Choose a file first.', 'error');
      fileInput.focus();
      return;
    }

    var params = new URLSearchParams();
    params.set('filename', file.name);
    params.set('title', titleInput.value || file.name);
    params.set('category', categoryInput.value || '');
    params.set('description', descriptionInput.value || '');

    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload?' + params.toString());
    xhr.setRequestHeader('content-type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('accept', 'application/json');

    resetProgress();
    submitButton.disabled = true;
    setStatus('Upload started. Sending ' + file.name + ', ' + formatSize(file.size) + '.', '');

    xhr.upload.onprogress = function (event) {
      if (!event.lengthComputable) return;
      var percent = Math.round((event.loaded / event.total) * 100);
      setBar(percent);
      [25, 50, 75].forEach(function (mark) {
        if (percent >= mark && !announced[mark]) {
          announced[mark] = true;
          setStatus('Uploading. ' + mark + ' per cent of ' + formatSize(file.size) + ' sent.', '');
        }
      });
    };

    xhr.onload = function () {
      submitButton.disabled = false;
      var data = null;
      try { data = JSON.parse(xhr.responseText); } catch (err) { data = null; }

      if (xhr.status === 201 && data && data.ok) {
        setBar(100);
        statusEl.className = 'status ok';
        statusEl.textContent = 'Upload finished. "' + data.item.title + '" is live at ';
        var link = el('a', publicUrl(data.pageUrl));
        link.href = publicUrl(data.pageUrl);
        statusEl.appendChild(link);
        statusEl.appendChild(document.createTextNode('. It is ' + formatSize(data.item.size) + '.'));
        form.reset();
        loadItems();
        loadConfig();
        return;
      }

      setBar(0);
      if (xhr.status === 413) {
        setStatus('The server refused this file because it is bigger than the server\'s own upload limit. '
          + 'This file is ' + formatSize(file.size) + '. Nothing was saved.', 'error');
        return;
      }
      if (xhr.status === 507) {
        setStatus((data && data.error) || ('The store is full. This file is ' + formatSize(file.size) + '. Nothing was saved.'), 'error');
        return;
      }
      if (data && data.error) {
        setStatus(data.error, 'error');
        return;
      }
      setStatus('The upload failed (server said ' + xhr.status + '). Nothing was saved. Try again.', 'error');
    };

    xhr.onerror = function () {
      submitButton.disabled = false;
      setBar(0);
      setStatus('The upload was cut off, so nothing was saved. Check the connection and try again.', 'error');
    };

    xhr.send(file);
  }

  fileInput.addEventListener('change', function () {
    var file = fileInput.files && fileInput.files[0];
    if (file && !titleInput.value) {
      titleInput.value = file.name.replace(/\.[^.]+$/, '');
    }
    if (file) {
      setStatus('Ready to upload ' + file.name + ', ' + formatSize(file.size) + '.', '');
    }
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    upload();
  });

  form.addEventListener('reset', function () {
    resetProgress();
    setStatus('', '');
  });

  loadConfig();
  loadItems();
}());
