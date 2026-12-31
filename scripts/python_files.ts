// Puts the files of Python for the browser (Pyodide) into public/python/<version>/. "bun run build" and "bun run dev" do this by themselves.
import {existsSync} from 'node:fs';
import {cp, rename, rm} from 'node:fs/promises';
import {version} from '../node_modules/pyodide/package.json';
const at = (p: string) => decodeURIComponent(new URL('../' + p, import.meta.url).pathname), to = at(`public/python/${version}`);
if (!existsSync(to)) {
  await rm(at('public/python'), {recursive: true, force: true});
  for (const f of ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']) await cp(at(`node_modules/pyodide/${f}`), `${to}.part/${f}`);
  await rename(`${to}.part`, to);
}
