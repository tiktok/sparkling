import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { PageRouter } from './Routes';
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

interface StoredValue {
  value: Object;
  expires: number;
}

export function pageMethods(ui: UIContext, routePage: string, containerID: string, pathStack?: NavPathStack): MethodRegistry {
  const context = ui.getHostContext() as common.UIAbilityContext;
  const router = new PageRouter(ui, routePage, containerID, pathStack);
  const methods: MethodRegistry = new Map();
  methods.set('router.open', async (data: Record<string, Object>): Promise<PipeResult> => {
    await router.open(data);
    return { code: 1, msg: 'ok' };
  });
  methods.set('router.close', async (data: Record<string, Object>): Promise<PipeResult> => {
    await router.close(data['containerID'] as string ?? containerID, data['animated'] === true);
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
  methods.set('storage.removeItem', async (data: Record<string, Object>): Promise<PipeResult> => {
    store.deleteSync(storageKey(data));
    await store.flush();
    return { code: 1, msg: 'ok' };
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
