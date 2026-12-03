const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const requested = process.argv.slice(2);
const suites = requested.length ? requested : ['solicitacoes-confirmacao', 'solicitacoes-lista', 'recebimentos-importacao', 'menu-lateral-financeiro', 'ui-melhorias', 'melhorias-integradas', 'helpers-revisao-20261203', 'modulos-apresentacao', 'ui-refinements', 'navigation-refinements', 'cloud-dialogs', 'dre-payment-date', 'recebimentos-editar-cliente'];
for (const suite of suites) {
  if (!/^[a-z0-9-]+$/.test(suite)) throw new Error('Nome inválido de suite de navegador');
  const result = spawnSync(process.execPath, ['--require', path.join(__dirname, 'offline-only.cjs'), path.join(root, 'tests/browser', suite + '.cjs')], {
    cwd: root, stdio: 'inherit', timeout: 180000,
    env: { ...process.env, BROWSER_EXECUTABLE_PATH: process.env.BROWSER_EXECUTABLE_PATH || chromium.executablePath() }
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
