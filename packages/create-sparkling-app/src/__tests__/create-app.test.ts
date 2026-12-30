// Copyright (c) 2025 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createSparklingApp } from '../create-app';

jest.mock('@clack/prompts', () => ({
  confirm: jest.fn(),
  intro: jest.fn(),
  isCancel: jest.fn(() => false),
  multiselect: jest.fn(),
  note: jest.fn(),
  outro: jest.fn(),
  select: jest.fn(),
  text: jest.fn(),
}));

describe('createSparklingApp', () => {
  let work: string;

  beforeEach(() => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'csa-create-'));
    jest.clearAllMocks();
  });

  afterEach(() => {
    fs.rmSync(work, { recursive: true, force: true });
  });

  function createMinimalTemplate(autolink = 'sparkling-app-cli autolink'): string {
    const template = path.join(work, 'template');
    fs.mkdirSync(template, { recursive: true });
    fs.writeFileSync(
      path.join(template, 'package.json'),
      `${JSON.stringify({ name: 'template-app', version: '0.0.0', scripts: {
        autolink, build: 'sparkling build', 'run:android': 'sparkling run:android',
        'run:ios': 'sparkling run:ios', 'build:harmony': 'node harmony/build.mjs',
        'run:harmony': 'node harmony/build.mjs --run',
      } }, null, 2)}\n`,
    );
    fs.writeFileSync(
      path.join(template, 'app.config.ts'),
      [
        "export default {",
        "  platform: {",
        "    android: { packageName: '{{packageNamespace}}' },",
        "    ios: { bundleIdentifier: '{{packageNamespace}}' },",
        "  },",
        "};",
        "",
      ].join('\n'),
    );
    for (const platform of ['android', 'ios', 'harmony', 'assets/harmony']) {
      fs.mkdirSync(path.join(template, platform), { recursive: true });
      fs.writeFileSync(path.join(template, platform, 'marker.txt'), platform);
    }
    return template;
  }

  it('replaces packageNamespace placeholders in template files', async () => {
    const template = createMinimalTemplate();

    await createSparklingApp({
      args: { name: 'demo-app' },
      cwd: work,
      flags: {
        git: false,
        install: false,
        namespace: 'com.demo.app',
        pm: 'npm',
        template,
        yes: true,
      },
    });

    const appConfig = fs.readFileSync(path.join(work, 'demo-app', 'app.config.ts'), 'utf8');
    expect(appConfig).toContain("android: { packageName: 'com.demo.app' }");
    expect(appConfig).toContain("ios: { bundleIdentifier: 'com.demo.app' }");
    expect(appConfig).not.toContain('{{packageNamespace}}');
  });

  it('preserves Android resources with the same suffix as generated HarmonyOS bundles', async () => {
    const template = createMinimalTemplate();
    fs.rmSync(path.join(template, 'harmony'), { recursive: true });
    const brand = 'android/entry/src/main/resources/rawfile/sparkling/brand.txt';
    fs.mkdirSync(path.dirname(path.join(template, brand)), { recursive: true });
    fs.writeFileSync(path.join(template, brand), 'custom brand');
    await createSparklingApp({
      args: { name: 'custom-app' }, cwd: work,
      flags: { template, yes: true, install: false, git: false, pm: 'npm' },
    });
    expect(fs.readFileSync(path.join(work, 'custom-app', brand), 'utf8')).toBe('custom brand');
  });

  it('only filters DevEco outputs and generated bundles inside the top-level HarmonyOS host', async () => {
    const template = createMinimalTemplate();
    const rawfile = 'entry/src/main/resources/rawfile';
    for (const host of ['harmony', 'android', 'assets/harmony']) {
      const dir = path.join(template, host);
      fs.writeFileSync(path.join(dir, 'hvigorfile.ts'), '');
      fs.mkdirSync(path.join(dir, 'build'));
      fs.mkdirSync(path.join(dir, rawfile, 'sparkling'), { recursive: true });
      fs.writeFileSync(path.join(dir, rawfile, 'sparkling/main.lynx.bundle'), 'bundle');
      fs.writeFileSync(path.join(dir, rawfile, 'keep.txt'), 'keep');
    }
    await createSparklingApp({
      args: { name: 'mixed-app' }, cwd: work,
      flags: { template, platforms: 'android,harmony', yes: true, install: false, git: false, pm: 'npm' },
    });
    for (const host of ['harmony', 'android', 'assets/harmony']) {
      const dir = path.join(work, 'mixed-app', host);
      expect(fs.existsSync(path.join(dir, 'build'))).toBe(host !== 'harmony');
      expect(fs.existsSync(path.join(dir, rawfile, 'sparkling/main.lynx.bundle'))).toBe(host !== 'harmony');
      expect(fs.readFileSync(path.join(dir, rawfile, 'keep.txt'), 'utf8')).toBe('keep');
    }
  });

  it.each([
    [undefined, ['android', 'ios'], 'sparkling-app-cli autolink'],
    ['android,ios', ['android', 'ios'], 'sparkling-app-cli autolink'],
    ['android,ios,harmony', ['android', 'ios', 'harmony'], 'sparkling-app-cli autolink'],
    ['ios', ['ios'], 'sparkling-app-cli autolink --platform ios'],
    ['android', ['android'], 'sparkling-app-cli autolink --platform android'],
    ['ios,harmony', ['ios', 'harmony'], 'sparkling-app-cli autolink --platform ios'],
    ['android,harmony', ['android', 'harmony'], 'sparkling-app-cli autolink --platform android'],
    ['harmony', ['harmony'], undefined],
  ] as const)('copies only selected platform hosts and scopes autolink (%s)', async (platforms, expected, autolink) => {
    const template = createMinimalTemplate();
    await createSparklingApp({
      args: { name: 'selected-app' }, cwd: work,
      flags: { template, platforms, yes: true, install: false, git: false, pm: 'npm' },
    });
    const app = path.join(work, 'selected-app');
    const scripts = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')).scripts;
    expect(scripts.autolink).toBe(autolink);
    for (const platform of ['android', 'ios', 'harmony']) {
      const selected = (expected as readonly string[]).includes(platform);
      expect(fs.existsSync(path.join(app, platform))).toBe(selected);
      expect(Boolean(scripts[`run:${platform}`])).toBe(selected);
    }
    expect(Boolean(scripts['build:harmony'])).toBe((expected as readonly string[]).includes('harmony'));
    expect(fs.existsSync(path.join(app, 'assets/harmony/marker.txt'))).toBe(true);
  });

  it('leaves custom autolink scripts alone', async () => {
    const template = createMinimalTemplate('node custom-autolink.js');
    await createSparklingApp({
      args: { name: 'custom-app' }, cwd: work,
      flags: { template, platforms: 'ios', yes: true, install: false, git: false, pm: 'npm' },
    });
    const pkg = JSON.parse(fs.readFileSync(path.join(work, 'custom-app/package.json'), 'utf8'));
    expect(pkg.scripts.autolink).toBe('node custom-autolink.js');
  });

  it('validates platform flags before overwriting an existing directory', async () => {
    const app = path.join(work, 'existing');
    fs.mkdirSync(app);
    fs.writeFileSync(path.join(app, 'keep.txt'), 'keep');
    await expect(createSparklingApp({
      args: { name: 'existing' }, cwd: work,
      flags: { platforms: 'invalid', yes: true },
    })).rejects.toThrow('Choose at least one platform');
    expect(fs.readFileSync(path.join(app, 'keep.txt'), 'utf8')).toBe('keep');
  });
});
