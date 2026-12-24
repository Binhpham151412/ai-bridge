import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findCodexOfChatGptApp, parseCodexAppFolders } from '../../src/core/providers/executable-discovery.ts';

// The ChatGPT desktop app used to copy codex.exe to %LOCALAPPDATA%\OpenAI\Codex\bin\<hash>\. Since
// November 2026 it runs the one inside its own Store package and leaves that folder as it was: empty on
// a new machine, an old Codex on one that had the app before.

async function inTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'ai-bridge-codex-app-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function exe(file: string, modified: string): Promise<string> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, '', 'utf8');
  await utimes(file, new Date(modified), new Date(modified));
  return file;
}

const inPackage = (folder: string) => path.join(folder, 'app', 'resources', 'codex.exe');
const inLocalAppData = (localAppData: string, hash: string) => path.join(localAppData, 'OpenAI', 'Codex', 'bin', hash, 'codex.exe');

test('new machine: the OpenAI folder is empty, codex.exe is found inside the app package', () =>
  inTempDir(async (dir) => {
    await mkdir(path.join(dir, 'OpenAI'), { recursive: true });
    const app = await exe(inPackage(path.join(dir, 'pkg')), '2026-12-24');
    assert.deepEqual(await findCodexOfChatGptApp(dir, async () => [path.join(dir, 'pkg')]), [app]);
  }));

test('the newest codex.exe comes first, whether the app copied it out or not', () =>
  inTempDir(async (dir) => {
    const older = await exe(inLocalAppData(dir, 'aaa'), '2026-06-01');
    const copied = await exe(inLocalAppData(dir, 'bbb'), '2026-11-10');
    const app = await exe(inPackage(path.join(dir, 'pkg')), '2026-12-24');
    assert.deepEqual(await findCodexOfChatGptApp(dir, async () => [path.join(dir, 'pkg')]), [app, copied, older]);
  }));

test('a registry that cannot be read, or a package folder that is gone, still leaves the copied-out codex.exe', () =>
  inTempDir(async (dir) => {
    const copied = await exe(inLocalAppData(dir, 'bbb'), '2026-11-10');
    assert.deepEqual(await findCodexOfChatGptApp(dir, async () => { throw new Error('reg failed'); }), [copied]);
    assert.deepEqual(await findCodexOfChatGptApp(dir, async () => [path.join(dir, 'uninstalled')]), [copied]);
  }));

test('nothing installed: no candidate', () =>
  inTempDir(async (dir) => {
    assert.deepEqual(await findCodexOfChatGptApp(dir, async () => []), []);
  }));

test('parseCodexAppFolders: only the app itself, from the output of "reg query"', () => {
  const key = 'HKEY_CURRENT_USER\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages';
  const output = [
    '',
    `${key}\\Claude_1.0.0.0_x64__pzs8sxrjxfjjc`,
    '    PackageRootFolder    REG_SZ    C:\\Program Files\\WindowsApps\\Claude_1.0.0.0_x64__pzs8sxrjxfjjc',
    '',
    `${key}\\OpenAI.CodexPrimaryRuntime.v26-1221-1159-0_26.1221.1159.0_x64__3k8sg7r9htsxt`,
    '    PackageRootFolder    REG_SZ    C:\\Program Files\\WindowsApps\\OpenAI.CodexPrimaryRuntime.v26-1221-1159-0_26.1221.1159.0_x64__3k8sg7r9htsxt',
    '',
    `${key}\\OpenAI.Codex_26.1218.6710.0_x64__2p2nqsd0c76g0`,
    '    PackageRootFolder    REG_SZ    C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1218.6710.0_x64__2p2nqsd0c76g0',
    '',
    'End of search: 3 match(es) found.',
  ].join('\r\n');
  assert.deepEqual(parseCodexAppFolders(output), ['C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1218.6710.0_x64__2p2nqsd0c76g0']);
  assert.deepEqual(parseCodexAppFolders(''), []);
});
