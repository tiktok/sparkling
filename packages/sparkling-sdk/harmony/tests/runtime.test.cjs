// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
// Run the actual non-UI ArkTS sources with platform adapters. The HAR/HAP
// build separately checks ArkTS types and the real native dependencies.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const ts = require('typescript');

function host() {
  const stored = new Map();
  const files = new Set(['main.lynx.bundle', 'second.lynx.bundle']);
  let flushes = 0;
  let terminated = 0;
  const links = [];
  const store = {
    putSync: (key, value) => stored.set(key, value),
    getSync: (key, fallback) => stored.get(key) ?? fallback,
    deleteSync: key => stored.delete(key),
    flush: async () => { flushes++; },
  };
  const context = {
    resourceManager: { getRawFileList: async () => [...files] },
    terminateSelf: async () => { terminated++; },
    openLink: async uri => { links.push(uri); },
  };
  const router = {
    getState: () => ({ index: 1 }), getLength: () => 1,
    pushUrl: async () => {}, replaceUrl: async () => {}, back: () => {},
  };
  const ui = { getHostContext: () => context, getRouter: () => router };
  class Stack {
    entries = [];
    rejectNextPush = false;
    size() { return this.entries.length; }
    getParamByIndex(index) { return this.entries[index]?.param; }
    pushPathByName(name, param) { this.entries.push({ name, param }); }
    async pushDestinationByName(name, param) {
      if (this.rejectNextPush) throw new Error('Destination failed to load');
      this.pushPathByName(name, param);
    }
    async replaceDestination(info) { this.entries.splice(-1, 1, info); }
    pop() { this.entries.pop(); }
    removeByIndexes(indexes) { this.entries = this.entries.filter((_, i) => !indexes.includes(i)); }
  }
  const adapters = {
    '@kit.AbilityKit': {},
    '@kit.ArkTS': { url: { URL }, util: { generateRandomUUID: randomUUID } },
    '@kit.ArkData': { preferences: { getPreferencesSync: () => store } },
    '@lynx/lynx': { LynxModule: class {}, LynxViewClient: class {} },
  };
  const modules = new Map();
  function load(name) {
    if (modules.has(name)) return modules.get(name);
    const source = path.join(__dirname, '../runtime/src/main/ets', name + '.ets');
    const compiled = ts.transpileModule(fs.readFileSync(source, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const module = { exports: {} };
    vm.runInNewContext(compiled, {
      module, exports: module.exports, console,
      NavPathStack: Stack,
      NavPathInfo: class { constructor(name, param) { this.name = name; this.param = param; } },
      require: dependency => {
        if (dependency.startsWith('./')) return load(dependency.slice(2));
        if (Object.hasOwn(adapters, dependency)) return adapters[dependency];
        throw new Error('Missing test platform adapter: ' + dependency);
      },
    }, { filename: source });
    modules.set(name, module.exports);
    return module.exports;
  }
  return { load, ui, files, links, stored, router,
    get flushes() { return flushes; }, get terminated() { return terminated; } };
}

test('routes validate packaged bundle paths and reject traversal and remote paths', () => {
  const { checkBundle } = host().load('Routes');
  for (const bundle of ['main.lynx.bundle', 'pages/second.lynx.bundle']) assert.doesNotThrow(() => checkBundle(bundle));
  for (const bundle of ['../main.lynx.bundle', '/main.lynx.bundle', 'a//main.lynx.bundle', 'https://host/main.lynx.bundle', 'a.js']) {
    assert.throws(() => checkBundle(bundle), /Expected a packaged Lynx bundle path/);
  }
});

test('opening a page gives it a separate container ID and preserves query values', async () => {
  const h = host();
  const { SparklingPathStack, PageRouter } = h.load('Routes');
  const stack = new SparklingPathStack('main.lynx.bundle', {});
  const owner = stack.getParamByIndex(0).containerID;
  await new PageRouter(h.ui, 'pages/Index', owner, stack).open({ scheme: 'hybrid://lynxview_page?bundle=second.lynx.bundle&name=a%20b' });
  assert.equal(stack.size(), 2);
  assert.notEqual(stack.getParamByIndex(1).containerID, owner);
  assert.equal(stack.getParamByIndex(1).queryItems.name, 'a b');
});

test('a covered page closes its own container and leaves the foreground page open', async () => {
  const h = host();
  const { SparklingPathStack, PageRouter, createRoute } = h.load('Routes');
  const stack = new SparklingPathStack('main.lynx.bundle', {});
  const owner = stack.getParamByIndex(0).containerID;
  const page = new PageRouter(h.ui, 'pages/Index', owner, stack);
  const second = createRoute('second.lynx.bundle', {});
  stack.pushPathByName('pages/Index', second);
  await page.close(owner, false);
  assert.equal(stack.size(), 1);
  assert.equal(stack.getParamByIndex(0).containerID, second.containerID);
  assert.equal(h.terminated, 0);
});

test('closing the final owned page terminates its ability', async () => {
  const h = host();
  const { SparklingPathStack, PageRouter } = h.load('Routes');
  const stack = new SparklingPathStack('main.lynx.bundle', {});
  await new PageRouter(h.ui, 'pages/Index', stack.getParamByIndex(0).containerID, stack).close('', false);
  assert.equal(stack.size(), 0);
  assert.equal(h.terminated, 1);
});

for (const policy of ['alwaysCloseBeforeOpen', 'alwaysCloseAfterOpen', 'onlyCloseAfterOpenSucceed']) {
  test(`successful replacement removes the calling container (${policy})`, async () => {
    const h = host();
    const { SparklingPathStack, PageRouter } = h.load('Routes');
    const stack = new SparklingPathStack('main.lynx.bundle', {});
    const owner = stack.getParamByIndex(0).containerID;
    await new PageRouter(h.ui, 'pages/Index', owner, stack).open({
      scheme: 'hybrid://lynxview_page?bundle=second.lynx.bundle', replace: true, replaceType: policy,
    });
    assert.equal(stack.size(), 1);
    assert.equal(stack.getParamByIndex(0).bundle, 'second.lynx.bundle');
    assert.notEqual(stack.getParamByIndex(0).containerID, owner);
    assert.equal(h.terminated, 0);
  });

  test(`failed replacement follows its close policy (${policy})`, async () => {
    const h = host();
    const { SparklingPathStack, PageRouter } = h.load('Routes');
    const stack = new SparklingPathStack('main.lynx.bundle', {});
    const owner = stack.getParamByIndex(0).containerID;
    await assert.rejects(new PageRouter(h.ui, 'pages/Index', owner, stack).open({
      scheme: 'hybrid://lynxview_page?bundle=missing.lynx.bundle', replace: true, replaceType: policy,
    }), /Bundle does not exist/);
    const keepsOwner = policy === 'onlyCloseAfterOpenSucceed';
    assert.equal(stack.size(), keepsOwner ? 1 : 0);
    assert.equal(h.terminated, keepsOwner ? 0 : 1);
  });
}

test('a rejected destination preserves the owner with the default replacement policy', async () => {
  const h = host();
  const { SparklingPathStack, PageRouter } = h.load('Routes');
  const stack = new SparklingPathStack('main.lynx.bundle', {});
  const owner = stack.getParamByIndex(0).containerID;
  stack.rejectNextPush = true;
  await assert.rejects(new PageRouter(h.ui, 'pages/Index', owner, stack).open({
    scheme: 'hybrid://lynxview_page?bundle=second.lynx.bundle', replace: true,
  }), /Destination failed/);
  assert.equal(stack.getParamByIndex(0).containerID, owner);
});

test('external links allow HTTP(S) and reject other protocols', async () => {
  const h = host();
  const { PageRouter } = h.load('Routes');
  const page = new PageRouter(h.ui, 'pages/Index', 'owner');
  await page.open({ scheme: 'https://example.com/path', useSysBrowser: true });
  assert.equal(h.links[0], 'https://example.com/path');
  await assert.rejects(page.open({ scheme: 'file:///secret', useSysBrowser: true }), /Expected an HTTP/);
  await assert.rejects(page.open({ scheme: 'https://example.com/main.lynx.bundle' }), /Unsupported Sparkling route/);
});

test('storage round-trips values, isolates business namespaces and flushes deletion', async () => {
  const h = host();
  const methods = h.load('Pipe').pageMethods(h.ui, 'pages/Index', 'owner');
  const set = methods.get('storage.setItem');
  const get = methods.get('storage.getItem');
  const remove = methods.get('storage.removeItem');
  await set({ biz: 'a', key: 'name', data: { count: 2 } });
  await set({ biz: 'b', key: 'name', data: false });
  assert.equal((await get({ biz: 'a', key: 'name' })).data.data.count, 2);
  await remove({ biz: 'a', key: 'name' });
  assert.equal((await get({ biz: 'a', key: 'name' })).data, undefined);
  assert.equal((await get({ biz: 'b', key: 'name' })).data.data, false);
  assert.equal(h.flushes, 3);
});

test('expired storage is removed and invalid keys are rejected', async () => {
  const h = host();
  const methods = h.load('Pipe').pageMethods(h.ui, 'pages/Index', 'owner');
  await methods.get('storage.setItem')({ key: 'expired', data: 'old', validDuration: -1 });
  assert.equal((await methods.get('storage.getItem')({ key: 'expired' })).data, undefined);
  assert.equal(h.stored.size, 0);
  await assert.rejects(methods.get('storage.getItem')({ key: ' ' }), /Expected a storage key/);
});

test('the bridge returns success, unknown-method and native failure response codes', async () => {
  const { SparklingPipe } = host().load('Pipe');
  const bridge = new SparklingPipe();
  bridge.param = new Map([
    ['ok', async data => ({ code: 1, msg: 'ok', data })],
    ['fail', async () => { throw new Error('native error'); }],
  ]);
  const call = (name, request = {}) => new Promise(resolve => bridge.call(name, request, resolve));
  assert.equal((await call('ok', { data: { value: 3 } })).data.value, 3);
  assert.equal((await call('missing')).code, -1);
  assert.equal((await call('fail')).code, 0);
  assert.equal((await call('fail')).msg, 'native error');
});

function lifecycle() {
  const { PageLifecycle } = host().load('PageLifecycle');
  const events = [];
  const page = new PageLifecycle();
  page.onPageStarted({
    onEnterForeground: () => events.push('foreground'),
    onEnterBackground: () => events.push('background'),
    sendGlobalEvent: (name, args) => events.push([name, args]),
  });
  return { page, events };
}

test('lifecycle waits for loading when destination visibility arrives first', () => {
  const { page, events } = lifecycle();
  page.show();
  assert.equal(events.length, 0);
  page.onLoadSuccess();
  assert.equal(events[0], 'foreground');
  assert.equal(events.filter(event => event[0] === 'viewAppeared').length, 1);
  page.show();
  assert.equal(events.filter(event => event[0] === 'viewAppeared').length, 1);
});

test('lifecycle waits for destination visibility when loading arrives first', () => {
  const { page, events } = lifecycle();
  page.onLoadSuccess();
  assert.equal(events.length, 0);
  page.show();
  assert.equal(events[0], 'foreground');
});

test('lifecycle reports covering, returning and destruction once', () => {
  const { page, events } = lifecycle();
  page.onLoadSuccess(); page.show(); page.hide('covered'); page.show(); page.hide('destroy');
  const before = events.length;
  page.hide('destroy'); page.show();
  assert.equal(events.length, before);
  assert.equal(events.filter(event => event[0] === 'viewAppeared').length, 2);
  assert.equal(events.filter(event => event[0] === 'viewDisappeared').length, 2);
  assert.deepEqual(events.filter(event => event[0] === 'viewDisappearedWithType').map(event => event[1][0].type), ['covered', 'destroy']);
});
