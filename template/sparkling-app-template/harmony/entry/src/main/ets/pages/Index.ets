import { common } from '@kit.AbilityKit';
import { PageLifecycle, PageRoute, SparklingPage, SparklingPathStack } from '@sparkling/runtime';

@Component
struct Destination {
  stack!: NavPathStack;
  route!: PageRoute;
  private lifecycle: PageLifecycle = new PageLifecycle();

  build() {
    NavDestination() {
      SparklingPage({ pathStack: this.stack, route: this.route, lifecycle: this.lifecycle })
    }
    .hideTitleBar(true)
    .onShown(() => this.lifecycle.show())
    .onHidden((reason: VisibilityChangeReason) => {
      const inStack = this.stack.getAllPathName().some((_, i) =>
        (this.stack.getParamByIndex(i) as PageRoute).containerID === this.route.containerID);
      this.lifecycle.hide(reason === VisibilityChangeReason.APP_STATE ? 'appResignActive' : (inStack ? 'covered' : 'destroy'));
    })
    .onBackPressed(() => {
      if (this.stack.size() !== 1) return false;
      (this.getUIContext().getHostContext() as common.UIAbilityContext).terminateSelf();
      return true;
    })
  }
}

@Entry
@Component
struct Index {
  private pathStack!: SparklingPathStack;

  aboutToAppear(): void {
    const route = this.getUIContext().getRouter().getParams() as PageRoute | undefined;
    this.pathStack = new SparklingPathStack(route?.bundle ?? 'main.lynx.bundle', route?.queryItems ?? {});
  }

  @Builder
  destination(name: string, route: Object) {
    Destination({ stack: this.pathStack, route: route as PageRoute })
  }

  build() {
    Navigation(this.pathStack) {}
    .mode(NavigationMode.Stack)
    .hideNavBar(true)
    .hideTitleBar(true)
    .hideToolBar(true)
    .navDestination(this.destination)
  }
}
