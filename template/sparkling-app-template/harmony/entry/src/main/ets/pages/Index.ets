import { PageRoute, SparklingPage } from '@sparkling/runtime';

@Entry
@Component
struct Index {
  private pathStack: NavPathStack = new NavPathStack();

  @Builder
  destination(name: string, route: Object) {
    NavDestination() {
      SparklingPage({ pathStack: this.pathStack, route: route as PageRoute })
    }.hideTitleBar(true)
  }

  build() {
    Navigation(this.pathStack) {
      SparklingPage({ pathStack: this.pathStack })
    }
    .mode(NavigationMode.Stack)
    .hideTitleBar(true)
    .hideToolBar(true)
    .navDestination(this.destination)
  }
}
