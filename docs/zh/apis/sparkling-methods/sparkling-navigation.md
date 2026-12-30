# `sparkling-navigation`

用于从 Lynx/JS 中打开和关闭 Sparkling 页面的路由辅助 API。

## 安装

```bash
npm install sparkling-navigation
```

## 导出

### `open(params, callback)`

通过 `scheme` 打开一个页面/路由。

- **请求**：`{ scheme: string; options?: OpenOptions }`
- **响应**：`{ code: number; msg: string }`

示例：

```ts
import { open } from 'sparkling-navigation';

open(
  { scheme: 'hybrid://lynxview_page?bundle=main.lynx.bundle&title=Home' },
  (res) => {
    console.log(res.code, res.msg);
  }
);
```

`OpenOptions`：
- `replace` 和 `replaceType` 控制关闭发起页的时机。默认的 `onlyCloseAfterOpenSucceed` 在打开失败时保留发起页；`alwaysCloseBeforeOpen` 先关闭发起页再加载目标；`alwaysCloseAfterOpen` 在尝试打开后关闭发起页，包括打开失败的情况。
- `useSysBrowser` 请求在应用外打开网页。iOS 模板交给系统浏览器，HarmonyOS 模板将 HTTP(S) 链接交给系统，可能打开关联应用或浏览器。Android 模板将 scheme 交给宿主路由。
- `interceptor?: string`
- `extra?: object`

在 HarmonyOS 上，如果发起页是栈中最后一页，`alwaysCloseBeforeOpen` 会先校验资源，再用一次导航操作替换该页。校验或替换失败时仍会关闭发起页。

### `close(params?, callback?)`

关闭当前页面（或通过 ID 关闭指定容器）。

HarmonyOS 模板中的 `close()` 关闭发起调用的容器，即使它已被其他页面覆盖。显式指定 `containerID` 可以关闭同一导航栈中的页面，未知 ID 会返回失败。传入 `animated: true` 可为栈顶页面播放关闭动画。

在 HarmonyOS 上可用 `sparkling-method` 的 `pipe.on` 监听 `viewAppeared` 和 `viewDisappeared`。宿主也发送 iOS 名称 `kHybridKitEventViewDidAppear` 和 `kHybridKitEventViewDidDisappear`，同一业务操作只需订阅一组。`viewDisappearedWithType` 携带 `{ type }`，取值为 `covered`（被覆盖）、`destroy`（退出）或 `appResignActive`（进入后台）。

示例：

```ts
import { close } from 'sparkling-navigation';

close(); // 关闭当前页面
```

### `navigate(params, callback)`

根据 bundle 路径和可选参数构建 `hybrid://...` Scheme，然后打开。

- **请求**：`{ path: string; options?: NavigateOptions; baseScheme?: string }`
- `path` 必须是**相对 bundle 路径**，例如 `main.lynx.bundle`（而非完整 Scheme）。
- `baseScheme` 在实现中默认为 `hybrid://lynxview_page`。

示例：

```ts
import { navigate } from 'sparkling-navigation';

navigate(
  {
    path: 'main.lynx.bundle',
    options: {
      params: {
        title: 'Home',
        hide_nav_bar: 1,
      },
    },
  },
  (res) => {
    console.log(res.code, res.msg);
  }
);
```

说明：
- `navigate(...).options.params` 支持多种参数（如 `title`、`hide_nav_bar`、`container_bg_color` 等）。
  某个参数是否生效取决于原生端的支持情况。关于跨平台参数子集，请参阅 [Scheme](../scheme)。

## 原生方法名

此包调用以下方法：
- `router.open`
- `router.close`

你的宿主应用必须注册这些方法的原生实现。参阅
[Sparkling Method SDK](../sparkling-method-android) / [iOS](../sparkling-method-ios)。

所有方法都使用统一的 [Sparkling Method 响应码](../response-codes)。
