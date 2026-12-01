import fs from 'node:fs';
import path from 'node:path';

export function loadStyles(root = process.cwd()) {
  const dir = path.join(root, 'src', 'styles');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.css')).sort();
  return files.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
}
