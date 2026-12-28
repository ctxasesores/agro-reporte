/* Calendario T+1 de contado normal de bonos BYMA.
   Fuente: https://www.byma.com.ar/mercado/calendario-bursatil
   Excepciones 2026 (referencias 3, 4 y 5). Mantener esta lista separada
   del calendario de referencia del CER/BCRA y actualizarla cada año.
   No es el calendario de negociación ni cubre otros plazos/activos. */
(function (root) {
    'use strict';
    const SIN_LIQUIDACION = new Set([
        '2026-03-23', '2026-07-10', '2026-11-06', '2026-11-09',
        '2026-11-10', '2026-12-07', '2026-12-24', '2026-12-31',
    ]);
    function siguiente(iso, esHabilBase) {
        const sumar = d => new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
        let d = sumar(iso);
        while (!esHabilBase(d) || SIN_LIQUIDACION.has(d)) d = sumar(d);
        return d;
    }
    root.CTXLiquidacionBYMA = Object.freeze({ siguiente });
})(globalThis);
