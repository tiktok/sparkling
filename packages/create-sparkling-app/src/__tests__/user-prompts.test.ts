// Copyright (c) 2025 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.

import * as p from '@clack/prompts';
import { askPlatforms, askProjectName } from '../create-app/user-prompts';

jest.mock('@clack/prompts', () => ({
  text: jest.fn(),
  select: jest.fn(),
  multiselect: jest.fn(),
  confirm: jest.fn(),
  isCancel: jest.fn(() => false),
}));

describe('user prompts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns user-provided project name from text prompt', async () => {
    (p.text as jest.Mock).mockResolvedValueOnce('custom-app');

    const result = await askProjectName({}, 'sparkling-app');

    expect(result).toBe('custom-app');
    expect(p.text).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Project name',
        defaultValue: 'sparkling-app',
      }),
    );
  });

  it('offers HarmonyOS without selecting it by default', async () => {
    (p.multiselect as jest.Mock).mockResolvedValueOnce(['android', 'ios', 'harmony']);
    expect(await askPlatforms({})).toEqual(['android', 'ios', 'harmony']);
    expect(p.multiselect).toHaveBeenCalledWith(expect.objectContaining({
      initialValues: ['android', 'ios'], required: true,
    }));
  });

  it('uses Android and iOS with --yes, and honors explicit platforms', async () => {
    expect(await askPlatforms({ yes: true })).toEqual(['android', 'ios']);
    expect(await askPlatforms({ yes: true, platforms: 'harmony, Android,harmony' })).toEqual(['android', 'harmony']);
    expect(p.multiselect).not.toHaveBeenCalled();
  });

  it.each(['', 'android,', 'windows', 'android,windows'])('rejects invalid platforms: %s', async platforms => {
    await expect(askPlatforms({ platforms })).rejects.toThrow('Choose at least one platform');
  });
});
