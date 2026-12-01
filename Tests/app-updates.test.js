'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../SkincareInventory/WebCompatibility.js'), 'utf8');
const origin = 'https://skincare-k-test-20261115.pages.dev';

// Small generic DOM fixture for executing the shipped adapter without external
// packages. Real WebKit accessibility, scrolling and layout are covered by UI tests.
class Element {
  constructor(tagName) {
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.parentElement = null;
    this.attributes = new Map();
    this.style = {};
    this.listeners = new Map();
    this._text = '';
    this.className = '';
    this.id = '';
  }
  get textContent() { return this._text + this.children.map(node => node.textContent).join(''); }
  set textContent(value) { this._text = String(value); this.children = []; }
  get lastElementChild() { return this.children.at(-1) || null; }
  get classList() {
    return {
      contains: name => this.className.split(/\s+/).includes(name),
      toggle: (name, force) => {
        const names = new Set(this.className.split(/\s+/).filter(Boolean));
        const present = force === undefined ? !names.has(name) : force;
        if (present) names.add(name); else names.delete(name);
        this.className = [...names].join(' ');
        return present;
      }
    };
  }
  appendChild(node) {
    if (node.parentElement) {
      node.parentElement.children = node.parentElement.children.filter(child => child !== node);
    }
    this.children.push(node);
    node.parentElement = this;
    return node;
  }
  setAttribute(name, value) {
    if (name === 'id') this.id = String(value);
    if (name === 'class') this.className = String(value);
    this.attributes.set(name, String(value));
  }
  getAttribute(name) {
    if (name === 'id') return this.id || null;
    if (name === 'class') return this.className || null;
    return this.attributes.get(name) ?? null;
  }
  addEventListener(name, listener) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(listener);
  }
  click() {
    const event = { target: this, preventDefault() {}, stopPropagation() {} };
    for (const listener of this.listeners.get('click') || []) listener(event);
    if (this.onclick) this.onclick(event);
  }
  descendants() { return this.children.flatMap(child => [child, ...child.descendants()]); }
  matches(selector) {
    const tag = /^[a-z]+/i.exec(selector);
    if (tag && this.tagName !== tag[0].toUpperCase()) return false;
    return [...selector.matchAll(/([#.])([\w-]+)/g)].every(([, prefix, name]) =>
      prefix === '#' ? this.id === name : this.classList.contains(name));
  }
  querySelectorAll(selector) {
    const parts = selector.trim().split(/\s+/);
    return this.descendants().filter(node => {
      if (!node.matches(parts.at(-1))) return false;
      let ancestor = node.parentElement;
      for (let index = parts.length - 2; index >= 0; index--) {
        while (ancestor && !ancestor.matches(parts[index])) ancestor = ancestor.parentElement;
        if (!ancestor) return false;
        ancestor = ancestor.parentElement;
      }
      return true;
    });
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function browser(options = {}) {
  const messages = [], events = new Map();
  const root = new Element('html');
  const body = root.appendChild(new Element('body'));
  const views = {};
  for (const tab of ['inventory', 'logs', 'me']) {
    const view = new Element('section');
    view.id = 'view-' + tab;
    view.className = tab === 'inventory' ? '' : 'hidden';
    views[tab] = body.appendChild(view);
  }
  const myPage = new Element('div');
  myPage.className = 'my-page';
  // Match the genuine site's persistent My page container and final version line.
  for (const name of ['仓库概况', '补货清单', '数据与备份', '回收站']) {
    const section = myPage.appendChild(new Element('section'));
    section.textContent = name;
  }
  const websiteVersion = myPage.appendChild(new Element('div'));
  websiteVersion.id = 'app-version';
  websiteVersion.textContent = '库存手记 · 1.2.1';
  if (!options.noMyPage) views.me.appendChild(myPage);
  const document = {
    readyState: options.ready ? 'complete' : 'loading',
    body, documentElement: root,
    createElement: tagName => new Element(tagName),
    getElementById: id => [root, ...root.descendants()].find(node => node.id === id) || null,
    querySelector: selector => root.querySelector(selector),
    querySelectorAll: selector => root.querySelectorAll(selector),
    addEventListener(name, callback, settings) {
      if (!events.has(name)) events.set(name, []);
      events.get(name).push({ callback, once: !!(settings && settings.once) });
    }
  };
  const context = vm.createContext({ location: { origin: options.origin || origin }, document });
  context.window = context;
  vm.runInContext('top = window', context);
  if (options.iframe) context.top = {};
  if (!options.noBridge) context.webkit = { messageHandlers: { inventoryUpdates: { postMessage(message) {
    messages.push(JSON.parse(JSON.stringify(message)));
  } } } };
  function run() { vm.runInContext(source, context, { filename: 'WebCompatibility.js' }); }
  run();
  return {
    context, messages, document, myPage, websiteVersion, views, run,
    entry() { return document.getElementById('inventory-app-updates'); },
    button() { return document.getElementById('inventory-app-updates-button'); },
    ready() {
      document.readyState = 'complete';
      for (const listener of [...(events.get('DOMContentLoaded') || [])]) {
        if (listener.once) events.set('DOMContentLoaded', events.get('DOMContentLoaded').filter(item => item !== listener));
        listener.callback();
      }
    },
    switchTab(tab) {
      for (const [name, view] of Object.entries(views)) view.classList.toggle('hidden', name !== tab);
    }
  };
}

function visible(element) {
  for (let node = element; node; node = node.parentElement) {
    if (node.classList.contains('hidden') || node.hidden || node.style.display === 'none') return false;
  }
  return !!element;
}

test('the shipped adapter appends one accessible update entry after all My page content', () => {
  const app = browser();
  assert.equal(app.entry(), null, 'document-start injection must wait for the page');
  app.ready();
  assert.equal(app.myPage.lastElementChild, app.entry());
  assert.equal(app.myPage.children.at(-2), app.websiteVersion);
  assert.equal(app.button().getAttribute('aria-label'), 'App 更新');
  assert.equal(app.button().tagName, 'BUTTON');
  assert.equal(app.button().type, 'button');
  assert.equal(app.entry().style.position, undefined, 'the entry must participate in normal page scrolling');
  assert.deepEqual(app.messages, [{ action: 'ready' }]);
});

test('rerunning the adapter or readiness callback cannot duplicate entries or handlers', () => {
  const app = browser();
  app.run();
  app.ready();
  app.ready();
  app.run();
  assert.equal(app.document.querySelectorAll('#inventory-app-updates').length, 1);
  app.button().click();
  assert.deepEqual(app.messages, [{ action: 'ready' }, { action: 'openUpdates' }]);
});

test('the update entry follows My page visibility and is absent from inventory and records', () => {
  const app = browser({ ready: true });
  assert.equal(visible(app.entry()), false);
  assert.equal(app.views.inventory.querySelector('#inventory-app-updates'), null);
  assert.equal(app.views.logs.querySelector('#inventory-app-updates'), null);
  app.switchTab('me');
  assert.equal(visible(app.entry()), true);
  app.switchTab('logs');
  assert.equal(visible(app.entry()), false);
  app.switchTab('inventory');
  assert.equal(visible(app.entry()), false);
  assert.equal(app.messages.length, 1, 'changing tabs must not open the update screen');
});

test('clicking the entry sends only the fixed native update action', () => {
  const app = browser({ ready: true });
  app.switchTab('me');
  app.button().click();
  assert.deepEqual(app.messages[1], { action: 'openUpdates' });
  assert.equal(app.websiteVersion.textContent, '库存手记 · 1.2.1');
  assert.equal(app.myPage.lastElementChild, app.entry());
});

test('native state changes refresh the installed version and new-version hint in place', () => {
  const app = browser({ ready: true });
  const entry = app.entry();
  const api = app.context.__inventoryAppUpdates;
  api.update({ version: '1.0.2', availableVersion: '1.0.3' });
  assert.match(entry.textContent, /当前 App 1\.0\.2/);
  assert.match(entry.textContent, /有新版/);
  api.update({ version: '1.0.2', availableVersion: '1.0.2' });
  assert.doesNotMatch(entry.textContent, /有新版/);
  api.update({ version: '1.0.2', availableVersion: '1.0.1' });
  assert.doesNotMatch(entry.textContent, /有新版/);
  assert.equal(app.entry(), entry);
  assert.deepEqual(app.messages, [{ action: 'ready' }], 'painting state must not invoke native actions');
});

test('new-version hints compare numeric version components rather than lexicographic versions', () => {
  const app = browser({ ready: true });
  const api = app.context.__inventoryAppUpdates;
  for (const [version, availableVersion, newer] of [
    ['1.0.2', '1.0.10', true], ['1.0.10', '1.0.2', false],
    ['1.9.9', '2.0.0', true], ['2.0.0', '1.99.99', false],
    ['1.0.2', '01.00.002', false]
  ]) {
    api.update({ version, availableVersion });
    assert.equal(app.entry().textContent.includes('有新版'), newer, version + ' → ' + availableVersion);
  }
});

test('state received before document readiness is rendered when the row mounts', () => {
  const app = browser();
  app.context.__inventoryAppUpdates.update({ version: '1.0.2', availableVersion: '1.0.3' });
  app.ready();
  assert.match(app.entry().textContent, /当前 App 1\.0\.2/);
  assert.match(app.entry().textContent, /有新版/);
});

test('invalid version data cannot become markup or a false update indication', () => {
  const app = browser({ ready: true });
  const api = app.context.__inventoryAppUpdates;
  for (const value of [null, undefined, false, 12]) api.update(value);
  api.update({ version: '<img src=x>', availableVersion: '999.0.0<script>' });
  assert.match(app.entry().textContent, /查看版本与更新/);
  assert.doesNotMatch(app.entry().textContent, /img|script|有新版/);
  assert.equal(app.document.querySelectorAll('img').length, 0);
});

test('untrusted origins, subframes and ordinary browsers do not gain an App update entry', () => {
  for (const options of [
    { origin: 'https://evil.example' }, { origin: 'http://skincare-k-test-20261115.pages.dev' },
    { origin: origin + '.evil.example' }, { iframe: true }, { noBridge: true }
  ]) {
    const app = browser(options);
    app.ready();
    assert.equal(app.context.__inventoryAppUpdates, undefined);
    assert.equal(app.entry(), null);
    assert.deepEqual(app.messages, []);
    assert.equal(app.myPage.lastElementChild, app.websiteVersion);
  }
});

test('a missing My page does not append the entry to unrelated page content', () => {
  const app = browser({ ready: true, noMyPage: true });
  assert.equal(app.entry(), null);
  assert.deepEqual(app.messages, []);
});
