import { LynxContext, LynxViewClient } from '@lynx/lynx';

// Destination visibility and Lynx template loading can finish in either order.
export class PageLifecycle extends LynxViewClient {
  context?: LynxContext;
  private loaded: boolean = false;
  private visible: boolean = false;
  private appeared: boolean = false;
  private destroyed: boolean = false;

  onPageStarted(context: LynxContext): void {
    this.context = context;
    this.loaded = false;
    this.appeared = false;
    this.destroyed = false;
  }

  onLoadSuccess(): void {
    this.loaded = true;
    if (this.visible) this.show();
  }

  show(): void {
    this.visible = true;
    if (!this.loaded || !this.context || this.appeared || this.destroyed) return;
    this.appeared = true;
    this.context.onEnterForeground();
    this.context.sendGlobalEvent('viewAppeared', []);
    this.context.sendGlobalEvent('kHybridKitEventViewDidAppear', []);
  }

  hide(reason: string): void {
    this.visible = false;
    if (!this.context || !this.loaded || this.destroyed) return;
    this.destroyed = reason === 'destroy';
    if (!this.appeared) {
      if (this.destroyed) this.context.sendGlobalEvent('viewDisappearedWithType', [{ type: reason }]);
      return;
    }
    this.appeared = false;
    this.context.sendGlobalEvent('viewDisappeared', []);
    this.context.sendGlobalEvent('kHybridKitEventViewDidDisappear', []);
    this.context.sendGlobalEvent('viewDisappearedWithType', [{ type: reason }]);
    this.context.onEnterBackground();
  }
}
