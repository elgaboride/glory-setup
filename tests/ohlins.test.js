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

// El sticker se toma como la presión que da 25 % de sag (Firm al máximo); para
// otro sag la presión varía como 25 / sag. Sin feel, BASE usa feel 0 (29 %).
const FIRM = { feel: 4 };

test('presión Öhlins con Firm (25 % de sag, referencia del sticker): 74 kg → 106 / 212; 55 → 77,5 / 197,5; 115 → 167,5 / 242,5', () => {
  assert.deepEqual(camaras(rec({ peso_kg: 74, ...FIRM })), { main: 106, ramp: 212 });
  assert.deepEqual(camaras(rec({ peso_kg: 55, ...FIRM })), { main: 77.5, ramp: 197.5 });
  assert.deepEqual(camaras(rec({ peso_kg: 115, ...FIRM })), { main: 167.5, ramp: 242.5 });
  const r = rec({ peso_kg: 74 }).horquilla.presion;
  assert.deepEqual(r.banda_kg, [70, 80]);
  assert.deepEqual(r.camaras.map((c) => c.banda_psi), [[100, 115], [205, 220]]);
  assert.deepEqual(r.camaras.map((c) => c.nombre), ['Main Chamber', 'Ramp Up Chamber']);
  // Main del sticker sigue 1,5 psi/kg − 5
  for (const kg of [55, 62, 74, 88, 101, 115]) cerca(presionBandas(OH.presion_base, kg).camaras[0].base_psi, 1.5 * kg - 5, 1e-9, `${kg} kg`);
  // en el límite de dos bandas se usa la más pesada
  assert.deepEqual(rec({ peso_kg: 70 }).horquilla.presion.banda_kg, [70, 80]);
  assert.equal(OH.presion_base.sag_referencia_pct, 25);
  assert.equal(OH.presion_base.modelo_presion_por_sag_verificado, false);
});

test('presión Öhlins: fuera de 50-120 kg la referencia se acota y avisa', () => {
  for (const [kg, usado] of [[40, 50], [130, 120]]) {
    const r = rec({ peso_kg: kg });
    assert.ok(r.avisos.some((a) => a.includes('50-120 kg') && a.includes(`${usado} kg`)), r.avisos.join(' | '));
  }
  assert.deepEqual(camaras(rec({ peso_kg: 130 })), camaras(rec({ peso_kg: 120 })));
  assert.ok(!rec({ peso_kg: 74 }).avisos.some((a) => a.includes('50-120 kg')));
});

test('presión para lograr el sag: crece con el peso, baja hacia Soft y puede salir de la banda con aviso', () => {
  for (let feel = -4; feel <= 4; feel++) {
    let previa = { main: 0, ramp: 0 };
    for (let kg = 50; kg <= 120; kg += 2.5) {
      const c = camaras(rec({ peso_kg: kg, feel }));
      assert.ok(c.main >= previa.main && c.ramp >= previa.ramp, `feel ${feel}, ${kg} kg`);
      previa = c;
    }
  }
  for (let feel = -4; feel < 4; feel++) {
    const a = camaras(rec({ peso_kg: 85, feel }));
    const b = camaras(rec({ peso_kg: 85, feel: feel + 1 }));
    assert.ok(a.main < b.main && a.ramp < b.ramp, `feel ${feel} vs ${feel + 1}`);
  }
  // corrección tras la prueba real: a 85 kg, Firm al máximo queda bajo 126 / 226 y Soft aún más bajo
  const firme = camaras(rec({ peso_kg: 85, feel: 4 }));
  const blando = camaras(rec({ peso_kg: 85, feel: -4 }));
  assert.ok(firme.main < 126 && firme.ramp < 226, JSON.stringify(firme));
  assert.ok(blando.main < firme.main && blando.ramp < firme.ramp);
  assert.deepEqual(firme, { main: 122.5, ramp: 222.5 });
  assert.deepEqual(blando, { main: 93, ramp: 168.5 });
  // fuera de la banda se permite y se marca, sin bloquear
  const neutro = rec({ peso_kg: 74 });
  assert.deepEqual(camaras(neutro), { main: 91.5, ramp: 183 });
  assert.ok(neutro.horquilla.presion.camaras.every((c) => c.fuera_banda));
  assert.match(neutro.horquilla.presion.porque, /fuera de la banda base del sticker/);
  assert.ok(rec({ peso_kg: 74, ...FIRM }).horquilla.presion.camaras.every((c) => !c.fuera_banda));
  assert.equal(neutro.horquilla.presion.provisoria, true);
});

test('sag objetivo según Suspension feel: 25 % en Firm a 33 % en Soft, nunca fuera de ese rango', () => {
  const sag = (feel) => rec({ feel }).horquilla.sag_objetivo;
  assert.equal(sag(4).ideal, 25);
  assert.equal(sag(0).ideal, 29);
  assert.equal(sag(-4).ideal, 33);
  assert.equal(sag(2).ideal, 27);
  assert.equal(sag(-1).ideal, 30);
  cerca(sag(0).mm, 58, 1e-9);
  assert.equal(sag(0).segun_feel, true);
  for (let feel = -4; feel <= 4; feel++) assert.ok(sag(feel).ideal >= 25 && sag(feel).ideal <= 33);
  assert.ok(rec().sin_verificar.horquilla.includes('sag según feel'));
});

test('sag medido: corrige la Main Chamber en proporción, sin bloquear fuera de la banda', () => {
  // feel 0 → objetivo 29 %; 27 % medido con 106 psi → 106 × 27/29 = 98,7
  assert.equal(camaras(rec({ sag_adelante: { valor: 27, unidad: '%' }, presion_horquilla_actual: 106 })).main, 98.5);
  // 33 % medido → 120,6 psi: sobre la banda (100-115), se permite y se marca
  const r = rec({ sag_adelante: { valor: 33, unidad: '%' }, presion_horquilla_actual: 106 });
  const main = r.horquilla.presion.camaras[0];
  assert.equal(main.psi, 120.5);
  assert.equal(main.fuera_banda, true);
  // la Ramp Up sigue el modelo
  assert.equal(camaras(r).ramp, 183);
  // la bitácora recibe el sag medido
  assert.equal(r.medidas_usuario.sag_adelante_pct, 33);
  assert.equal(r.medidas_usuario.presion_horquilla_psi, 106);
});

test('la bitácora afina el modelo: la pendiente aprendida reemplaza a la proporción en la Main', () => {
  const cal = { componentes: { ohlins_dh38_m1: { efecto_mult: {}, bias: {}, presion_mult: 1, psi_por_punto_sag: 3 } } };
  // 106 − 3 × (29 − 25) = 94
  assert.equal(camaras(rec({}, { calibracion: cal })).main, 94);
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
  assert.deepEqual(presiones.map((p) => p.psi), [91.5, 183]);
});
