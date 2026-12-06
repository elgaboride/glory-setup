// Prueba en navegador (requiere Playwright): la app bajo /glory-setup/, flip
// chips actuales, uso sin conexión y actualización del service worker sin
// pantalla en blanco. Uso: npm run test:e2e
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const REPO = fileURLToPath(new URL('../..', import.meta.url));
const TIPOS = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

// Copia de trabajo servida bajo /glory-setup/ (queda en la carpeta temporal del sistema).
const raiz = await mkdtemp(join(tmpdir(), 'glory-e2e-'));
const sitio = join(raiz, 'glory-setup');
for (const f of ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'version.js', 'js', 'data', 'icons']) {
  await cp(join(REPO, f), join(sitio, f), { recursive: true });
}
const servidor = createServer(async (req, res) => {
  try {
    let ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (ruta.endsWith('/')) ruta += 'index.html';
    const datos = await readFile(join(raiz, ruta));
    res.writeHead(200, { 'Content-Type': TIPOS[extname(ruta)] ?? 'application/octet-stream' });
    res.end(datos);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => servidor.listen(0, ok));
const URL_APP = `http://localhost:${servidor.address().port}/glory-setup/`;

const navegador = await chromium.launch();
const errores = [];
try {
  const ctx = await navegador.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errores.push(e.message));
  const lista = () => p.waitForSelector('#btn-guardar', { timeout: 10000 });
  const pie = () => p.textContent('#pie');

  // Carga bajo el subdirectorio, simulando datos guardados de versiones anteriores
  // (horquilla retirada e id antiguo del DHX2).
  await p.addInitScript(() => {
    if (sessionStorage.getItem('sembrado')) return;
    sessionStorage.setItem('sembrado', '1');
    localStorage.setItem('glory-setup:seleccion', JSON.stringify({ horquilla: 'boxxer_ultimate_c2', amortiguador: 'dhx2_factory' }));
    localStorage.setItem('glory-setup:inputs', JSON.stringify({ peso_kg: 74, feel: 0, grip: 'Medium', tipo: 'Mixed', saltos: false }));
  });
  await p.goto(URL_APP);
  await lista();
  const version1 = (await readFile(join(sitio, 'version.js'), 'utf8')).match(/GLORY_VERSION = '([^']+)'/)[1];
  assert.ok((await pie()).includes(`v${version1}`), 'la versión no está en el pie');
  assert.equal(await p.textContent('#montado'), 'Öhlins DH38 m.1 · DHX2 2024 475');

  // Pestañas: Setup, Bitácora, Técnica, Mi bici (sin Comparar)
  assert.deepEqual(await p.$$eval('.tabs button', (b) => b.map((x) => x.lastChild.textContent.trim())), ['Setup', 'Bitácora', 'Técnica', 'Mi bici']);

  // Setup: presión de las dos cámaras arriba, sin flip chips ni "Ver el cálculo", y en este orden
  const presion = async () => (await p.textContent('#presion-activa')).replace(/\s+/g, ' ');
  assert.match(await presion(), /Main Chamber 91,5 psi banda base 100-115 psi fuera de la banda base del sticker Ramp Up Chamber 183 psi banda base 205-220 psi fuera de la banda base del sticker Sag objetivo 29 %/);
  const textoResultado = () => p.textContent('#resultado');
  assert.doesNotMatch(await textoResultado(), /Flip chips|Ver el cálculo|Geometría/);
  assert.equal(await p.$('#resultado .chip'), null);
  const titulos = await p.$$eval('#resultado h2, #resultado .sobre, #resultado #btn-guardar', (els) => els.map((e) => e.textContent.trim()));
  const pos = (t) => titulos.findIndex((x) => x.startsWith(t));
  const orden = ['Presión de la horquilla', 'Horquilla', 'Amortiguador', 'Balance', 'Neumáticos', 'Guardar salida'].map(pos);
  assert.ok(orden.every((x, i) => x >= 0 && (i === 0 || x > orden[i - 1])), `orden: ${titulos.join(' | ')}`);
  // Clicks Öhlins: LSC, HSC y rebote, sin la palabra "Base"
  const horquilla = await p.$$eval('#resultado .tarjeta', (ts) => ts.find((t) => t.querySelector('h2')?.textContent.startsWith('Horquilla')).textContent);
  assert.match(horquilla, /LSC[\s\S]*HSC[\s\S]*Rebote/);
  assert.doesNotMatch(horquilla, /\bBase\b/);
  // Firm al máximo: 25 % de sag = presiones del sticker, dentro de la banda
  await p.click('[data-slider="feel"][data-valor="4"]');
  assert.match(await presion(), /Main Chamber 106 psi banda base 100-115 psi Ramp Up Chamber 212 psi.*Sag objetivo 25 %/);
  assert.doesNotMatch(await presion(), /fuera de la banda/);
  await p.click('[data-slider="feel"][data-valor="0"]');

  // Mi bici: flip chips actuales arriba, horquilla como etiqueta fija, offset 50, ficha editable
  await p.click('[data-tab=bici]');
  assert.equal(await p.$('.opcion[data-tipo=horquilla]'), null, 'con una sola horquilla no hay selector');
  assert.match(await p.textContent('.etiqueta-fija'), /Öhlins DH38 m\.1/);
  assert.deepEqual(await p.$$eval('[data-offset]', (b) => b.map((x) => x.textContent)), ['46 mm', '50 mm', '54 mm', '58 mm']);
  assert.equal(await p.textContent('[data-offset].activo'), '50 mm');
  assert.equal(await p.inputValue('#ficha-manillar'), 'OneUp carbono, rise 38 mm, ancho cortado a 770 mm');
  assert.equal(await p.inputValue('#ficha-frenos'), 'Maven Ultimate B1, rotores HS2 de 220 mm');
  assert.equal(await p.inputValue('#ficha-potencia'), '');
  await p.fill('#ficha-potencia', '35 mm');
  await p.click('[data-chip=maestro][data-valor=Low]');
  await p.click('[data-chip=dropout][data-valor=Long]');
  assert.equal(await p.inputValue('#ficha-potencia'), '35 mm', 'la ficha persiste al redibujar');

  // Técnica: geometría con offset 50 / A2C 608, flip chips actual → recomendado y el cálculo
  await p.click('[data-tab=tecnica]');
  const tecnica = (await p.textContent('#vista')).replace(/\s+/g, ' ');
  assert.match(tecnica, /offset 50 mm · A2C 608 mm/);
  assert.match(tecnica, /A2C por confirmar/);
  assert.match(tecnica, /Ver el cálculo/);
  const cambios = () => p.$$eval('.chip .cambio', (els) => els.map((e) => e.textContent));
  const c = await cambios();
  assert.match(c[0], /Low → Mid: reach \+3,7 mm · trail −2,7 mm/);
  assert.ok(c[1].startsWith('Sin cambios'));
  assert.match(c[2], /Long → Short/);

  // Guardar en la bitácora desde Setup: setup completo con las dos presiones
  await p.click('[data-tab=setup]');
  await lista();
  await p.click('#btn-guardar');
  await p.fill('input[name=pista]', 'Pista de prueba');
  await p.click('#form-bitacora button[type=submit]');
  const reg = await p.evaluate(() => JSON.parse(localStorage.getItem('glory-setup:bitacora'))[0]);
  assert.equal(reg.horquilla, 'ohlins_dh38_m1');
  assert.equal(reg.amortiguador, 'dhx2_factory_2024');
  assert.deepEqual(reg.setup.horquilla.presiones.map((x) => [x.nombre, x.psi]), [['Main Chamber', 91.5], ['Ramp Up Chamber', 183]]);
  assert.deepEqual(reg.setup.chips_actuales, { maestro: 'Low', direccion: 'Mid', dropout: 'Long' });
  assert.deepEqual(reg.setup.chips, { maestro: 'Mid', direccion: 'Mid', dropout: 'Short' });
  assert.equal(reg.setup.amortiguador.resorte_lb, 475);
  assert.equal(reg.setup.horquilla.clicks.length, 3);
  await p.click('[data-tab=bitacora]');
  assert.match((await p.textContent('#vista')).replace(/\s+/g, ' '), /Main 91,5 \/ Ramp Up 183 psi/);

  // "Apliqué la recomendación" en Técnica actualiza la posición de Mi bici
  await p.click('[data-tab=tecnica]');
  await p.click('#btn-aplique');
  assert.ok((await cambios()).every((t) => t.startsWith('Sin cambios')));
  assert.deepEqual(
    await p.evaluate(() => JSON.parse(localStorage.getItem('glory-setup:chips'))),
    { maestro: 'Mid', direccion: 'Mid', dropout: 'Short' },
  );

  // Resorte instalado y amortiguadores: el catálogo de shocks no cambia
  await p.click('[data-tab=bici]');
  assert.equal(await p.inputValue('#resorte-instalado'), '475');
  await p.selectOption('#resorte-instalado', '450');
  assert.equal(await p.textContent('#montado'), 'Öhlins DH38 m.1 · DHX2 2024 450');
  await p.click('.opcion[data-id=vivid_coil_ultimate_dh_2027]');
  await p.click('#si-cambiar');
  assert.deepEqual(await p.$$eval('#resorte-instalado option', (o) => o.map((x) => Number(x.value))), [250, 300, 350, 400, 450, 500, 550, 600, 650]);
  await p.click('.opcion[data-id=dhx2_factory_2024]');
  await p.click('#si-cambiar');
  await p.click('[data-tab=setup]');
  await lista();
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'desborde horizontal');

  // Sin conexión después de la primera carga
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await ctx.setOffline(true);
  await p.reload();
  await lista();
  assert.ok((await pie()).includes(`v${version1}`));
  await ctx.setOffline(false);

  // Publico una versión nueva: aparece el aviso, y al tocarlo la app recarga con contenido
  assert.equal(await p.isHidden('#aviso-version'), true);
  await writeFile(join(sitio, 'version.js'), "self.GLORY_VERSION = '99.0.0';\nself.GLORY_FECHA = 'prueba';\n");
  await p.reload();
  await lista(); // la versión vieja sigue funcionando mientras tanto
  assert.ok((await pie()).includes(`v${version1}`));
  await p.waitForSelector('#aviso-version:not([hidden])', { timeout: 10000 });
  assert.match(await p.textContent('#aviso-version'), /Hay una versión nueva, toca para actualizar/);
  await Promise.all([p.waitForEvent('load'), p.click('#aviso-version')]);
  await lista();
  assert.ok((await pie()).includes('v99.0.0'), `pie tras actualizar: ${await pie()}`);
  assert.ok((await p.$$('section.tarjeta')).length >= 5, 'la app quedó en blanco tras actualizar');
  assert.equal(await p.isHidden('#aviso-version'), true);
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('glory-setup:bitacora')).length), 1);
  // y la versión nueva también queda disponible sin conexión
  await ctx.setOffline(true);
  await p.reload();
  await lista();
  assert.ok((await pie()).includes('v99.0.0'));

  assert.deepEqual(errores, []);
  console.log('e2e OK: pestañas, Öhlins, Técnica, Mi bici, bitácora, offline y actualización del service worker');
} finally {
  await navegador.close();
  servidor.close();
}
