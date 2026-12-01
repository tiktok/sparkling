import { common } from '@kit.AbilityKit';
import { url, util } from '@kit.ArkTS';

export interface PageRoute {
  bundle: string;
  queryItems: Record<string, string>;
  containerID?: string;
}

export function createRoute(bundle: string, queryItems: Record<string, string>): PageRoute {
  return { bundle, queryItems, containerID: util.generateRandomUUID() };
}

// This host owns every page in the stack, including its landing page.
export class SparklingPathStack extends NavPathStack {
  constructor(bundle: string, queryItems: Record<string, string>) {
    super();
    this.pushPathByName('pages/Index', createRoute(bundle, queryItems), false);
  }
}

export function checkBundle(path: string): void {
  if (!path.endsWith('.lynx.bundle') || !path.split('/').every((part: string) =>
    /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(part))) {
    throw new Error('Expected a packaged Lynx bundle path');
  }
}

async function resolveRoute(context: common.UIAbilityContext, uri: url.URL): Promise<PageRoute> {
  if (uri.protocol !== 'hybrid:' || uri.hostname !== 'lynxview_page') {
    throw new Error('Unsupported Sparkling route');
  }
  const bundle = uri.searchParams.get('bundle') ?? '';
  checkBundle(bundle);
  const parts = ('sparkling/' + bundle).split('/');
  const file = parts.pop()!;
  if (!(await context.resourceManager.getRawFileList(parts.join('/'))).includes(file)) {
    throw new Error('Bundle does not exist: ' + bundle);
  }
  const query: Record<string, string> = {};
  uri.searchParams.forEach((value: string, key: string) => { query[key] = value; });
  return createRoute(bundle, query);
}

export class PageRouter {
  private context: common.UIAbilityContext;
  private ui: UIContext;
  private ownerIndex: number;
  private page: string;
  private owner: string;
  private stack?: NavPathStack;
  private navBarOwner: boolean;

  constructor(ui: UIContext, page: string, owner: string, stack?: NavPathStack) {
    this.context = ui.getHostContext() as common.UIAbilityContext;
    this.ui = ui;
    this.ownerIndex = ui.getRouter().getState().index;
    this.page = page;
    this.owner = owner;
    this.stack = stack;
    // Older hosts place the landing page in Navigation's navbar instead of the stack.
    this.navBarOwner = stack !== undefined && !(stack instanceof SparklingPathStack) && stack.size() === 0;
  }

  private indexOf(id: string): number {
    const stack = this.stack!;
    for (let i = 0; i < stack.size(); i++) {
      if ((stack.getParamByIndex(i) as PageRoute | undefined)?.containerID === id) return i;
    }
    return -1;
  }

  private remove(id: string, animated: boolean): void {
    const stack = this.stack!;
    const index = this.indexOf(id);
    if (index < 0) throw new Error('Container is no longer in the navigation stack');
    if (index === stack.size() - 1) {
      stack.pop(animated);
    } else {
      stack.removeByIndexes([index]);
    }
  }

  async close(id: string, animated: boolean): Promise<void> {
    const target = id || this.owner;
    if (this.stack && !(this.navBarOwner && target === this.owner)) {
      this.remove(target, animated);
      if (this.stack instanceof SparklingPathStack && this.stack.size() === 0) await this.context.terminateSelf();
      return;
    }
    const router = this.ui.getRouter();
    if (target !== this.owner || (this.stack && this.stack.size() > 0) || router.getState().index !== this.ownerIndex) {
      throw new Error('Container is not the active router page');
    }
    if (Number(router.getLength()) > 1) router.back();
    else await this.context.terminateSelf();
  }

  async open(data: Record<string, Object>): Promise<void> {
    if (data['useSysBrowser'] === true) {
      const uri = new url.URL(data['scheme'] as string);
      if (uri.protocol !== 'https:' && uri.protocol !== 'http:') throw new Error('Expected an HTTP(S) link');
      await this.context.openLink(uri.href, { appLinkingOnly: false });
      return;
    }

    const replace = data['replace'] === true;
    const policy = data['replaceType'] ?? 'onlyCloseAfterOpenSucceed';
    if (!['alwaysCloseBeforeOpen', 'alwaysCloseAfterOpen', 'onlyCloseAfterOpenSucceed'].includes(policy as string)) {
      throw new Error('Invalid replaceType');
    }
    if (!this.stack || (replace && this.navBarOwner)) {
      const router = this.ui.getRouter();
      if (replace && (policy !== 'onlyCloseAfterOpenSucceed' || (this.stack && this.stack.size() > 0) ||
        router.getState().index !== this.ownerIndex)) {
        throw new Error('This replacement requires a Sparkling navigation stack');
      }
      const route = await resolveRoute(this.context, new url.URL(data['scheme'] as string));
      if (replace) {
        if (router.getState().index !== this.ownerIndex) throw new Error('Container is not the active router page');
        await router.replaceUrl({ url: this.page, params: route });
      } else {
        await router.pushUrl({ url: this.page, params: route });
      }
      return;
    }

    const animated = data['animated'] !== false;
    const closeFirst = replace && policy === 'alwaysCloseBeforeOpen';
    // Removing the last destination while resolving the bundle dismisses the Navigation host.
    const replaceLast = closeFirst && this.stack instanceof SparklingPathStack &&
      this.stack.size() === 1 && this.indexOf(this.owner) === 0;
    if (closeFirst && !replaceLast) this.remove(this.owner, false);
    try {
      const route = await resolveRoute(this.context, new url.URL(data['scheme'] as string));
      if (replaceLast) {
        if (this.stack.size() === 1 && this.indexOf(this.owner) === 0) {
          await this.stack.replaceDestination(new NavPathInfo(this.page, route), { animated });
          return;
        }
        this.remove(this.owner, false);
      }
      if (!closeFirst && !this.navBarOwner && this.indexOf(this.owner) < 0) throw new Error('Calling container has closed');
      await this.stack.pushDestinationByName(this.page, route, animated);
    } catch (error) {
      if ((replaceLast || (replace && policy === 'alwaysCloseAfterOpen')) && this.indexOf(this.owner) >= 0) {
        this.remove(this.owner, animated);
      }
      if (replace && this.stack instanceof SparklingPathStack && this.stack.size() === 0) await this.context.terminateSelf();
      throw error as Error;
    }
    if (replace && !closeFirst && this.indexOf(this.owner) >= 0) this.remove(this.owner, false);
  }
}
