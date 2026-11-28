import { util } from '@kit.ArkTS';
import { LynxMediaResourceFetcher, LynxResourceRequest, LynxView, MetaData, ModuleClassWrapper, TemplateData } from '@lynx/lynx';
import { checkBundle, MethodRegistry, PageRoute, pageMethods, SparklingPipe } from './Pipe';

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
  methods: MethodRegistry = new Map();
  @State private ready: boolean = false;
  @State private error: string = '';
  private buffer?: ArrayBuffer;
  private bundle: string = '';
  private modules: Map<string, ModuleClassWrapper> = new Map();
  private media: PackagedMedia = new PackagedMedia();
  private metadata: MetaData = new MetaData();

  async aboutToAppear(): Promise<void> {
    try {
      const ui = this.getUIContext();
      const route = this.route ?? (ui.getRouter().getParams() as PageRoute | undefined);
      this.bundle = route?.bundle ?? this.entryBundle;
      checkBundle(this.bundle);
      const context = ui.getHostContext()!;
      const bytes = await context.resourceManager.getRawFileContent('sparkling/' + this.bundle);
      this.buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const id = util.generateRandomUUID();
      const methods = pageMethods(ui, this.routePage, id, this.pathStack);
      this.methods.forEach((handler, name) => methods.set(name, handler));
      this.modules.set('spkPipe', { moduleClass: SparklingPipe, param: methods });
      const query: Record<string, string> = route?.queryItems ?? {};
      const props: Record<string, Object> = { 'os': 'harmony', 'containerID': id, 'queryItems': query };
      this.metadata = new MetaData(undefined, new TemplateData(props));
      this.ready = true;
    } catch (reason) {
      this.error = 'Unable to open ' + this.bundle + ': ' + (reason as Error).message;
    }
  }

  build() {
    Column() {
      if (this.ready) {
        LynxView({ url: this.bundle, buffer: this.buffer, modules: this.modules, metaData: this.metadata,
          mediaResourceFetcher: this.media }).width('100%').height('100%')
      } else if (this.error) {
        Text(this.error)
      }
    }
    .width('100%')
    .height('100%')
    // Let ArkUI composite the Lynx subtree as one layer during page transitions.
    .renderGroup(true)
  }
}
