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

  function createMinimalTemplate(): string {
    const template = path.join(work, 'template');
    fs.mkdirSync(template, { recursive: true });
    fs.writeFileSync(
      path.join(template, 'package.json'),
      `${JSON.stringify({ name: 'template-app', version: '0.0.0', scripts: {
        build: 'sparkling build', 'run:android': 'sparkling run:android',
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

  it.each([
    [undefined, ['android', 'ios']],
    ['android,ios,harmony', ['android', 'ios', 'harmony']],
    ['harmony', ['harmony']],
  ] as const)('copies only selected platform hosts (%s)', async (platforms, expected) => {
    const template = createMinimalTemplate();
    await createSparklingApp({
      args: { name: 'selected-app' }, cwd: work,
      flags: { template, platforms, yes: true, install: false, git: false, pm: 'npm' },
    });
    const app = path.join(work, 'selected-app');
    const scripts = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')).scripts;
    for (const platform of ['android', 'ios', 'harmony']) {
      const selected = (expected as readonly string[]).includes(platform);
      expect(fs.existsSync(path.join(app, platform))).toBe(selected);
      expect(Boolean(scripts[`run:${platform}`])).toBe(selected);
    }
    expect(Boolean(scripts['build:harmony'])).toBe((expected as readonly string[]).includes('harmony'));
    expect(fs.existsSync(path.join(app, 'assets/harmony/marker.txt'))).toBe(true);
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
