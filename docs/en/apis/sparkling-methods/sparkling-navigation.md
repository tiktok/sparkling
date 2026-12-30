# `sparkling-navigation`

Router helper APIs for opening/closing Sparkling pages from Lynx/JS.

## Install

```bash
npm install sparkling-navigation
```

## Exports

### `open(params, callback)`

Open a page/route by `scheme`.

- **Request**: `{ scheme: string; options?: OpenOptions }`
- **Response**: `{ code: number; msg: string }`

Example:

```ts
import { open } from 'sparkling-navigation';

open(
  { scheme: 'hybrid://lynxview_page?bundle=main.lynx.bundle&title=Home' },
  (res) => {
    console.log(res.code, res.msg);
  }
);
```

`OpenOptions`:
- `replace` and `replaceType` control when the calling page closes. The default, `onlyCloseAfterOpenSucceed`, keeps it on failure. `alwaysCloseBeforeOpen` removes it before loading the next page. `alwaysCloseAfterOpen` removes it after the attempt, including on failure.
- `useSysBrowser` asks the host to open a web link externally. The iOS template delegates to the system browser. The HarmonyOS template delegates HTTP(S) links to the system link handler, which may choose an associated app or the browser. The Android template delegates the scheme to its host router.
- `interceptor?: string`
- `extra?: object`

When the calling page is the last page on HarmonyOS, `alwaysCloseBeforeOpen` validates the bundle and replaces that page in a single navigation operation. If validation or replacement fails, the host closes the calling page.

### `close(params?, callback?)`

Close the current page (or a specific container by ID).

In the HarmonyOS template, `close()` targets the calling container, even when another page covers it. An explicit `containerID` selects a page in the same navigation stack. An unknown ID fails. Pass `animated: true` to animate a top-page close.

Use `pipe.on` from `sparkling-method` to listen for `viewAppeared` and `viewDisappeared` on HarmonyOS. The host also emits the iOS names `kHybridKitEventViewDidAppear` and `kHybridKitEventViewDidDisappear`. Subscribe to one naming convention per action. The `viewDisappearedWithType` event carries `{ type }`, with values `covered`, `destroy` or `appResignActive`.

Example:

```ts
import { close } from 'sparkling-navigation';

close(); // close current
```

### `navigate(params, callback)`

Build a `hybrid://...` scheme from a bundle path and optional params, then open it.

- **Request**: `{ path: string; options?: NavigateOptions; baseScheme?: string }`
- `path` must be a **relative bundle path**, e.g. `main.lynx.bundle` (not a full scheme).
- `baseScheme` defaults to `hybrid://lynxview_page` in the implementation.

Example:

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

`NavigateOptions`:
- `params?: object` – query params merged into the scheme
- `replace?: boolean`
- `replaceType?: 'alwaysCloseAfterOpen' | 'alwaysCloseBeforeOpen' | 'onlyCloseAfterOpenSucceed'`
- `interceptor?: string`
- `extra?: object`

See also:
- [sparkling-method](../sparkling-method-ts) – underlying pipe SDK
- [Response codes](../response-codes) – shared success and error code convention
