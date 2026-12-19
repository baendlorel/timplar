import path from 'node:path';
import fs from 'node:fs';
import { pkgDir, Version, ask } from './utils.js';
import { build } from './build.js';
import { execSync } from 'node:child_process';

function bump(who: string, arg1: 'major' | 'minor' | 'patch' | (string & {})): string {
  const dir = pkgDir(who);
  const packageJsonPath = path.join(dir, 'package.json');
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));

  const oldVer = packageJson.version;

  const newVer = Version.parse(oldVer).bump(arg1).toString();
  packageJson.version = newVer;

  fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2), 'utf-8');
  console.log(`${packageJson.name} is bumped from ${oldVer} to ${newVer}`);

  return newVer;
}

function revert(who: string, oldVer: string) {
  const packageJsonPath = path.join(pkgDir(who), 'package.json');
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'));
  packageJson.version = oldVer;
  fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2), 'utf-8');
  console.log(`↩ Version reverted to ${oldVer}`);
}

/**
 * Params are verified
 */
function pub(who: string) {
  const dir = pkgDir(who);

  // Root README is the single source of truth; copy it into the package
  // right before publishing.
  for (const readme of ['README.md', 'README.zh.md']) {
    const target = path.join(dir, readme);
    if (fs.existsSync(target)) {
      fs.rmSync(target);
    }
    if (fs.existsSync(readme)) {
      fs.copyFileSync(readme, target);
    }
  }
  // Same for the root assets directory, so README image paths stay valid
  // inside the published package.
  const assetsTarget = path.join(dir, 'assets');
  if (fs.existsSync(assetsTarget)) {
    fs.rmSync(assetsTarget, { recursive: true, force: true });
  }
  if (fs.existsSync('assets')) {
    fs.cpSync('assets', assetsTarget, { recursive: true });
  }
  execSync(`pnpm publish --no-git-checks`, { stdio: 'inherit', cwd: dir });
}

export async function publish(
  who: string | undefined,
  arg1: 'major' | 'minor' | 'patch' = 'patch',
) {
  // Default target: the core package (`timplar`).
  const target = who ?? 'core';
  const dir = pkgDir(target);
  const oldVer = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8')).version;
  const name = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8')).name;
  const newVer = Version.parse(oldVer).bump(arg1).toString();

  console.log(`\nPackages being published:`);
  console.log(`  ${name}:  ${oldVer} → ${newVer}`);
  console.log();
  await ask('Continue? (Y/n) ');

  try {
    bump(target, newVer);
    build(target);
    pub(target);
  } catch (err) {
    console.error('\n❌ Publish failed:', err instanceof Error ? err.message : err);
    revert(target, oldVer);
    return;
  }
  console.log(`"${name}" published with version`, newVer);
}
