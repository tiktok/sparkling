import { UIAbility } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { initializeSparkling } from '@sparkling/runtime';

export default class EntryAbility extends UIAbility {
  onCreate(): void {
    initializeSparkling(this.context);
  }

  onWindowStageCreate(stage: window.WindowStage): void {
    AppStorage.setOrCreate('lynxWindowStage', stage);
    stage.loadContent('pages/Index');
  }

  onWindowStageDestroy(): void {
    AppStorage.delete('lynxWindowStage');
  }
}
