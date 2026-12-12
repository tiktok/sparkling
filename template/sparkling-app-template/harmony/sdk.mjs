// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.

export function validateSdkApi(value) {
  const api = Number(value);
  if (!Number.isInteger(api) || api < 26) throw new Error('This project requires a HarmonyOS SDK with API 26 or later (minimum device API: 22).');
  return api;
}
