// Copyright (c) 2025 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import ts from 'typescript';
import * as p from '@clack/prompts';
import { runInit } from '../create';
import { runCodegen } from '../codegen';

jest.mock('@clack/prompts', () => ({
  text: jest.fn(),
  select: jest.fn(),
  confirm: jest.fn(),
  multiselect: jest.fn(),
  isCancel: jest.fn(() => false),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sparkling-method-cli-test-'));
  const originalCwd = process.cwd();
  process.chdir(tempDir);
  try {
    await fn(tempDir);
  } finally {
    process.chdir(originalCwd);
    await fs.remove(tempDir);
  }
}

describe('sparkling-method cli', () => {
  it('initializes a project from the template', async () => {
    await withTempDir(async (cwd) => {
      const templateDir = path.join(cwd, 'template');
      await fs.ensureDir(path.join(templateDir, 'src'));
      await fs.writeFile(path.join(templateDir, 'src', 'method.d.ts'), '// placeholder');

      (p.text as jest.Mock)
        .mockResolvedValueOnce('com.example.toast')
        .mockResolvedValueOnce('Demo');
      (p.select as jest.Mock).mockResolvedValueOnce('kts');

      await runInit('toast-module', { template: templateDir });

      const projectDir = path.join(cwd, 'toast-module');
      const pkgJson = await fs.readJson(path.join(projectDir, 'package.json'));
      expect(pkgJson.name).toBe('toast-module');

      const moduleConfig = await fs.readJson(path.join(projectDir, 'module.config.json'));
      expect(moduleConfig.packageName).toBe('com.example.toast');
      expect(moduleConfig.moduleName).toBe('Demo');
      expect(moduleConfig.androidDsl).toBe('kts');

      const androidDir = path.join(projectDir, 'android', 'src', 'main', 'java', 'com', 'example', 'toast', 'demo');
      const iosDir = path.join(projectDir, 'ios', 'Source', 'Core', 'demo');
      await expect(fs.pathExists(androidDir)).resolves.toBe(true);
      await expect(fs.pathExists(iosDir)).resolves.toBe(true);
    });
  });

  it('prompts for project name when omitted', async () => {
    await withTempDir(async (cwd) => {
      const templateDir = path.join(cwd, 'template');
      await fs.ensureDir(path.join(templateDir, 'src'));
      await fs.writeFile(path.join(templateDir, 'src', 'method.d.ts'), '// placeholder');

      // promptProjectName calls text once, then promptModuleInfo calls text twice + select once
      (p.text as jest.Mock)
        .mockResolvedValueOnce('toast-module')
        .mockResolvedValueOnce('com.example.toast')
        .mockResolvedValueOnce('Demo');
      (p.select as jest.Mock).mockResolvedValueOnce('kts');

      await runInit(undefined, { template: templateDir });

      const projectDir = path.join(cwd, 'toast-module');
      await expect(fs.pathExists(projectDir)).resolves.toBe(true);
    });
  });

  it('generates metadata and native stubs from definitions', async () => {
    await withTempDir(async (cwd) => {
      await fs.writeJson(path.join(cwd, 'module.config.json'), {
        packageName: 'com.example.toast',
        moduleName: 'demo'
      });

      const srcDir = path.join(cwd, 'src');
      await fs.ensureDir(srcDir);
      await fs.writeFile(
        path.join(srcDir, 'method.d.ts'),
        `interface ShowToastRequest {\n  message: string;\n  /** @default 2000 */\n  duration?: number;\n}\n\ninterface ShowToastResponse {\n  success: boolean;\n  count: number;\n}\n\ndeclare function showToast(params: ShowToastRequest, callback: (res: ShowToastResponse) => void): void;`
      );

      await runCodegen({ src: 'src' });

      const metadataPath = path.join(cwd, 'generated', 'metadata', 'showToast.json');
      const metadata = await fs.readJson(metadataPath);
      expect(metadata.name).toBe('showToast');
      expect(metadata.moduleName).toBe('demo');

      const kotlinPath = path.join(
        cwd,
        'android',
        'src',
        'main',
        'java',
        'com',
        'example',
        'toast',
        'demo',
        'showtoast',
        'AbsShowToastMethodIDL.kt'
      );
      const swiftPath = path.join(cwd, 'ios', 'Source', 'Core', 'Demo', 'ShowToast', 'ShowToastIDL.swift');

      await expect(fs.pathExists(kotlinPath)).resolves.toBe(true);
      await expect(fs.pathExists(swiftPath)).resolves.toBe(true);

      const kotlinContent = await fs.readFile(kotlinPath, 'utf8');
      expect(kotlinContent.split('\n')[0]).toBe('package com.example.toast.demo.showtoast');
      expect(kotlinContent).toContain('AbsShowToastMethodIDL');
      expect(kotlinContent).toContain('duration');
      expect(kotlinContent).toContain('interface IDLMethodShowToastResultModel : IDLMethodBaseResultModel');
      expect(kotlinContent).toContain("// you can't set a Number type to this param");
      expect(kotlinContent).not.toContain('&#x2F;');

      const swiftContent = await fs.readFile(swiftPath, 'utf8');
      expect(swiftContent).toContain('class SPKShowToastMethodResultModel');
      expect(swiftContent).toContain('open class SPKShowToastMethod: SPKMethod {');
      expect(swiftContent).toContain('@objc public var message: String?');
      expect(swiftContent).toContain('@objc public var duration: Double = 2000');
      expect(swiftContent).toContain('@objc public var count: NSNumber?');
      expect(swiftContent).toContain('["message"]');
      expect(swiftContent).not.toContain('PipeMethod');
    });
  });

  it('writes TypeScript that compiles', async () => {
    await withTempDir(async (cwd) => {
      await fs.writeJson(path.join(cwd, 'module.config.json'), { packageName: 'com.example', moduleName: 'demo' });
      await fs.outputFile(
        path.join(cwd, 'src', 'method.d.ts'),
        `interface Item { id: string; }
interface SayHelloRequest {
  /** @default "formal" */
  style?: 'formal' | 'casual';
  name: string;
  count: number;
  item: Item;
}
interface SayHelloResponse { code: number; msg: string; data?: { greeting: string }; }
interface PingResponse { code: number; msg: string; }
interface SaveRequest { item: Item; }
declare function sayHello(params: SayHelloRequest, callback: (res: SayHelloResponse) => void): void;
declare function ping(callback: (res: PingResponse) => void): void;
declare function save(params: SaveRequest, callback: (res: PingResponse) => void): void;`
      );

      await runCodegen({ src: 'src' });

      await fs.outputFile(
        path.join(cwd, 'pipe.ts'),
        'export default { call(_name: string, _params: unknown, _callback: (value: unknown) => void): void {} };'
      );
      await fs.outputFile(
        path.join(cwd, 'use.ts'),
        `import { ping, save, sayHello, type Item } from './index';
const item: Item = { id: 'a' };
sayHello({ name: 'Ada', count: 0, item }, (res) => res.data?.greeting);
ping((res) => res.code);
save({ item }, (res) => res.msg);`
      );
      const program = ts.createProgram([path.join(cwd, 'use.ts')], {
        outDir: path.join(cwd, 'dist'),
        declaration: true,
        strict: true,
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        lib: ['lib.es2020.d.ts', 'lib.dom.d.ts'],
        types: [],
        baseUrl: cwd,
        paths: { 'sparkling-method': ['./pipe.ts'] }
      });
      const errors = ts.getPreEmitDiagnostics(program)
        .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '));
      expect(errors).toEqual([]);

      // The built module keeps its types.
      program.emit();
      await fs.outputFile(
        path.join(cwd, 'consumer.ts'),
        "import { sayHello } from './dist/index';\nsayHello({ count: 0, item: { id: 'a' } }, () => {});"
      );
      const consumer = ts.createProgram([path.join(cwd, 'consumer.ts')], {
        noEmit: true,
        strict: true,
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        types: []
      });
      const consumerErrors = ts.getPreEmitDiagnostics(consumer)
        .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '));
      expect(consumerErrors).toHaveLength(1);
      expect(consumerErrors[0]).toContain("Property 'name' is missing");

      // Declarations generated by older versions must not replace the original ones.
      await fs.copy(path.join(cwd, 'src', 'say-hello', 'say-hello.types.ts'), path.join(cwd, 'src', 'say-hello', 'say-hello.d.ts'));
      await fs.appendFile(
        path.join(cwd, 'src', 'say-hello', 'say-hello.d.ts'),
        'declare function sayHello(params: SayHelloRequest, callback: (res: SayHelloResponse) => void): void;'
      );
      await runCodegen({ src: 'src' });
      expect((await fs.readdir(path.join(cwd, 'generated', 'metadata'))).sort())
        .toEqual(['ping.json', 'save.json', 'sayHello.json']);
      const swift = await fs.readFile(path.join(cwd, 'ios', 'Source', 'Core', 'Demo', 'SayHello', 'SayHelloIDL.swift'), 'utf8');
      expect(swift).toContain('@objc public var style: String = "formal"');
      const declarations = await fs.readFile(path.join(cwd, 'src', 'say-hello', 'say-hello.types.ts'), 'utf8');
      expect(declarations).toContain('* @default "formal"');

      // 0 is a valid number.
      const implementation = await fs.readFile(path.join(cwd, 'src', 'say-hello', 'say-hello.ts'), 'utf8');
      expect(implementation).not.toContain('!params.count');
    });
  });

  it('writes Swift defaults, nested models and arrays of models', async () => {
    await withTempDir(async (cwd) => {
      await fs.writeJson(path.join(cwd, 'module.config.json'), { packageName: 'com.example', moduleName: 'demo' });
      await fs.outputFile(
        path.join(cwd, 'src', 'method.d.ts'),
        `interface Item { id: string; }
interface HelloRequest {
  /** @default "formal" */
  style?: 'formal' | 'casual';
  item: Item;
  items?: Item[];
  tags?: string[];
  description: string;
}
interface HelloResponse { code: number; msg: string; data?: { greeting: string }; }
declare function hello(params: HelloRequest, callback: (res: HelloResponse) => void): void;`
      );

      await runCodegen({ src: 'src' });

      const swift = await fs.readFile(path.join(cwd, 'ios', 'Source', 'Core', 'Demo', 'Hello', 'HelloIDL.swift'), 'utf8');
      expect(swift).toContain('@objc public var style: String = "formal"');
      expect(swift).toContain('@objc public var item: SPKHelloMethodItemModel?');
      expect(swift).toContain('@objc public var tags: [String]?');
      expect(swift).toContain('class SPKHelloMethodItemModel: SPKMethodModel');
      expect(swift).toContain('class func itemsJSONTransformer()');
      expect(swift).toContain('arrayTransformer(withModelClass: SPKHelloMethodItemModel.self)');
      expect(swift).toMatch(/class SPKHelloMethodResultModel: SPKMethodModel {\s+@objc public var greeting: String\?/);
      expect(swift).not.toContain('public var code');
      // `description` belongs to NSObject, so the property needs another name.
      expect(swift).toContain('@objc public var descriptionValue: String?');
      expect(swift).toContain('"descriptionValue": "description"');
      expect(swift).toContain('["item", "description"]');

      const kotlin = await fs.readFile(
        path.join(cwd, 'android', 'src', 'main', 'java', 'com', 'example', 'demo', 'hello', 'AbsHelloMethodIDL.kt'),
        'utf8'
      );
      expect(kotlin).toContain('results = ["greeting"]');
      expect(kotlin).not.toContain('var code');
      expect(swift).not.toMatch(/&\w+;|&#/);
    });
  });
});
