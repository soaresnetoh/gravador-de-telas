// Sobe a versão do Leitor em Voz (semver), registra as novidades no CHANGELOG.md e refaz o build.
//
//   npm run versao -- patch "Corrige X"                 1.1.0 → 1.1.1
//   npm run versao -- minor "Novo recurso Y" "Outro"     1.1.0 → 1.2.0
//   npm run versao -- major "Mudança grande"             1.1.0 → 2.0.0
//   npm run versao                                       só mostra a versão atual
//
// Depois: commit + ./publicar.sh na raiz do gravador. As extensões instaladas veem a versão nova
// pelo versao.json publicado no site e mostram o aviso de atualização.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const arqPkg = join(ROOT, 'package.json');
const arqLog = join(ROOT, 'CHANGELOG.md');
const pkg = JSON.parse(readFileSync(arqPkg, 'utf8'));
const [tipo, ...notas] = process.argv.slice(2);

if (!tipo) {
  console.log(`Versão atual do Leitor em Voz: ${pkg.version}`);
  console.log('Uso: npm run versao -- patch|minor|major "novidade 1" ["novidade 2" ...]');
  process.exit(0);
}
if (!['patch', 'minor', 'major'].includes(tipo)) {
  console.error(`Tipo inválido: "${tipo}". Use patch (correção), minor (recurso novo) ou major (mudança grande).`);
  process.exit(1);
}
if (!notas.length) {
  console.error('Descreva o que mudou, por exemplo: npm run versao -- patch "Corrige a leitura de PDFs grandes"');
  process.exit(1);
}

const [ma, mi, pa] = pkg.version.split('.').map(Number);
const nova = tipo === 'major' ? `${ma + 1}.0.0` : tipo === 'minor' ? `${ma}.${mi + 1}.0` : `${ma}.${mi}.${pa + 1}`;
const hoje = new Date().toISOString().slice(0, 10);

// CHANGELOG: nova seção logo acima da primeira "## "
const log = readFileSync(arqLog, 'utf8');
if (log.includes(`\n## ${nova} `)) { console.error(`O CHANGELOG já tem a versão ${nova}.`); process.exit(1); }
const secao = `## ${nova} — ${hoje}\n\n${notas.map((n) => `- ${n}`).join('\n')}\n\n`;
const i = log.indexOf('\n## ');
writeFileSync(arqLog, i < 0 ? `${log.trimEnd()}\n\n${secao}` : log.slice(0, i + 1) + secao + log.slice(i + 1));

pkg.version = nova;
writeFileSync(arqPkg, JSON.stringify(pkg, null, 2) + '\n');
console.log(`✅ ${tipo}: ${nova} (CHANGELOG.md e package.json atualizados)`);

execFileSync(process.execPath, [join(ROOT, 'build.mjs'), '--no-zip'], { stdio: 'inherit' });
console.log('\nPróximos passos:');
console.log(`  git add -A && git commit -m "Leitor em Voz ${nova}"`);
console.log('  ./publicar.sh            (na raiz do gravador — publica no site; as extensões passam a ver a versão nova)');
console.log('  ./assinar-firefox.sh     (opcional — gera o .xpi assinado desta versão para o Firefox)');
