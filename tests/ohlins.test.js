// Lote 4: catálogo con la Öhlins DH38 m.1 como única horquilla, presión de dos
// cámaras por bandas del sticker, clicks sin base de fábrica, geometría con
// offset 50 / A2C 608 y reorganización de pestañas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { recomendar, presionBandas } from '../js/engine/motor.js';
import { geometriaResultante, trailConOffset, radioEfectivo } from '../js/engine/geometria.js';

const leer = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const texto = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const bike = leer('bike.json');
const components = leer('components.json');
const rules = leer('rules.json');
const OH = components.horquillas.ohlins_dh38_m1;

const BASE = { peso_kg: 74, feel: 0, grip: 'Medium', tipo: 'Mixed', saltos: false };
const rec = (inputs = {}, extra = {}) => recomendar({ bike, components, rules, seleccion: {}, inputs: { ...BASE, ...inputs }, ...extra });
const camaras = (r) => Object.fromEntries(r.horquilla.presion.camaras.map((c) => [c.id, c.psi]));
const aj = (lista, tipo) => lista.find((a) => a.tipo === tipo);
const cerca = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} esperado ${b} ± ${tol}, obtenido ${a}`);

test('catálogo: solo la Öhlins, preseleccionada; los amortiguadores no cambian', () => {
  assert.deepEqual(Object.keys(components.horquillas), ['ohlins_dh38_m1']);
  assert.equal(components.seleccion_por_defecto.horquilla, 'ohlins_dh38_m1');
  assert.deepEqual(Object.keys(components.amortiguadores), ['dhx2_factory_2024', 'dhx2_factory_2027', 'vivid_coil_ultimate_dh_2027']);
  assert.equal(rec().montado, 'Öhlins DH38 m.1 · DHX2 2024 475');
  assert.equal(rec().horquilla.id, 'ohlins_dh38_m1');
  // (una selección guardada con una horquilla retirada vuelve a la Öhlins en la app: lo cubre la prueba en navegador)
});

test('Öhlins: datos de la ficha', () => {
  assert.deepEqual(OH.offsets_disponibles, [46, 50, 54, 58]);
  assert.equal(OH.offset_mm, 50);
  assert.equal(OH.a2c_mm, 608);
  assert.equal(OH.a2c_verificado, false);
  assert.equal(OH.part_no, 'FDMTB 3820 2110');
  assert.deepEqual(OH.ajustadores.map((a) => [a.tipo, a.clicks_totales]), [['LSC', 16], ['HSC', 3], ['REBOTE_UNICO', 16]]);
  for (const a of OH.ajustadores) assert.equal(a.base_desde_cerrado, null, 'no hay clicks base de fábrica');
  assert.equal(OH.presion_base.verificado, true);
  assert.equal(OH.confianza, 'oficial');
});

test('presión Öhlins: 74 kg → Main 106 y Ramp Up 212; 55 → 77,5 / 197,5; 115 → 167,5 / 242,5', () => {
  assert.deepEqual(camaras(rec({ peso_kg: 74 })), { main: 106, ramp: 212 });
  assert.deepEqual(camaras(rec({ peso_kg: 55 })), { main: 77.5, ramp: 197.5 });
  assert.deepEqual(camaras(rec({ peso_kg: 115 })), { main: 167.5, ramp: 242.5 });
  const r = rec({ peso_kg: 74 }).horquilla.presion;
  assert.deepEqual(r.banda_kg, [70, 80]);
  assert.deepEqual(r.camaras.map((c) => c.banda_psi), [[100, 115], [205, 220]]);
  assert.deepEqual(r.camaras.map((c) => c.nombre), ['Main Chamber', 'Ramp Up Chamber']);
  // Main sigue 1,5 psi/kg − 5 dentro del sticker
  for (const kg of [55, 62, 74, 88, 101, 115]) cerca(presionBandas(OH.presion_base, kg).camaras[0].base_psi, 1.5 * kg - 5, 1e-9, `${kg} kg`);
  // en el límite de dos bandas se usa la más pesada
  assert.deepEqual(rec({ peso_kg: 70 }).horquilla.presion.banda_kg, [70, 80]);
});

test('presión Öhlins: fuera de 50-120 kg se acota y avisa', () => {
  for (const [kg, usado] of [[40, 50], [130, 120]]) {
    const r = rec({ peso_kg: kg });
    assert.ok(r.avisos.some((a) => a.includes('50-120 kg') && a.includes(`${usado} kg`)), r.avisos.join(' | '));
    for (const c of r.horquilla.presion.camaras) assert.ok(c.psi >= c.banda_psi[0] && c.psi <= c.banda_psi[1]);
  }
  assert.deepEqual(camaras(rec({ peso_kg: 130 })), camaras(rec({ peso_kg: 120 })));
  assert.ok(!rec({ peso_kg: 74 }).avisos.some((a) => a.includes('50-120 kg')));
});

test('presión crece con el peso y el feel la mueve dentro de la banda', () => {
  let previa = { main: 0, ramp: 0 };
  for (let kg = 50; kg <= 120; kg += 2.5) {
    const c = camaras(rec({ peso_kg: kg }));
    assert.ok(c.main >= previa.main && c.ramp >= previa.ramp, `${kg} kg`);
    previa = c;
  }
  // Firm extremo → borde alto de la banda; Soft extremo → borde bajo
  assert.deepEqual(camaras(rec({ feel: 4 })), { main: 115, ramp: 220 });
  assert.deepEqual(camaras(rec({ feel: -4 })), { main: 100, ramp: 205 });
  const f2 = camaras(rec({ feel: 2 }));
  assert.ok(f2.main > 106 && f2.main < 115);
  for (let feel = -4; feel <= 4; feel++) {
    for (const kg of [52, 74, 99, 118]) {
      for (const c of rec({ feel, peso_kg: kg }).horquilla.presion.camaras) {
        assert.ok(c.psi >= c.banda_psi[0] && c.psi <= c.banda_psi[1], `feel ${feel}, ${kg} kg, ${c.nombre}`);
      }
    }
  }
});

test('sag objetivo de la horquilla según Suspension feel: Firm 20 %, neutro 25 %, Soft 30 %', () => {
  const sag = (feel) => rec({ feel }).horquilla.sag_objetivo;
  assert.equal(sag(4).ideal, 20);
  assert.equal(sag(0).ideal, 25);
  assert.equal(sag(-4).ideal, 30);
  assert.equal(sag(2).ideal, 22.5);
  assert.equal(sag(-1).ideal, 26.25);
  assert.equal(sag(0).mm, 50);
  assert.equal(sag(0).segun_feel, true);
  assert.ok(rec().sin_verificar.horquilla.includes('sag según feel'));
});

test('sag medido: corrige la Main Chamber y, si sale de la banda, usa el límite y avisa', () => {
  // 27 % medido con 106 psi y objetivo 25 % → 106 × 27/25 = 114,5 (dentro de 100-115)
  assert.equal(camaras(rec({ sag_adelante: { valor: 27, unidad: '%' }, presion_horquilla_actual: 106 })).main, 114.5);
  // 30 % → 127 psi: fuera de la banda → 115 y aviso
  const r = rec({ sag_adelante: { valor: 30, unidad: '%' }, presion_horquilla_actual: 106 });
  assert.equal(camaras(r).main, 115);
  assert.ok(r.avisos.some((a) => a.includes('banda del sticker')));
  // la Ramp Up no cambia con el sag
  assert.equal(camaras(r).ramp, 212);
  // la bitácora recibe el sag medido
  assert.equal(r.medidas_usuario.sag_adelante_pct, 30);
  assert.equal(r.medidas_usuario.presion_horquilla_psi, 106);
});

test('clicks Öhlins: punto neutro a mitad del rango, sin "base" y siempre dentro de 0…3 / 0…16 / 0…16', () => {
  const r = rec();
  assert.equal(aj(r.horquilla.ajustadores, 'LSC').click, 8);
  assert.ok([1, 2].includes(aj(r.horquilla.ajustadores, 'HSC').click));
  for (const a of r.horquilla.ajustadores) {
    assert.equal(a.punto_neutro, true);
    assert.equal(a.base_provisoria, false);
    assert.doesNotMatch(a.porque, /\bBase\b|base_desde_cerrado/);
    assert.match(a.porque, /Punto neutro/);
  }
  assert.ok(!r.sin_verificar.horquilla.some((x) => ['LSC', 'HSC', 'Rebote'].includes(x)), 'no hay avisos de base sin verificar');
  assert.ok(r.sin_verificar.horquilla.includes('efecto por click'), 'efecto por click marcado provisorio');
  const max = { LSC: 16, HSC: 3, REBOTE_UNICO: 16 };
  for (let feel = -4; feel <= 4; feel++) {
    for (const grip of ['Low', 'Medium', 'High']) {
      for (const tipo of ['Tech', 'Mixed', 'Flow']) {
        for (const saltos of [false, true]) {
          for (const peso_kg of [45, 74, 125]) {
            for (const a of rec({ feel, grip, tipo, saltos, peso_kg }).horquilla.ajustadores) {
              assert.ok(Number.isInteger(a.click) && a.click >= 0 && a.click <= max[a.tipo], `${a.tipo}=${a.click}`);
            }
          }
        }
      }
    }
  }
});

test('clicks Öhlins: Firm cierra y Soft abre; más presión → rebote más cerrado; HSR ignorado', () => {
  const lsc = (feel) => aj(rec({ feel }).horquilla.ajustadores, 'LSC').click;
  assert.ok(lsc(4) < lsc(0) && lsc(0) < lsc(-4));
  const rebote = (peso_kg, feel = 0) => aj(rec({ peso_kg, feel }).horquilla.ajustadores, 'REBOTE_UNICO').click;
  assert.ok(rebote(110) < rebote(60), 'más peso y presión → menos clicks desde cerrado');
  assert.ok(rebote(74, 4) <= rebote(74, -4), 'feel firme (más psi, menos sag) → rebote igual o más cerrado');
  const saltos = aj(rec({ saltos: true }).horquilla.ajustadores, 'REBOTE_UNICO');
  assert.equal(saltos.hsr_ignorado, true);
  assert.ok(!rec().horquilla.ajustadores.some((a) => a.tipo === 'HSR' || a.tipo === 'LSR'));
  assert.equal(rec().horquilla.tokens, null, 'sin tokens: la Öhlins usa la Ramp Up Chamber');
});

test('geometría con offset 50 y A2C 608: distinta de la base 52 / 601,9 y coherente con la fórmula del trail', () => {
  const g = rec().geometria;
  assert.equal(g.offset_mm, 50);
  assert.equal(g.medidas.a2c.a2c_mm, 608);
  const t = bike.geometria.maestro.Mid;
  const th = (t.angulo_direccion * Math.PI) / 180;
  const R = radioEfectivo(t.trail_mm, t.angulo_direccion, 52);
  cerca(g.medidas.trail_mm, (R * Math.cos(th) - 50) / Math.sin(th), 1e-9, 'trail');
  cerca(g.medidas.trail_mm, trailConOffset(bike, 'Mid', 50), 1e-12);
  assert.ok(g.medidas.trail_mm > t.trail_mm, 'menos offset → más trail');
  cerca(g.medidas.distancia_ejes_mm - t.distancia_ejes_mm, -2 * Math.sin(th), 1e-9, 'entre ejes');
  const dh = 6.1 * Math.sin(th);
  cerca(g.medidas.angulo_direccion, t.angulo_direccion - ((dh / t.distancia_ejes_mm) * 180) / Math.PI, 1e-9);
  cerca(g.medidas.stack_mm, t.stack_mm + dh, 1e-9);
  assert.ok(g.medidas.caida_pedalier_mm < t.caida_pedalier_mm);
  const base = geometriaResultante(bike, { maestro: 'Mid', direccion: 'Mid' }, 52, 601.9);
  for (const k of ['angulo_direccion', 'trail_mm', 'stack_mm', 'reach_mm', 'distancia_ejes_mm', 'caida_pedalier_mm']) {
    assert.notEqual(g.medidas[k], base[k], k);
  }
  // otro offset de la Öhlins cambia el trail
  assert.ok(rec({}, { offsetUsuario: 46 }).geometria.medidas.trail_mm > rec({}, { offsetUsuario: 58 }).geometria.medidas.trail_mm);
  assert.equal(rec({}, { offsetUsuario: 52 }).geometria.offset_mm, 50, '52 no existe en la Öhlins: queda el de serie');
});

test('manillar de 770 mm', () => {
  assert.equal(bike.fijos.manubrio_mm, 770);
  assert.ok(!/\b800\b/.test(texto('js/app.js')));
});

test('pestañas: Setup sin flip chips ni "Ver el cálculo"; Técnica con ambos; no existe Comparar', () => {
  const app = texto('js/app.js');
  const html = texto('index.html');
  const cuerpo = (nombre) => {
    const i = app.indexOf(`function ${nombre}(`);
    assert.ok(i >= 0, `falta ${nombre}`);
    const j = app.indexOf('\nfunction ', i + 10);
    return app.slice(i, j);
  };
  for (const fn of ['vistaSetup', 'pintarResultado', 'eventosSetup']) {
    const c = cuerpo(fn);
    assert.doesNotMatch(c, /filaChip|Ver el cálculo|Flip chips|btn-aplique|tabla-geo/, fn);
  }
  const tec = cuerpo('vistaTecnica');
  assert.match(tec, /filaChip\('Maestro'/);
  assert.match(tec, /Ver el cálculo/);
  assert.match(tec, /Geometría resultante/);
  assert.doesNotMatch(app, /comparar|Comparar/);
  assert.doesNotMatch(html, /comparar|Comparar/);
  assert.deepEqual([...html.matchAll(/data-tab="([^"]+)"/g)].map((m) => m[1]), ['setup', 'bitacora', 'tecnica', 'bici']);
  // orden de Setup: presión de horquilla → horquilla → amortiguador → balance → neumáticos → guardar
  const pr = cuerpo('pintarResultado');
  const orden = ['tarjetaPresion(', '<h2>Horquilla', '<h2>Amortiguador', 'Balance adelante', '<h2>Neumáticos', 'btn-guardar'].map((t) => pr.indexOf(t));
  assert.ok(orden.every((x) => x >= 0), orden.join());
  assert.deepEqual([...orden].sort((a, b) => a - b), orden);
});

test('bitácora: guarda el setup completo, con las dos presiones de la horquilla', () => {
  const app = texto('js/app.js');
  assert.match(app, /presiones: \(r\.horquilla\.presion\?\.camaras \?\? \[\]\)\.map/);
  assert.match(app, /medidas: \{ \.\.\.r\.medidas_usuario \}/);
  const r = rec();
  const presiones = r.horquilla.presion.camaras.map((c) => ({ id: c.id, nombre: c.nombre, psi: c.psi, banda_psi: c.banda_psi }));
  assert.deepEqual(presiones.map((p) => p.psi), [106, 212]);
});
