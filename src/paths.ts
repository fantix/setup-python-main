import * as path from 'path';
import {Arch} from './inputs.js';

// The install folder: <tool cache>/cpython-main/<arch>, with -freethreaded
// added for a free-threaded build. It holds no version and no commit, so it
// is known before the build and stays the same from one commit to the next.
export function installDir(arch: Arch, freethreaded: boolean): string {
  const toolCache = process.env.RUNNER_TOOL_CACHE;
  if (!toolCache) {
    throw new Error('RUNNER_TOOL_CACHE is not set. Is this a GitHub runner?');
  }
  const name = freethreaded ? `${arch}-freethreaded` : arch;
  return path.join(toolCache, 'cpython-main', name);
}

// Where the build puts the python executable inside the install folder.
export function pythonPath(
  dir: string,
  platform: string = process.platform
): string {
  return platform === 'win32'
    ? path.join(dir, 'python.exe')
    : path.join(dir, 'bin', 'python');
}
