import { util } from '@kit.ArkTS';
import { common, ConfigurationConstant } from '@kit.AbilityKit';
import { deviceInfo } from '@kit.BasicServicesKit';
import { display, window } from '@kit.ArkUI';
import { LynxMediaResourceFetcher, LynxResourceRequest, LynxView, MetaData, ModuleClassWrapper, TemplateData } from '@lynx/lynx';
import { MethodRegistry, pageMethods, SparklingPipe } from './Pipe';
import { checkBundle, PageRoute } from './Routes';
import { PageLifecycle } from './PageLifecycle';

class PackagedMedia extends LynxMediaResourceFetcher {
  shouldRedirectUrl(request: LynxResourceRequest): string {
    const prefix = 'asset:///';
    return request.url.startsWith(prefix) ? 'resource://rawfile/sparkling/' + request.url.slice(prefix.length) : request.url;
  }
}

@Component
export struct SparklingPage {
  entryBundle: string = 'main.lynx.bundle';
  routePage: string = 'pages/Index';
  pathStack?: NavPathStack;
  route?: PageRoute;
  lifecycle: PageLifecycle = new PageLifecycle();
  methods: MethodRegistry = new Map();
  @State private ready: boolean = false;
  @State private measured: boolean = false;
  @State private error: string = '';
  private buffer?: ArrayBuffer;
  private bundle: string = '';
  private modules: Map<string, ModuleClassWrapper> = new Map();
  private media: PackagedMedia = new PackagedMedia();
  private metadata: MetaData = new MetaData();
  private hostWindow?: window.Window;
  private viewport?: Area;
  private active: boolean = false;
  private refreshMetrics = (): void => {
    if (!this.hostWindow || !this.viewport) return;
    const ui = this.getUIContext();
    const screen = display.getDefaultDisplaySync();
    const props = this.hostWindow.getWindowProperties();
    const system = this.hostWindow.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM);
    const cutout = this.hostWindow.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT);
    const navigation = this.hostWindow.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
    const viewportTop = Number(this.viewport.globalPosition.y);
    const viewportHeight = Number(this.viewport.height);
    const top = Math.max(system.topRect.height, cutout.topRect.height);
    const bottom = Math.max(system.bottomRect.height, navigation.bottomRect.height, cutout.bottomRect.height);
    const topInset = Math.max(0, ui.px2vp(top) - viewportTop);
    const bottomInset = Math.max(0, viewportTop + viewportHeight - ui.px2vp(props.windowRect.height - bottom));
    const metrics: Record<string, Object> = {
      'screenWidth': ui.px2vp(screen.width), 'screenHeight': ui.px2vp(screen.height),
      'statusBarHeight': ui.px2vp(system.topRect.height), 'navigationBarHeight': ui.px2vp(bottom),
      'topHeight': topInset, 'bottomHeight': bottomInset, 'safeAreaHeight': topInset,
      'contentHeight': Math.max(0, viewportHeight - topInset - bottomInset)
    };
    const update = new MetaData(undefined, new TemplateData(metrics));
    this.metadata.merge(update);
    this.lifecycle.context?.updateMetaData(update);
  };

  async aboutToAppear(): Promise<void> {
    this.active = true;
    try {
      const ui = this.getUIContext();
      const route = this.route ?? (ui.getRouter().getParams() as PageRoute | undefined);
      this.bundle = route?.bundle ?? this.entryBundle;
      checkBundle(this.bundle);
      const context = ui.getHostContext() as common.UIAbilityContext;
      const bytes = await context.resourceManager.getRawFileContent('sparkling/' + this.bundle);
      if (!this.active) return;
      this.buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const id = route?.containerID ?? util.generateRandomUUID();
      const methods = pageMethods(ui, this.routePage, id, this.pathStack);
      this.methods.forEach((handler, name) => methods.set(name, handler));
      this.modules.set('spkPipe', { moduleClass: SparklingPipe, param: methods });
      const query: Record<string, string> = route?.queryItems ?? {};
      const props: Record<string, Object> = {
        'os': 'harmony', 'osVersion': deviceInfo.osFullName, 'containerID': id, 'queryItems': query,
        'theme': context.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK ? 'dark' : 'light'
      };
      this.metadata = new MetaData(undefined, new TemplateData(props));
      this.hostWindow = window.findWindow(ui.getWindowName());
      this.refreshMetrics();
      this.hostWindow.on('windowSizeChange', this.refreshMetrics);
      this.hostWindow.on('avoidAreaChange', this.refreshMetrics);
      this.ready = true;
    } catch (reason) {
      this.error = 'Unable to open ' + this.bundle + ': ' + (reason as Error).message;
    }
  }

  aboutToDisappear(): void {
    this.active = false;
    this.hostWindow?.off('windowSizeChange', this.refreshMetrics);
    this.hostWindow?.off('avoidAreaChange', this.refreshMetrics);
    this.lifecycle.hide('destroy');
  }

  build() {
    Column() {
      if (this.ready && this.measured) {
        LynxView({ url: this.bundle, buffer: this.buffer, modules: this.modules, metaData: this.metadata,
          clients: [this.lifecycle], mediaResourceFetcher: this.media }).width('100%').height('100%')
      } else if (this.error) {
        Text(this.error)
      }
    }
    .width('100%')
    .height('100%')
    .onAreaChange((_, area: Area) => {
      this.viewport = area;
      this.refreshMetrics();
      this.measured = Number(area.height) > 0;
    })
    // Let ArkUI composite the Lynx subtree as one layer during page transitions.
    .renderGroup(true)
  }
}
