import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';

const harmony = path.dirname(fileURLToPath(import.meta.url));
const project = path.dirname(harmony);
const require = createRequire(import.meta.url);
const { values } = parseArgs({ options: { run: { type: 'boolean' }, device: { type: 'string' } } });

function build() {
  const sdk = process.env.DEVECO_SDK_HOME;
  if (!sdk) throw new Error('Set DEVECO_SDK_HOME to the sdk directory in DevEco Studio.');
  const tools = path.resolve(sdk, '..', 'tools');
  const windows = process.platform === 'win32';
  const node = path.join(tools, 'node', windows ? 'node.exe' : 'bin/node');
  const hvigor = path.join(tools, 'hvigor/bin/hvigorw.js');
  const ohpm = path.join(tools, 'ohpm/bin/pm-cli.js');
  const sdkInfo = JSON.parse(fs.readFileSync(path.join(sdk, 'default/sdk-pkg.json'), 'utf8'));
  if (Number(sdkInfo.data.apiVersion) !== 26) throw new Error('This project requires the HarmonyOS API 26 SDK.');

  const pkg = require.resolve('@lynx-js/rspeedy/package.json');
  const rspeedy = path.resolve(path.dirname(pkg), require(pkg).bin.rspeedy);
  execFileSync(process.execPath, [rspeedy, 'build', '--config', 'harmony/lynx.config.ts'], { cwd: project, stdio: 'inherit' });
  const dist = path.join(project, 'dist');
  fs.accessSync(path.join(dist, 'main.lynx.bundle'));
  const raw = path.join(harmony, 'entry/src/main/resources/rawfile/sparkling');
  // This subtree is generated exclusively from the current Lynx build.
  fs.rmSync(raw, { recursive: true, force: true });
  fs.cpSync(dist, raw, { recursive: true, dereference: true });

  const options = { cwd: harmony, stdio: 'inherit', env: { ...process.env,
    PATH: [path.dirname(node), path.dirname(ohpm), process.env.PATH].join(path.delimiter) } };
  execFileSync(node, [ohpm, 'install', '--all'], options);
  execFileSync(node, [hvigor, '--mode', 'module', '-p', 'module=entry@default', 'assembleHap'], options);
  if (!values.run) return;

  const output = path.join(harmony, 'entry/build/default/outputs/default');
  const signed = path.join(output, 'entry-default-signed.hap');
  const unsigned = path.join(output, 'entry-default-unsigned.hap');
  if (!fs.existsSync(signed) || (fs.existsSync(unsigned) && fs.statSync(unsigned).mtimeMs > fs.statSync(signed).mtimeMs)) {
    throw new Error('Configure signing for the default product in DevEco Studio and run again. HAP output: ' + output);
  }
  const hdc = path.join(sdk, 'default/openharmony/toolchains', windows ? 'hdc.exe' : 'hdc');
  const target = values.device ? ['-t', values.device] : [];
  const info = JSON.parse(fs.readFileSync(path.join(output, 'pack.info'), 'utf8'));
  const bundle = info.summary.app.bundleName;
  const ability = info.summary.modules.find(module => module.distro.moduleName === 'entry').mainAbility;
  // HDC may return exit code zero for a device-side installer or Ability Manager error.
  const deviceCommand = args => {
    const output = execFileSync(hdc, [...target, ...args], { encoding: 'utf8' });
    process.stdout.write(output);
    if (/\[Fail\]|\bfail(?:ed|ure)?\b|\berror:/i.test(output)) throw new Error('HDC command failed: ' + args[0]);
  };
  deviceCommand(['install', '-r', signed]);
  deviceCommand(['shell', 'aa', 'start', '-a', ability, '-b', bundle]);
}

try {
  build();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
