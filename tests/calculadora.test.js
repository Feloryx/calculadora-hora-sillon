// node --test tests/   Ejecuta el script real de la calculadora con un DOM mínimo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(process.env.CALC_HTML || path.join(__dirname, '..', 'calculadora-web', 'index.html'), 'utf8');
const script = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));

function abrir(store = new Map()) {
  const els = new Map();
  const make = (id) => ({
    id, value: '', textContent: '', innerHTML: '', style: { setProperty() {} }, dataset: {}, validity: { badInput: false }, attrs: {},
    options: [{ dataset: { sym: 'S/' } }], selectedIndex: 0,
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute(k, v) { this.attrs[k] = String(v); }, removeAttribute(k) { delete this.attrs[k]; },
    appendChild() {}, querySelector: () => null, scrollIntoView() {},
  });
  const $ = (id) => { if (!els.has(id)) els.set(id, make(id)); return els.get(id); };
  for (const m of html.matchAll(/<input[^>]*id="([\w-]+)"[^>]*>/g)) {
    const v = /value="([^"]*)"/.exec(m[0]); $(m[1]).value = v ? v[1] : '';
  }
  $('pais').value = 'pe'; $('moneda').value = 'PEN'; $('perfil').value = 'std';
  const radios = ['auto', 'manual'].map((v) => { const r = make('r'); r.value = v; return r; });
  const msg = make('msg');
  const document = {
    getElementById: $, activeElement: null, createElement: () => make('x'),
    querySelectorAll: (s) => s === '.hora-inp' ? [$('hora'), $('hora3')] : s === '.hora-msg' ? [msg] : s === 'input[name="modo"]' ? radios : [],
  };
  const ctx = vm.createContext({
    document, window: { scrollTo() {}, dataLayer: [] }, gtag() {}, console,
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
  });
  vm.runInContext(script + '\n;globalThis.St = St; globalThis.TX = TX;', ctx);
  const escribir = (id, v) => { const el = $(id); el.value = v; ctx.onOwn(el); };
  const elegir = (k) => ctx.selT(k, null);
  const precio = () => Number(/price-big">S\/ ([\d,.]+)/.exec($('rcontent').innerHTML)[1].replace(/,/g, ''));
  const texto = () => $('rcontent').innerHTML;
  const boton = (k, v) => ({ dataset: { [k]: v }, classList: { add() {} } });
  return { ctx, $, msg, store, radios, escribir, elegir, precio, texto, boton, St: ctx.St };
}
const conCostos = (c) => { c.$('ca').value = '2800'; c.$('cp').value = '3200'; c.ctx.calcCosts(); };
const cerca = (a, b, m) => assert.ok(Math.abs(a - b) < 0.01, `${m || ''} ${a} != ${b}`);
const esperado = (costo, mg = 45, pos = 2, igv = 18) => costo / (1 - mg / 100 - (pos / 100) * (1 + igv / 100)) * (1 + igv / 100);
const ponerPos = (c, v) => { c.$('pos').value = v; c.ctx.calcT(); };

test('1. costo hora automático: costos fijos ÷ (horas × 4.33 × ocupación)', () => {
  const c = abrir(); conCostos(c);
  cerca(c.St.costoHora, 6000 / (30 * 4.33 * 0.75));
  assert.strictEqual(c.St.modo, 'auto');
});

test('2. costo hora manual, actualiza todo y cambiar de modo no pierde datos', () => {
  const c = abrir(); conCostos(c); const auto = c.St.costoHora; c.elegir('profilaxis');
  c.escribir('hora', '60');
  assert.strictEqual(c.St.modo, 'manual');
  assert.strictEqual(c.radios[1].checked, true);
  cerca(c.precio(), esperado(45 + 30.24));
  c.ctx.setModo('auto'); cerca(c.St.costoHora, auto);
  c.ctx.setModo('manual'); assert.strictEqual(c.St.costoHora, 60);
  assert.strictEqual(c.$('ca').value, '2800');
});

test('3. cambiar las horas disponibles recalcula', () => {
  const c = abrir(); conCostos(c); c.$('sh').value = '40'; c.ctx.calcCosts();
  cerca(c.St.costoHora, 6000 / (40 * 4.33 * 0.75));
});

test('4. horas ya cobradas con ocupación 100 %: sin doble descuento', () => {
  const c = abrir(); c.$('sh').value = '20'; c.$('ocup').value = '100'; conCostos(c);
  cerca(c.St.horasMes, 20 * 4.33);
  cerca(c.St.costoHora, 6000 / (20 * 4.33));
});

