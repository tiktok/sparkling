// Copyright (c) 2025 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import { execSync } from 'node:child_process';
import * as p from '@clack/prompts';
import { ui } from '../ui';
import { createSpinner } from '../utils/spinner';
import { isVerboseEnabled, verboseLog } from '../utils/verbose';
import { DEFAULT_PLATFORMS, type Platform } from './platforms';

const parsePackageManagerFromUserAgent = (userAgent: string | undefined): string | undefined => {
  if (!userAgent) return undefined;
  const agent = userAgent.toLowerCase();
  if (agent.includes('pnpm')) return 'pnpm';
  if (agent.includes('yarn')) return 'yarn';
  if (agent.includes('bun')) return 'bun';
  if (agent.includes('npm')) return 'npm';
  return undefined;
};

export async function installDependencies(distFolder: string, packageManager?: string): Promise<boolean> {
  if (!packageManager) {
    return false;
  }

  const s = createSpinner();
  s.start(`Installing with ${packageManager}...`);
  const stdioMode = isVerboseEnabled() ? 'inherit' : 'pipe';

  try {
    if (isVerboseEnabled()) {
      verboseLog(`Executing "${packageManager} install" in ${distFolder}`);
    }
    execSync(`${packageManager} install`, {
      cwd: distFolder,
      stdio: stdioMode,
    });
    s.stop(`Installed with ${packageManager}`);
    return true;
  } catch (error) {
    s.stop(`Failed to install dependencies with ${packageManager}`);
    if (isVerboseEnabled()) {
      verboseLog(`Install failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    p.log.warn(`Failed to install dependencies. Run '${packageManager} install' manually.`);
    return false;
  }
}

export async function initializeGitRepo(distFolder: string): Promise<void> {
  const stdioMode = isVerboseEnabled() ? 'inherit' : 'pipe';
  const s = createSpinner();
  try {
    try {
      execSync('git --version', { stdio: stdioMode });
    } catch {
      p.log.warn('Git is not installed or not in PATH. Skipping git initialization.');
      return;
    }

    s.start('Initializing git repository...');
    if (isVerboseEnabled()) {
      verboseLog(`Initializing git repository in ${distFolder}`);
    }
    execSync('git init', { cwd: distFolder, stdio: stdioMode });
    s.stop('Initialized git repository');
  } catch (error) {
    s.stop('Failed to initialize git repository');
    p.log.warn('Failed to initialize git repository. Run "git init" manually.');
  }
}

export function detectPackageManager(): string {
  const fromUserAgent = parsePackageManagerFromUserAgent(process.env.npm_config_user_agent);
  if (fromUserAgent) {
    if (isVerboseEnabled()) {
      verboseLog(`Detected package manager from user agent: ${fromUserAgent}`);
    }
    return fromUserAgent;
  }

  try {
    execSync('pnpm --version', { stdio: 'ignore' });
    const pm = 'pnpm';
    if (isVerboseEnabled()) {
      verboseLog(`Detected package manager by probing executables: ${pm}`);
    }
    return pm;
  } catch {
    try {
      execSync('yarn --version', { stdio: 'ignore' });
      const pm = 'yarn';
      if (isVerboseEnabled()) {
        verboseLog(`Detected package manager by probing executables: ${pm}`);
      }
      return pm;
    } catch {
      try {
        execSync('bun --version', { stdio: 'ignore' });
        const pm = 'bun';
        if (isVerboseEnabled()) {
          verboseLog(`Detected package manager by probing executables: ${pm}`);
        }
        return pm;
      } catch {
        const pm = 'npm';
        if (isVerboseEnabled()) {
          verboseLog(`Defaulting package manager to ${pm}`);
        }
        return pm;
      }
    }
  }
}

export function showCompletionNotes(targetDir: string, packageManager?: string, didInstall = false, platforms: readonly Platform[] = DEFAULT_PLATFORMS): void {
  const formatScriptCommand = (script: string) => {
    const pm = packageManager ?? 'npm';
    return pm === 'npm' ? `${pm} run ${script}` : `${pm} ${script}`;
  };

  const nextSteps = [`cd ${targetDir}`];

  if (didInstall) {
    nextSteps.push('Dependencies installed. If you change tooling, re-run install manually.');
  } else {
    nextSteps.push(`Install dependencies: ${formatScriptCommand('install')}`);
  }

  if (platforms.includes('ios')) nextSteps.push(formatScriptCommand('run:ios'));
  if (platforms.includes('android')) nextSteps.push(formatScriptCommand('run:android'));
  if (platforms.includes('harmony')) nextSteps.push(formatScriptCommand('build:harmony'));

  const tips = [
    ...(platforms.includes('ios') ? ['iOS: ensure Xcode Command Line Tools are installed.'] : []),
    ...(platforms.includes('android') ? ['Android: ensure ANDROID_HOME and SDK platforms are set.'] : []),
    ...(platforms.includes('harmony') ? ['HarmonyOS: install DevEco Studio with SDK API 26 or later and set DEVECO_SDK_HOME.'] : []),
  ];

  p.note(
    [...nextSteps, '', ...tips.map(t => ui.tip(t))].join('\n'),
    `✔ Project created at ${targetDir}`,
  );
}
