import { common } from '@kit.AbilityKit';
import { ImageKnife } from '@ohos/imageknifepro';
import { LynxEnv, LynxServiceCenter, LynxServiceType } from '@lynx/lynx';
import { LynxImageService } from '@lynx/lynx_image_service';
import { LynxHttpService } from '@lynx/lynx_http_service';

export { SparklingPage } from './src/main/ets/SparklingPage';
export { MethodHandler, MethodRegistry, PipeResult } from './src/main/ets/Pipe';
export { PageRoute, SparklingPathStack } from './src/main/ets/Routes';
export { PageLifecycle } from './src/main/ets/PageLifecycle';

export function initializeSparkling(context: common.UIAbilityContext): void {
  // Initialize the native image loader before Lynx creates its first image node.
  ImageKnife.getInstance();
  LynxServiceCenter.registerService(LynxServiceType.Image, LynxImageService.instance);
  LynxServiceCenter.registerService(LynxServiceType.Http, LynxHttpService.instance);
  LynxEnv.initialize(context);
}
