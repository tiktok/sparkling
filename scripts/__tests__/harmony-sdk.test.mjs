// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import assert from 'node:assert/strict';
import test from 'node:test';
import { validateSdkApi } from '../../template/sparkling-app-template/harmony/sdk.mjs';

test('the app build accepts SDK API 26 and newer versions', () => {
  for (const version of [26, '26', 27, '27', 30]) assert.equal(validateSdkApi(version), Number(version));
});

test('the app build rejects old or malformed SDK metadata, distinguishing the device floor', () => {
  for (const version of [22, 25, '', null, undefined, 'unknown', '26.5', Infinity]) {
    assert.throws(() => validateSdkApi(version), /API 26 or later \(minimum device API: 22\)/);
  }
});
