// Kopira build (dist/) u koren repoa, koji GitHub Pages služi na veki1.github.io/EdukacijaTrade/.
// Popunjen config.js u korenu se NE prepisuje praznim šablonom.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '../dist');
const root = resolve(here, '../..');
const cfg = resolve(root, 'config.js');
const saved = existsSync(cfg) ? readFileSync(cfg, 'utf8') : null;
const filled = saved && /supabaseUrl:\s*['"`]https?:\/\//.test(saved);

rmSync(resolve(root, 'assets'), { recursive: true, force: true });
cpSync(dist, root, { recursive: true });
if (filled) writeFileSync(cfg, saved);
console.log('Platforma objavljena u koren repoa' + (filled ? ' (zadržan postojeći config.js)' : ''));
