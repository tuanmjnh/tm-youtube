#!/usr/bin/env node
/**
 * Builds the bundled frontend, then the Android debug APK.
 *
 * Usage: node scripts/build-android-apk.mjs [--release]
 * Requires JAVA_HOME on JDK 17 and android/local.properties with sdk.dir.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const repoRoot = process.cwd();
const release = process.argv.includes('--release');

execFileSync(process.execPath, [path.join(repoRoot, 'scripts', 'build-android-static.mjs')], {
  stdio: 'inherit',
  cwd: repoRoot,
});

const androidDir = path.join(repoRoot, 'android');
if (!existsSync(path.join(androidDir, 'local.properties'))) {
  console.error(
    '\n[build-android-apk] android/local.properties is missing. Create it with:\n  sdk.dir=C\\:\\\\Users\\\\<you>\\\\AppData\\\\Local\\\\Android\\\\Sdk\n'
  );
  process.exit(1);
}

const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const task = release ? 'assembleRelease' : 'assembleDebug';
execFileSync(gradlew, [task], { cwd: androidDir, stdio: 'inherit', shell: process.platform === 'win32' });

const apk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', release ? 'release' : 'debug');
console.log(`\n[build-android-apk] Output folder: ${apk}`);
