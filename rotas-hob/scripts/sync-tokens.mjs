// Copia os tokens gerados em ../replica/design para styles/, para o build não
// depender de arquivos fora desta pasta (deploy com "root directory" = rotas-hob).
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, '..', 'replica', 'design');
mkdirSync(join(root, 'styles'), { recursive: true });
for (const f of ['tokens.css', 'tailwind.preset.cjs']) {
  const from = join(src, f);
  if (existsSync(from)) copyFileSync(from, join(root, 'styles', f));
  else if (!existsSync(join(root, 'styles', f))) throw new Error('token ausente: ' + f);
}
console.log('tokens sincronizados');
