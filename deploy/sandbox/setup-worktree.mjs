import { execFileSync } from 'node:child_process';
import { hostname } from 'node:os';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'linux' || hostname() !== 'srv2261658') {
  console.log('Setup remoto: escolha CredMais Sandbox (VPS). Nenhum serviço local iniciado.');
} else {
  execFileSync('bash', [fileURLToPath(new URL('./setup-worktree.sh', import.meta.url))], { stdio: 'inherit' });
}
