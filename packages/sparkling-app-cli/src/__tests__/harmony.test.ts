import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyAssets } from '../commands/copy-assets';
import { checkHarmonySdk } from '../commands/doctor/checks';
import * as checks from '../commands/doctor/checks';
import { doctor } from '../commands/doctor';

describe('HarmonyOS platform', () => {
  let project: string;
  const originalSdk = process.env.DEVECO_SDK_HOME;

  beforeEach(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'sparkling-harmony-'));
  });

  afterEach(() => {
    if (originalSdk === undefined) delete process.env.DEVECO_SDK_HOME;
    else process.env.DEVECO_SDK_HOME = originalSdk;
    fs.rmSync(project, { recursive: true, force: true });
  });

  it('copies bundles and images only when a HarmonyOS host exists', async () => {
    const assets = path.join(project, 'dist');
    fs.mkdirSync(path.join(assets, 'static'), { recursive: true });
    fs.writeFileSync(path.join(assets, 'main.lynx.bundle'), 'bundle');
    fs.writeFileSync(path.join(assets, 'static/icon.png'), 'image');
    await copyAssets({ cwd: project });
    expect(fs.existsSync(path.join(project, 'harmony'))).toBe(false);

    const main = path.join(project, 'harmony/entry/src/main');
    fs.mkdirSync(main, { recursive: true });
    fs.writeFileSync(path.join(main, 'module.json5'), '{}');
    await copyAssets({ cwd: project });
    const raw = path.join(main, 'resources/rawfile/sparkling');
    expect(fs.readFileSync(path.join(raw, 'main.lynx.bundle'), 'utf8')).toBe('bundle');
    expect(fs.readFileSync(path.join(raw, 'static/icon.png'), 'utf8')).toBe('image');
  });

  it('requires SDK API 26 or later and rejects malformed metadata', () => {
    process.env.DEVECO_SDK_HOME = project;
    fs.mkdirSync(path.join(project, 'default'));
    const metadata = path.join(project, 'default/sdk-pkg.json');
    expect(checkHarmonySdk().status).toBe('fail');
    for (const version of ['22', '25', '', 'unknown', '26.5', undefined]) {
      fs.writeFileSync(metadata, JSON.stringify({ data: { apiVersion: version } }));
      expect(checkHarmonySdk().status).toBe('fail');
    }
    for (const version of ['26', 26, '27', 30]) {
      fs.writeFileSync(metadata, JSON.stringify({ data: { apiVersion: version } }));
      expect(checkHarmonySdk().status).toBe('pass');
    }
  });

  it('only fails for the Harmony SDK when HarmonyOS is explicitly requested', async () => {
    const cwd = process.cwd();
    const exitCode = process.exitCode;
    try {
      process.chdir(project);
      delete process.env.DEVECO_SDK_HOME;
      jest.spyOn(console, 'log').mockImplementation(() => {});
      for (const check of ['checkNodeVersion', 'checkJdk', 'checkAndroidSdk', 'checkAdb',
        'checkXcode', 'checkCocoaPods', 'checkSimulator'] as const) {
        jest.spyOn(checks, check).mockReturnValue({ category: 'general', name: check, status: 'pass' });
      }
      async function exitFor(platform?: 'harmony' | 'android' | 'ios' | 'all') {
        process.exitCode = 0;
        await doctor({ platform });
        return process.exitCode;
      }
      expect(await exitFor()).toBe(0);
      expect(await exitFor('all')).toBe(0);
      expect(await exitFor('harmony')).toBe(1);
      fs.mkdirSync('harmony/entry/src/main', { recursive: true });
      fs.writeFileSync('harmony/entry/src/main/module.json5', '{}');
      expect(await exitFor()).toBe(0);
      expect(await exitFor('all')).toBe(0);
      expect(await exitFor('harmony')).toBe(1);
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('DEVECO_SDK_HOME is unset'));
      expect(await exitFor('android')).toBe(0);
      expect(await exitFor('ios')).toBe(0);
      process.env.DEVECO_SDK_HOME = project;
      fs.mkdirSync('default');
      fs.writeFileSync('default/sdk-pkg.json', JSON.stringify({ data: { apiVersion: '26' } }));
      expect(await exitFor()).toBe(0);
      expect(await exitFor('all')).toBe(0);
      jest.spyOn(checks, 'checkNodeVersion').mockReturnValue({ category: 'general', name: 'Node.js', status: 'fail' });
      expect(await exitFor('all')).toBe(1);
    } finally {
      process.chdir(cwd);
      process.exitCode = exitCode;
      jest.restoreAllMocks();
    }
  });
});
