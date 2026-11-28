import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyAssets } from '../commands/copy-assets';
import { checkHarmonySdk } from '../commands/doctor/checks';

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

  it('requires API 26 in the selected DevEco SDK', () => {
    process.env.DEVECO_SDK_HOME = project;
    fs.mkdirSync(path.join(project, 'default'));
    const metadata = path.join(project, 'default/sdk-pkg.json');
    expect(checkHarmonySdk().status).toBe('fail');
    fs.writeFileSync(metadata, JSON.stringify({ data: { apiVersion: '22' } }));
    expect(checkHarmonySdk().status).toBe('fail');
    fs.writeFileSync(metadata, JSON.stringify({ data: { apiVersion: '26' } }));
    expect(checkHarmonySdk().status).toBe('pass');
  });
});
