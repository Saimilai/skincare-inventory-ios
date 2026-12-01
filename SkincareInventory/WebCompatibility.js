/*
 * The site remains unchanged. This document-start adapter hands its existing
 * JSON/XLSX Blob downloads to the app's native file share controller, and adds
 * the native App update entry at the end of the site's My page.
 */
(function () {
  'use strict';

  var TRUSTED_ORIGIN = 'https://skincare-k-test-20261115.pages.dev';
  var MAX_FILE_BYTES = 20 * 1024 * 1024;
  var JSON_MIME = 'application/json';
  var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  var handler;
  try {
    handler = window.webkit && window.webkit.messageHandlers &&
      window.webkit.messageHandlers.inventoryFiles;
    if (window.top !== window || window.location.origin !== TRUSTED_ORIGIN ||
        !handler || typeof handler.postMessage !== 'function' ||
        window.__inventoryFileBridgeVersion) return;
  } catch (_) {
    return;
  }

  var objectURLs = new Map();
  var pending = Object.create(null);
  var activeRequest = null;
  var sequence = 0;
  var originalCreate = URL.createObjectURL.bind(URL);
  var originalRevoke = URL.revokeObjectURL.bind(URL);
  var originalClick = HTMLAnchorElement.prototype.click;
  var originalShare = typeof navigator.share === 'function' ? navigator.share.bind(navigator) : null;
  var originalCanShare = typeof navigator.canShare === 'function' ? navigator.canShare.bind(navigator) : null;

  function failure(name, message) {
    return new DOMException(message, name);
  }

  function fileDetails(blob, proposedName) {
    if (!(blob instanceof Blob) || !Number.isFinite(blob.size) || blob.size <= 0) {
      throw failure('NotSupportedError', '无法分享空文件或无效文件。');
    }
    if (blob.size > MAX_FILE_BYTES) {
      throw failure('NotSupportedError', '文件超过 20 MB，请减少内容后重试。');
    }
    // A download attribute is a suggested name, never a filesystem path.
    var filename = String(proposedName || '').replace(/\\/g, '/').split('/').pop()
      .replace(/[\u0000-\u001f\u007f:]/g, '_').trim();
    var extension = /\.(json|xlsx)$/i.exec(filename);
    if (!extension || filename.length === extension[0].length || filename.charAt(0) === '.') {
      throw failure('NotSupportedError', '仅支持 JSON 备份和 Excel 表格。');
    }
    var suffix = extension[0].toLowerCase();
    var basename = filename.slice(0, -extension[0].length);
    // Native validation uses UTF-8 bytes. Count complete Unicode code points so
    // long Chinese names and emoji fit the same limit without split surrogates.
    var remainingBytes = 240 - suffix.length;
    var safeBasename = '';
    var characters = Array.from(basename);
    for (var i = 0; i < characters.length; i++) {
      var codePoint = characters[i].codePointAt(0);
      var byteLength = codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
      if (byteLength > remainingBytes) break;
      safeBasename += characters[i];
      remainingBytes -= byteLength;
    }
    filename = safeBasename + suffix;
    var expectedMIME = suffix === '.json' ? JSON_MIME : XLSX_MIME;
    var declaredMIME = String(blob.type || '').split(';')[0].trim().toLowerCase();
    if (declaredMIME && declaredMIME !== 'application/octet-stream' && declaredMIME !== expectedMIME) {
      throw failure('NotSupportedError', '文件类型与扩展名不一致。');
    }
    return { filename: filename, mimeType: expectedMIME };
  }

  function settle(requestId, result) {
    if (typeof requestId !== 'string' || !pending[requestId]) return;
    var operation = pending[requestId];
    delete pending[requestId];
    if (activeRequest === requestId) activeRequest = null;
    if (result && result.status === 'shared') {
      operation.resolve();
    } else if (result && result.status === 'cancelled') {
      operation.reject(failure('AbortError', '已取消分享。'));
    } else {
      var error = failure('OperationError', result && typeof result.message === 'string' ?
        result.message : '文件分享失败，请重试。');
      // The native coordinator already presents a visible error banner.
      error.inventoryNativeHandled = true;
      operation.reject(error);
    }
  }

  function sendFile(blob, filename) {
    var details;
    try { details = fileDetails(blob, filename); }
    catch (error) { return Promise.reject(error); }
    if (activeRequest !== null) {
      // AbortError deliberately suppresses the site's automatic backup-download
      // fallback when a second tap occurs while the first share sheet is open.
      return Promise.reject(failure('AbortError', '请先完成当前文件操作。'));
    }
    var requestId = 'inventory-file-' + (++sequence);
    activeRequest = requestId;
    return new Promise(function (resolve, reject) {
      pending[requestId] = { resolve: resolve, reject: reject };
      var reader = new FileReader();
      function readFailed(message) {
        delete pending[requestId];
        if (activeRequest === requestId) activeRequest = null;
        reject(failure('NotReadableError', message));
      }
      reader.onerror = function () { readFailed('无法读取导出文件，请重试。'); };
      reader.onabort = function () { readFailed('文件读取已取消。'); };
      reader.onload = function () {
        if (!pending[requestId]) return;
        var result = reader.result;
        if (typeof result !== 'string' || result.indexOf(';base64,') < 0) {
          readFailed('无法编码导出文件，请重试。');
          return;
        }
        try {
          handler.postMessage({
            requestId: requestId,
            filename: details.filename,
            mimeType: details.mimeType,
            base64Data: result.slice(result.indexOf(',') + 1)
          });
        } catch (_) {
          readFailed('无法打开系统分享菜单，请重试。');
        }
      };
      try { reader.readAsDataURL(blob); }
      catch (_) { readFailed('无法读取导出文件，请重试。'); }
    });
  }

  function reportDownloadFailure(error) {
    if (!error || error.name === 'AbortError') return;
    if (window.console && typeof window.console.warn === 'function') {
      window.console.warn('Inventory file export failed:', error.message);
    }
    if (!error.inventoryNativeHandled && typeof window.alert === 'function') {
      window.alert(error.message || '文件导出失败，请重试。');
    }
  }

  function interceptDownload(anchor) {
    if (!anchor || !anchor.hasAttribute('download')) return false;
    var blob = objectURLs.get(anchor.href);
    if (!blob) return false;
    // Keep this Blob alive before the website revokes its object URL. The file
    // conversion is asynchronous, and the original site revokes JSON URLs fast.
    var filename = anchor.download;
    sendFile(blob, filename).catch(reportDownloadFailure);
    return true;
  }

  URL.createObjectURL = function (object) {
    var url = originalCreate(object);
    if (object instanceof Blob) objectURLs.set(url, object);
    return url;
  };
  URL.revokeObjectURL = function (url) {
    objectURLs.delete(String(url));
    return originalRevoke(url);
  };
  HTMLAnchorElement.prototype.click = function () {
    if (interceptDownload(this)) return;
    return originalClick.apply(this, arguments);
  };
  document.addEventListener('click', function (event) {
    var target = event.target;
    var anchor = target && typeof target.closest === 'function' ? target.closest('a[download]') : null;
    if (interceptDownload(anchor)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  Object.defineProperty(navigator, 'canShare', {
    configurable: true,
    value: function (data) {
      if (data && data.files !== undefined) {
        try {
          if (!Array.isArray(data.files) || data.files.length !== 1) return false;
          fileDetails(data.files[0], data.files[0].name);
          return true;
        } catch (_) { return false; }
      }
      return originalCanShare ? originalCanShare(data) : false;
    }
  });
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: function (data) {
      if (data && data.files !== undefined) {
        if (!Array.isArray(data.files) || data.files.length !== 1) {
          return Promise.reject(failure('NotSupportedError', '每次仅支持分享一个备份或表格。'));
        }
        return sendFile(data.files[0], data.files[0].name).catch(function (error) {
          // The website retries non-AbortError failures as a Blob download.
          // Native failures already have a visible error banner, so suppress
          // that fallback instead of reopening a second native operation.
          if (error && error.inventoryNativeHandled) {
            throw failure('AbortError', error.message);
          }
          throw error;
        });
      }
      return originalShare ? originalShare(data) : Promise.reject(failure('NotSupportedError', '当前内容不支持分享。'));
    }
  });
  Object.defineProperty(window, '__inventoryFileBridgeComplete', {
    configurable: false,
    writable: false,
    value: settle
  });
  Object.defineProperty(window, '__inventoryFileBridgeVersion', { value: 1 });
})();

/* The App-only update entry belongs to the My page, in its normal scroll flow. */
(function () {
  'use strict';

  var handler;
  try {
    handler = window.webkit && window.webkit.messageHandlers &&
      window.webkit.messageHandlers.inventoryUpdates;
    if (window.top !== window ||
        window.location.origin !== 'https://skincare-k-test-20261115.pages.dev' ||
        !handler || typeof handler.postMessage !== 'function' ||
        window.__inventoryAppUpdates) return;
  } catch (_) {
    return;
  }

  var state = { version: '', availableVersion: '' };
  var versionLabel;
  var updateLabel;

  function version(value) {
    return typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value) ? value : '';
  }

  function isNewer(candidate, current) {
    if (!candidate || !current) return false;
    var next = candidate.split('.');
    var installed = current.split('.');
    for (var i = 0; i < 3; i++) {
      var a = next[i].replace(/^0+(?=\d)/, '');
      var b = installed[i].replace(/^0+(?=\d)/, '');
      if (a.length !== b.length) return a.length > b.length;
      if (a !== b) return a > b;
    }
    return false;
  }

  function paint() {
    if (!versionLabel) return;
    versionLabel.textContent = state.version ? '当前 App ' + state.version : '查看版本与更新';
    var hasUpdate = isNewer(state.availableVersion, state.version);
    updateLabel.textContent = hasUpdate ? '有新版' : '';
  }

  function update(value) {
    if (!value || typeof value !== 'object') return;
    state.version = version(value.version);
    state.availableVersion = version(value.availableVersion);
    paint();
  }

  Object.defineProperty(window, '__inventoryAppUpdates', {
    value: Object.freeze({ update: update })
  });

  function install() {
    var page = document.querySelector('#view-me .my-page');
    if (!page || document.getElementById('inventory-app-updates')) return;

    var section = document.createElement('section');
    section.id = 'inventory-app-updates';
    section.className = 'my-section';
    section.style.cssText = 'padding-top:0;padding-bottom:0;border-top:1px solid var(--line);border-bottom:0;';

    var button = document.createElement('button');
    button.id = 'inventory-app-updates-button';
    button.type = 'button';
    button.className = 'row-btn';
    button.setAttribute('aria-label', 'App 更新');
    button.setAttribute('aria-describedby', 'inventory-app-updates-version inventory-app-updates-status');
    button.style.cssText = 'margin:0;padding:15px 0;min-height:52px;border:0;border-radius:0;background:transparent;font-size:12px;';

    var title = document.createElement('span');
    title.textContent = 'App 更新';
    versionLabel = document.createElement('small');
    versionLabel.id = 'inventory-app-updates-version';
    versionLabel.style.cssText = 'display:block;margin-top:3px;color:var(--txt3);font-size:10px;';
    title.appendChild(versionLabel);
    button.appendChild(title);

    var trailing = document.createElement('span');
    trailing.className = 'chev';
    trailing.style.cssText = 'display:flex;align-items:center;gap:9px;';
    updateLabel = document.createElement('span');
    updateLabel.id = 'inventory-app-updates-status';
    updateLabel.style.cssText = 'color:var(--accent);font-size:10px;';
    trailing.appendChild(updateLabel);
    var arrow = document.createElement('span');
    arrow.textContent = '›';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.style.fontSize = '18px';
    trailing.appendChild(arrow);
    button.appendChild(trailing);

    button.addEventListener('click', function () {
      handler.postMessage({ action: 'openUpdates' });
    });
    section.appendChild(button);
    page.appendChild(section);
    paint();
    handler.postMessage({ action: 'ready' });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', install, { once: true });
  } else {
    install();
  }
})();
