// Ejecutar: node --test herramientas/test-calendario-liquidacion.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const leer = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const modulo = leer('js/calendario-liquidacion-byma.js');
const dashboard = leer('dashboard_bcra.html');
const admin = leer('admin.html');
const extraer = (s, a, b) => {
    const inicio = s.indexOf(a);
    const fin = s.indexOf(b, inicio);
    assert.ok(inicio >= 0 && fin > inicio);
    return s.slice(inicio, fin);
};
const dashCtx = vm.createContext({});
dashCtx.window = dashCtx;
vm.runInContext(modulo, dashCtx);
vm.runInContext(extraer(dashboard, 'const Curva = {', '// datos: { cot:'), dashCtx);
const curva = dashCtx.CTXCurva;

// Fechas de contado normal de bonos, no de CEDEAR ni de otros instrumentos.
// Fuente: calendario bursátil BYMA. Casos normales como control.
const casos = [
    ['2026-03-20', '2026-03-25'],
    ['2026-07-08', '2026-07-13'],
    ['2026-11-05', '2026-11-11'],
    ['2026-11-06', '2026-11-11'],
    ['2026-12-04', '2026-12-09'],
    ['2026-12-23', '2026-12-28'],
    ['2026-12-24', '2026-12-28'],
    ['2026-12-29', '2026-12-30'],
    ['2026-12-30', '2027-01-04'],
    ['2027-01-04', '2027-01-05'],
];
for (const [cierre, liquidacion] of casos) {
    test('dashboard y admin: ' + cierre + ' → ' + liquidacion, async () => {
        assert.equal(curva.habilSiguiente(cierre), liquidacion);
        const ref = curva.restarHabilesBcra(liquidacion, 10);
        let desde, hasta;
        const dom = {
            'be-status': {}, 'be-vt': {value: '100'},
            'be-vt-fecha': {value: cierre}, 'be-base': {},
        };
        const sb = {from(table) {
            const q = {
                select() { return q; }, eq() { return q; },
                limit() { assert.equal(table, 'bcra_series'); return {data: [{id: 1}]}; },
                gte(_, d) { desde = d; return q; },
                lte(_, d) { hasta = d; return q; },
                order() {
                    assert.equal(table, 'bcra_observaciones');
                    // Retornar un único CER en el día exacto esperado.
                    return {data: [{fecha: ref, valor: 123.45}]};
                },
            };
            return q;
        }};
        const ctx = vm.createContext({
            document: {getElementById: id => dom[id]},
            bonosFecha: iso => iso, sb,
        });
        vm.runInContext(modulo, ctx);
        vm.runInContext(extraer(admin, 'const BONOS_FERIADOS', 'let _bonosEditor') +
            extraer(admin, 'async function calcularBaseCerBonos()', 'async function guardarCondicionesBonos()'), ctx);
        await vm.runInContext('calcularBaseCerBonos()', ctx);
        assert.equal(desde, curva.sumarDias(ref, -10));
        assert.equal(hasta, curva.sumarDias(ref, 10));
        assert.equal(dom['be-base'].value, '123,45');
        assert.match(dom['be-status'].textContent, new RegExp(ref));
    });
}
test('la nueva liquidación desplaza la referencia sin modificar el rezago existente', () => {
    // Resultados de la regla BCRA anterior del software, no fijaciones de un bono real.
    assert.equal(curva.restarHabilesBcra('2026-12-31', 10), '2026-12-16');
    assert.equal(curva.restarHabilesBcra('2027-01-04', 10), '2026-12-17');
});
test('TIR: plazo y exclusión del pago sintético en fecha de liquidación', () => {
    const datos = { familia: 'fija', precio: 100, fechaPrecio: '2026-12-30',
        flujos: [{fecha: '2027-01-04', monto: 10}, {fecha: '2027-01-29', monto: 105}] };
    const r = curva.bono(datos);
    assert.equal(r.s, '2027-01-04');
    assert.equal(r.dias, 25);
    assert.ok(Math.abs(r.tir - (Math.pow(1.05, 365/25)-1)) < 1e-10);
});
