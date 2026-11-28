import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { url } from '@kit.ArkTS';
import { LynxModule } from '@lynx/lynx';

export interface PipeResult {
  code: number;
  msg: string;
  data?: Object;
}

export type MethodHandler = (data: Record<string, Object>) => Promise<PipeResult>;
export type MethodRegistry = Map<string, MethodHandler>;

interface PipeRequest {
  data?: Record<string, Object>;
}

export class SparklingPipe extends LynxModule {
  call(name: string, request: PipeRequest, callback: (response: PipeResult) => void): void {
    const handler = (this.param as MethodRegistry).get(name);
    if (!handler) {
      callback({ code: -1, msg: 'Unknown native method: ' + name });
      return;
    }
    handler(request.data ?? {}).then(callback, (reason: Error) => {
      callback({ code: 0, msg: reason.message ?? String(reason) });
    });
  }
}

export interface PageRoute {
  bundle: string;
  queryItems: Record<string, string>;
}

export function checkBundle(path: string): void {
  if (!path.endsWith('.lynx.bundle') || !path.split('/').every((part: string) =>
    /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(part))) {
    throw new Error('Expected a packaged Lynx bundle path');
  }
}

interface StoredValue {
  value: Object;
  expires: number;
}

export function pageMethods(ui: UIContext, routePage: string, containerID: string, pathStack?: NavPathStack): MethodRegistry {
  const context = ui.getHostContext() as common.UIAbilityContext;
  const router = ui.getRouter();
  const methods: MethodRegistry = new Map();
  methods.set('router.open', async (data: Record<string, Object>): Promise<PipeResult> => {
    const uri = new url.URL(data['scheme'] as string);
    if (uri.protocol !== 'hybrid:' || uri.hostname !== 'lynxview_page') {
      throw new Error('Unsupported Sparkling route');
    }
    const params = uri.searchParams;
    const bundle = params.get('bundle') ?? '';
    checkBundle(bundle);
    const parts = ('sparkling/' + bundle).split('/');
    const file = parts.pop()!;
    const files = await context.resourceManager.getRawFileList(parts.join('/'));
    if (!files.includes(file)) {
      throw new Error('Bundle does not exist: ' + bundle);
    }
    const queryItems: Record<string, string> = {};
    params.forEach((value: string, key: string) => { queryItems[key] = value; });
    const route: PageRoute = { bundle, queryItems };
    const replace = data['replace'] === true;
    if (pathStack && !replace) {
      await pathStack.pushDestinationByName(routePage, route);
    } else if (pathStack && pathStack.size() > 0) {
      await pathStack.replaceDestination(new NavPathInfo(routePage, route));
    } else if (replace) {
      await router.replaceUrl({ url: routePage, params: route });
    } else {
      await router.pushUrl({ url: routePage, params: route });
    }
    return { code: 1, msg: 'ok' };
  });
  methods.set('router.close', async (data: Record<string, Object>): Promise<PipeResult> => {
    if (data['containerID'] && data['containerID'] !== containerID) {
      throw new Error('Only the current container can be closed');
    }
    if (pathStack && pathStack.size() > 0) {
      pathStack.pop(data['animated'] === true);
    } else if (Number(router.getLength()) > 1) {
      router.back();
    } else {
      await context.terminateSelf();
    }
    return { code: 1, msg: 'ok' };
  });
  const store = preferences.getPreferencesSync(context, { name: 'sparkling-storage' });
  methods.set('storage.setItem', async (data: Record<string, Object>): Promise<PipeResult> => {
    const key = storageKey(data);
    const duration = data['validDuration'] as number | undefined;
    const entry: StoredValue = { value: data['data'], expires: duration === undefined ? 0 : Date.now() + duration * 1000 };
    store.putSync(key, JSON.stringify(entry));
    await store.flush();
    return { code: 1, msg: 'ok' };
  });
  methods.set('storage.getItem', async (data: Record<string, Object>): Promise<PipeResult> => {
    const key = storageKey(data);
    const raw = store.getSync(key, '') as string;
    if (!raw) {
      return { code: 1, msg: 'ok' };
    }
    const entry = JSON.parse(raw) as StoredValue;
    if (entry.expires !== 0 && entry.expires <= Date.now()) {
      store.deleteSync(key);
      await store.flush();
      return { code: 1, msg: 'ok' };
    }
    const result: Record<string, Object> = { 'data': entry.value };
    return { code: 1, msg: 'ok', data: result };
  });
  return methods;
}

function storageKey(data: Record<string, Object>): string {
  const key = data['key'];
  if (typeof key !== 'string' || !key.trim()) {
    throw new Error('Expected a storage key');
  }
  return JSON.stringify([data['biz'] ?? '', key]);
}
