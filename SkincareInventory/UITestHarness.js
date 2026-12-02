/* Only injected by Debug builds with the explicit -ui-testing launch argument.
 * Runs on the genuine site in a disposable simulator, using fictional data. */
(function () {
  'use strict';
  if (window.top !== window || location.origin !== 'https://skincare-k-test-20261115.pages.dev') return;
  function install() {
    if (!window.__skincare || !window.__inventoryFileBridgeVersion) {
      setTimeout(install, 100); return;
    }
    var api = window.__skincare;
    var lastJSONExport;
    var originalCreateObjectURL=URL.createObjectURL.bind(URL);
    URL.createObjectURL=function(blob) {
      if(blob.type.split(';')[0]==='application/json')lastJSONExport=blob;
      return originalCreateObjectURL(blob);
    };
    var panel = document.createElement('section');
    panel.id = 'inventory-ui-tests';
    panel.setAttribute('aria-label', 'Inventory test harness');
    panel.style.cssText = 'position:fixed;inset:60px 12px 60px;z-index:2147483647;overflow:auto;background:#101b16;color:white;padding:14px;border:2px solid #a6c7a8;font:16px sans-serif;display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:min-content;align-content:start;gap:7px;';
    var status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.style.cssText = 'min-height:40px;white-space:pre-wrap;grid-column:1 / -1;';
    panel.appendChild(status);
    function say(text) { status.textContent = text; }
    // Keep export diagnostics separate from the existing test result status.
    // Native Debug builds can append acknowledgements without hiding JSON/XLSX
    // content assertions. Only bounded stage descriptions, never file bytes.
    var exportTrace = document.createElement('p');
    exportTrace.id = 'inventory-ui-export-trace';
    exportTrace.style.cssText = 'margin:0;max-height:180px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;grid-column:1 / -1;font-size:12px;';
    var exportEvents = [];
    function traceExport(text) {
      exportEvents.push(String(text).slice(0, 240));
      if (exportEvents.length > 12) exportEvents.shift();
      exportTrace.textContent = exportEvents.join('\n');
    }
    function clearExportTrace() {
      exportEvents.length = 0;
      exportTrace.textContent = '';
    }
    window.__inventoryUITestNativeEvent = traceExport;
    try {
      var readAsDataURL = FileReader.prototype.readAsDataURL;
      FileReader.prototype.readAsDataURL = function (blob) {
        var reader = this;
        traceExport('js:reader-start:' + blob.size + ':' + blob.type);
        function finished(event) {
          reader.removeEventListener('load', finished);
          reader.removeEventListener('error', finished);
          reader.removeEventListener('abort', finished);
          traceExport('js:reader-' + event.type);
        }
        reader.addEventListener('load', finished);
        reader.addEventListener('error', finished);
        reader.addEventListener('abort', finished);
        try { return readAsDataURL.apply(reader, arguments); }
        catch (error) {
          finished({ type: 'throw' });
          throw error;
        }
      };
    } catch (_) { /* Diagnostic hooks must not prevent the harness from loading. */ }
    try {
      var nativeFiles = window.webkit.messageHandlers.inventoryFiles;
      // Some host objects provide fresh wrappers or read-only methods. Leave
      // those alone; the native acknowledgement remains the source of truth.
      if (nativeFiles === window.webkit.messageHandlers.inventoryFiles &&
          typeof nativeFiles.postMessage === 'function') {
        var postMessage = nativeFiles.postMessage;
        nativeFiles.postMessage = function (message) {
          traceExport('js:post-message:' + (message && message.filename || '<missing>'));
          return postMessage.apply(nativeFiles, arguments);
        };
      }
    } catch (_) { /* Unsupported diagnostic wrapping does not change exports. */ }
    window.addEventListener('error', function (event) {
      var detail=event.message || (event.error && event.error.message) || 'unknown error';
      console.error('Inventory UI harness JavaScript error:',detail,event.filename || '',event.lineno || 0);
      say('javascript:error:'+detail);
    });
    window.addEventListener('unhandledrejection', function (event) {
      var reason=event.reason;
      var detail=reason && (reason.stack || reason.message) || String(reason);
      console.error('Inventory UI harness unhandled rejection:',detail);
      say('javascript:rejection:'+detail);
    });
    function button(label, run) {
      var element = document.createElement('button');
      element.textContent = label;
      element.style.cssText = 'display:block;width:100%;min-height:54px;margin:0;border:1px solid #667e68;border-radius:6px;color:white;background:#253d2c;font-size:14px;';
      element.onclick = run;
      panel.appendChild(element);
    }
    var fixture = {
      app: 'skincare-inventory-zero-data', v: 1, exportedAt: '2026-11-25T00:00:00.000Z',
      products: [{id:991001,name:'模拟器测试面霜',brand:'虚构品牌',category:'面霜',unit:'瓶',spec:'50g',qtyText:'1瓶',sealed:1,inUse:0,used:0,buyDate:'2026-11-11',expiryDate:'2029-08-30',price:{cost:50},note:'仅用于自动测试'}],
      logs: [], trash: []
    };
    button('Test confirm', function () { say('confirm:' + window.confirm('Test confirmation')); });
    button('Test prompt', function () { say('prompt:' + String(window.prompt('Test remark', 'fixture'))); });
    button('Test share JSON', function () {
      say('share:pending');
      var file = new File([JSON.stringify(fixture)], '测试备份.json', {type:'application/json'});
      navigator.share({files:[file]}).then(function () {say('share:shared');},function(error){say('share:'+error.name);});
    });
    button('Test download JSON', function () {
      clearExportTrace();
      traceExport('js:json-click');
      try {
        api.switchTab('me');
        var exportButton=document.getElementById('btn-export');
        if(!exportButton || typeof exportButton.onclick!=='function')throw new Error('export handler missing');
        if(exportButton.disabled)throw new Error('export button disabled');
        exportButton.click();
        var detail=lastJSONExport ? lastJSONExport.size+':'+lastJSONExport.type : 'missing';
        console.log('Inventory UI harness JSON captured:',detail);
        say('json:captured:'+detail);
      } catch(error) {
        console.error('Inventory UI harness JSON export failed:',error.stack || error.message || String(error));
        say('json:error:'+(error.message || String(error)));
      }
    });
    button('Test download XLSX', async function () {
      say('xlsx:generating');
      try {
        var blob=await InventoryExcel.create(api.excelRows());
        var zip=await JSZip.loadAsync(blob);
        var parser=new DOMParser();
        var inventory=parser.parseFromString(await zip.file('xl/worksheets/sheet1.xml').async('string'),'application/xml');
        var prices=parser.parseFromString(await zip.file('xl/worksheets/sheet2.xml').async('string'),'application/xml');
        function cell(doc, ref) {var node=doc.querySelector('c[r="'+ref+'"]');return node ? node.textContent : '';}
        if(cell(inventory,'B2')!=='模拟器测试面霜' || cell(inventory,'I2')!=='1' || cell(prices,'W2')!=='50') {
          say('xlsx:content-mismatch'); return;
        }
        say('xlsx:verified-name-stock-cost');
        var anchor=document.createElement('a'); anchor.href=URL.createObjectURL(blob);
        anchor.download='测试库存.xlsx'; anchor.click(); URL.revokeObjectURL(anchor.href);
      } catch(error) {
        console.error('Inventory UI harness XLSX export failed:',error.stack || error.message || String(error));
        say('xlsx:error:'+(error.message || String(error)));
      }
    });
    button('Test import fixture', function () {
      var file = new File([JSON.stringify(fixture)], '测试导入.json', {type:'application/json'});
      document.getElementById('file-input').onchange({target:{files:[file],value:''}});
      say('import:pending');
    });
    button('Test invalid import', function () {
      var file = new File(['{"app":"wrong","v":1,"products":[],"logs":[]}'], '错误备份.json', {type:'application/json'});
      document.getElementById('file-input').onchange({target:{files:[file],value:''}});
      setTimeout(function(){say('invalid-import:stock='+api.state().products.length);},300);
    });
    button('Test inspect inventory', function () {
      say('inventory:' + api.state().products.map(function(p){return p.name;}).join('|'));
    });
    button('Test open updates', function () {
      // Keep the existing status visible after closing the native sheet, so a
      // document reload cannot masquerade as preserving the current page.
      api.switchTab('me');
      var entry = document.getElementById('inventory-app-updates-button');
      if (!entry) { say('updates:entry-missing'); return; }
      entry.click();
    });
    button('Test import empty inventory', function () {
      var empty={app:fixture.app,v:1,products:[],logs:[],trash:[]};
      var file=new File([JSON.stringify(empty)],'empty.json',{type:'application/json'});
      document.getElementById('file-input').onchange({target:{files:[file],value:''}});
    });
    button('Test restore last JSON export', function () {
      if(!lastJSONExport){say('json:no-export');return;}
      var file=new File([lastJSONExport],'restore.json',{type:'application/json'});
      document.getElementById('file-input').onchange({target:{files:[file],value:''}});
    });
    button('Test reload page', function () {location.reload();});
    button('Test hide harness', function () {panel.remove();});
    panel.appendChild(exportTrace);
    document.body.appendChild(panel);
    say('harness:ready');
  }
  install();
})();