test('5 y 6. NSE y zona no cambian insumos, laboratorio ni el precio mínimo', () => {
  const c = abrir(); c.elegir('corona_mc'); c.escribir('hora', '60'); const base = c.precio();
  for (const se of ['A', 'C', 'D']) {
    c.ctx.selSE(c.boton('s', se));
    assert.strictEqual(c.$('insumos').value, 120.96);
    assert.strictEqual(c.$('lab').value, 100);
    cerca(c.precio(), base, se);
  }
  for (const z of ['premium', 'rural']) {
    c.ctx.selZone(c.boton('z', z));
    assert.strictEqual(c.$('lab').value, 100);
    cerca(c.precio(), base, z);
  }
  assert.match(c.texto(), /Posicionamiento por zona y NSE \(×0\.51/);
  assert.match(c.texto(), /por debajo de tu mínimo/);
});

test('7. comisión POS: 0, 3 y 5 %, margen bajo y alto, y combinación imposible', () => {
  const c = abrir(); c.elegir('profilaxis'); c.escribir('hora', '60');
  const precios = ['0', '3', '5'].map((pos) => { ponerPos(c, pos); cerca(c.precio(), esperado(75.24, 45, +pos), pos); return c.precio(); });
  assert.ok(precios[0] < precios[1] && precios[1] < precios[2]);
  for (const mg of [15, 75]) {
    const r = c.ctx.precio(100, mg, 18, 5);
    cerca(r.total - r.igv - r.comision - 100, (mg / 100) * r.base, 'margen real');
    cerca(r.comision, 0.05 * r.total);
  }
  assert.strictEqual(c.ctx.precio(100, 75, 18, 30), null);
  assert.strictEqual(c.ctx.precio(100, 100, 0, 0), null);
  c.St.mg = 75; ponerPos(c, '30');
  assert.match(c.texto(), /no existe un precio posible/);
});

test('8. perfiles de laboratorio: solo importes con fuente; lo demás queda pendiente y editable', () => {
  const c = abrir(); c.escribir('hora', '60'); c.elegir('corona_mc');
  const lab = (p) => { c.ctx.setPerfil(p); return c.$('lab').value; };
  assert.deepStrictEqual([lab('eco'), lab('std'), lab('pre')], [60, 100, '']);
  assert.match(c.texto(), /Falta el costo de laboratorio/);
  c.elegir('corona_z');
  assert.deepStrictEqual([lab('eco'), lab('std'), lab('pre')], ['', 250, '']);
  for (const k of ['implante', 'impl_cor', 'aline', 'carilla', 'blanq_cas']) {
    c.ctx.setPerfil('std'); c.elegir(k);
    assert.strictEqual(c.$('lab').value, '', k);
    assert.match(c.texto(), /Precio incompleto/, k);
  }
  c.elegir('implante'); c.escribir('lab', '900');
  assert.strictEqual(c.St.perfil, 'per');
  cerca(c.precio(), esperado(95 + 115 * 3.78 + 900));
  c.ctx.setPerfil('std'); assert.match(c.texto(), /Precio incompleto/);
  c.ctx.setPerfil('per'); assert.strictEqual(c.$('lab').value, 900);
  c.St.curr = 'USD'; c.ctx.setPerfil('std'); c.elegir('corona_mc');
  assert.strictEqual(c.$('lab').value, '', 'los precios peruanos no se convierten a otra moneda');
});

test('9. persistencia de modo, valores, perfil y detalle al recargar', () => {
  const c = abrir(); conCostos(c); c.elegir('resina1'); c.escribir('hora', '75'); c.escribir('lab', '15');
  c.$('ocup').value = '80'; c.$('pos').value = '3.5'; c.ctx.calcCosts();
  const d = abrir(c.store);
  assert.deepStrictEqual([d.St.modo, d.St.costoHora, d.St.perfil, d.$('ca').value, d.$('ocup').value, d.$('pos').value],
    ['manual', 75, 'per', '2800', '80', '3.5']);
  d.elegir('resina1'); assert.strictEqual(d.$('lab').value, 15);
});

test('10. restaurar vuelve al cálculo y a la referencia', () => {
  const c = abrir(); conCostos(c); const auto = c.St.costoHora; c.elegir('corona_z'); const ref = c.precio();
  c.escribir('insumos', '40'); c.escribir('lab', '350'); c.escribir('hora', '99');
  c.ctx.restaurarTratamiento(); c.ctx.setModo('auto');
  cerca(c.St.costoHora, auto); cerca(c.precio(), ref);
  assert.strictEqual(c.St.own.PEN.corona_z, undefined);
});

test('11. valores inválidos se rechazan y el almacenamiento dañado no rompe', () => {
  const c = abrir(); c.elegir('profilaxis'); c.escribir('hora', '60');
  for (const malo of ['-5', '0', 'abc', 'Infinity']) {
    c.escribir('hora', malo);
    assert.strictEqual(c.St.costoHora, 60, malo);
    assert.strictEqual(c.$('hora').attrs['aria-invalid'], 'true', malo);
  }
  c.escribir('lab', '-1'); assert.strictEqual(c.St.own.PEN, undefined);
  c.$('ca').value = '-100'; c.ctx.setModo('auto'); c.ctx.calcCosts();
  assert.strictEqual(c.St.totalMes, 0);
  assert.match(c.texto(), /Falta tu costo hora-sillón/);
  assert.strictEqual(abrir(new Map([['feloryx_calc_v1', '{mal']])).St.costoHora, 0);
  const basura = abrir(new Map([['feloryx_calc_v1', JSON.stringify({ manual: { PEN: '<img>' }, own: { PEN: { resina1: { ins: -3 } } }, items: { PEN: { resina1: [{ n: 5 }] } } })]]));
  assert.strictEqual(basura.St.manual.PEN, undefined);
  assert.strictEqual(basura.St.own.PEN, undefined);
  assert.strictEqual(basura.St.items.PEN, undefined);
});

test('detalle de insumos: precio ÷ contenido × cantidad, sin sumarse al valor de referencia', () => {
  const c = abrir(); c.elegir('resina1'); c.escribir('hora', '60');
  c.ctx.agregarItem('0'); c.ctx.agregarItem('6');
  assert.strictEqual(c.$('insumos').value, 68.04, 'sin cantidades sigue la referencia');
  c.ctx.editarItem(0, 'q', { value: '0.3', setAttribute() {} });
  c.ctx.editarItem(1, 'q', { value: '1', setAttribute() {} });
  assert.strictEqual(c.$('insumos').value, 10.8);
  cerca(c.precio(), esperado(50 + 10.8), 'el total no duplica sillón, insumos ni laboratorio');
  c.ctx.editarItem(0, 'n', { value: '<img src=x onerror=alert(1)>' });
  c.ctx.pintarItems();
  assert.ok(!c.$('items').innerHTML.includes('<img'));
});

test('el tipo de cambio es editable y solo afecta los insumos de referencia', () => {
  const c = abrir(); c.elegir('corona_z'); c.escribir('hora', '60');
  c.$('fx').value = '4'; c.ctx.onFx();
  assert.strictEqual(c.$('insumos').value, 128);
  assert.strictEqual(c.$('lab').value, 250);
});

test('el ejemplo se rotula como ilustrativo', () => {
  const c = abrir(); c.ctx.usarEjemplo();
  assert.strictEqual(c.St.costoHora, 60);
  assert.match(c.msg.textContent, /Ejemplo ilustrativo/);
});

const cta = (c) => c.$('cta-t001').style.display;

test('CTA T001: oculto sin datos y con resultado incompleto', () => {
  const vacio = abrir(); assert.notStrictEqual(cta(vacio), 'block');
  vacio.elegir('profilaxis');
  assert.match(vacio.texto(), /Precio incompleto/); assert.strictEqual(cta(vacio), 'none');
});

test('CTA T001: aparece con el resultado completo, sigue tras editar la hora y se oculta al quedar incompleto', () => {
  const c = abrir(); conCostos(c); c.elegir('profilaxis');
  assert.strictEqual(cta(c), 'block'); const antes = c.precio();
  c.escribir('hora', '60');
  assert.strictEqual(cta(c), 'block'); assert.notStrictEqual(c.precio(), antes);
  c.escribir('hora', ''); assert.strictEqual(cta(c), 'none');
  c.escribir('hora', '80'); assert.strictEqual(cta(c), 'block');
  c.ctx.resetAll(); assert.strictEqual(cta(c), 'none');
});

test('CTA T001: enlace exacto, opcional y sin datos del usuario', () => {
  const bloque = /<aside id="cta-t001"[\s\S]*?<\/aside>/.exec(html)[0];
  assert.match(bloque, /href="https:\/\/feloryx\.com\/precio-justo-dental\/\?utm_source=calculadora&amp;utm_medium=web&amp;utm_campaign=d00_piloto&amp;sck=calc_d00"/);
  assert.match(bloque, /opcional/); assert.match(bloque, /gratuita/);
  assert.match(bloque, /rel="noopener"/); assert.doesNotMatch(bloque, /<(input|form|script|img)|onclick/);
  assert.match(html, /Política de privacidad/);
});
