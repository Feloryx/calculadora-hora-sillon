// node --test tests/integracion_publicacion.test.js
// Comprobaciones estáticas de la página que se publica (index.html de la raíz).
// Por defecto lee la raíz; CALC_HTML permite probar un candidato antes de copiarlo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..');
const htmlPath = process.env.CALC_HTML || path.join(raiz, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const DESTINO = 'https://feloryx.com/precio-justo-dental/?utm_source=calculadora&utm_medium=web&utm_campaign=d00_piloto&sck=calc_d00';

test('1. cálculo y campos corregidos presentes', () => {
  assert.match(html, /id="hora"[^>]*oninput="onOwn\(this\)"/, 'costo hora-sillón editable');
  assert.match(html, /id="fx"[^>]*oninput="onFx\(\)"/, 'tipo de cambio');
  assert.match(html, /Sobre el total cobrado, con IGV/, 'comisión POS en el precio');
  assert.match(html, /Horas disponibles de sillón por semana/, 'horas disponibles');
  assert.match(html, /name="modo" value="manual"/, 'modo manual de hora-sillón');
});

test('2. Brevo: formulario, envío y redirección a gracias/', () => {
  assert.match(html, /<iframe[\s\S]*?src="https:\/\/30c91e0a\.sibforms\.com\/v2\/serve\//, 'iframe de Brevo');
  assert.match(html, /title="Registro — FELORYX Dental"/);
  assert.match(html, /d\.type === 'form-submitted' \|\| d\.type === 'redirect' \|\| d\.event === 'FORM_SUBMITTED'/, 'detección del envío');
  assert.match(html, /gracias\/\?lead=1&utm_source=brevo&utm_medium=form&utm_campaign=t001-pjd/, 'destino de redirección');
  assert.ok(fs.existsSync(path.join(raiz, 'gracias', 'index.html')), 'existe gracias/index.html');
});

test('3. gtag: eventos conservados y protegidos (sin cargar GA4)', () => {
  assert.match(html, /gtag\('event','brevo_form_view'/, 'evento de vista del formulario');
  assert.match(html, /gtag\('event', 'cta_click'/, 'evento de clic del CTA');
  assert.match(html, /if \(typeof gtag !== 'undefined'\)/, 'llamadas protegidas');
  assert.doesNotMatch(html, /googletagmanager\.com\/gtag\/js/, 'no se reintroduce GA4 (retirado en d1d1765)');
});

test('4. CTA único, opcional y con destino exacto', () => {
  const ctas = html.match(/id="cta-t001"/g) || [];
  assert.strictEqual(ctas.length, 1, 'un único bloque CTA');
  const aside = /<aside id="cta-t001"[\s\S]*?<\/aside>/.exec(html)[0];
  assert.match(aside, /style="display:none/, 'oculto hasta completar un cálculo');
  assert.doesNotMatch(aside, /onclick|<script|<form/, 'sin handlers ni formularios en el CTA');
  assert.match(aside, /Es un producto de pago y opcional\. Esta calculadora sigue siendo gratuita\./);
  const hrefs = [...aside.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  assert.deepStrictEqual(hrefs, [DESTINO], 'destino exacto');
  assert.strictEqual((html.match(/Conocer Precio Justo Dental/g) || []).length, 1);
});

test('5. sin precios de venta, pop-ups ni redirecciones automáticas', () => {
  assert.doesNotMatch(html, /US\$ ?9\.90/, 'sin precio en la página');
  assert.doesNotMatch(html, /calculadora-hora-sillon\/precio-justo-dental/, 'sin ruta de github.io al producto');
  assert.doesNotMatch(html, /window\.open\(|alert\(|confirm\(/, 'sin pop-ups');
  assert.doesNotMatch(html, /setTimeout\([^)]*location/, 'sin redirección temporizada');
});

test('6. recursos locales referenciados existen (sin enlaces rotos)', () => {
  const refs = [...html.matchAll(/(?:src|href)="([^"#?][^"]*)"/g)].map((m) => m[1]);
  const locales = refs.filter((r) => !/^(https?:|mailto:|data:|\/\/)/.test(r));
  for (const r of locales) {
    assert.ok(fs.existsSync(path.join(raiz, r)), 'recurso local ausente: ' + r);
  }
});
