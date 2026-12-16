/* ===== RIESGO PRODUCTIVO: motor + interfaz (Agricultura PRO) ===== */
/* ============================================================
   MOTOR DE RIESGO PRODUCTIVO (Markowitz sobre rindes)
   Trabaja con rindes físicos (qq/ha), sin precios.
   - Métricas individuales por cultivo (media, desvío, CV, P10, CVaR)
   - Shocks relativos (rinde/media - 1) para comparar escalas
   - Matriz de correlación y covarianza
   - Cartera de mínima varianza (inversión de matriz)
   ============================================================ */

// ---- Estadística básica ----
function rpMedia(xs){ var v=xs.filter(function(x){return x!=null&&isFinite(x);}); return v.length? v.reduce(function(a,b){return a+b;},0)/v.length : NaN; }
function rpDesvio(xs){ // desvío muestral (STDEV, n-1)
  var v=xs.filter(function(x){return x!=null&&isFinite(x);});
  if(v.length<2) return NaN;
  var m=rpMedia(v);
  var s=v.reduce(function(a,x){return a+(x-m)*(x-m);},0);
  return Math.sqrt(s/(v.length-1));
}
function rpPercentil(xs, p){ // PERCENTILE.INC
  var v=xs.filter(function(x){return x!=null&&isFinite(x);}).sort(function(a,b){return a-b;});
  if(!v.length) return NaN;
  if(v.length===1) return v[0];
  var idx=p*(v.length-1), lo=Math.floor(idx), hi=Math.ceil(idx);
  if(lo===hi) return v[lo];
  return v[lo]+(v[hi]-v[lo])*(idx-lo);
}
function rpCVaR(xs, p){ // media de los valores <= percentil p (cola inferior)
  var v=xs.filter(function(x){return x!=null&&isFinite(x);});
  if(!v.length) return NaN;
  var umbral=rpPercentil(v,p);
  var cola=v.filter(function(x){return x<=umbral;});
  return cola.length? rpMedia(cola) : umbral;
}
function rpCount(xs){ return xs.filter(function(x){return x!=null&&isFinite(x);}).length; }

// Texto del usuario dentro de HTML (nombres de cultivo, celdas pegadas).
function rpEsc(s){
  return String(s==null?'':s).replace(/[&<>"']/g, function(c){
    return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c];
  });
}

// ---- Métricas de riesgo individual por cultivo ----
function rpRiesgoIndividual(serie){
  var m=rpMedia(serie), sd=rpDesvio(serie), n=rpCount(serie);
  var p10=rpPercentil(serie,0.1), cvar=rpCVaR(serie,0.1);
  var vals=serie.filter(function(x){return x!=null&&isFinite(x);});
  var peor= vals.length? Math.min.apply(null,vals)/m-1 : NaN;
  var freqMalas = vals.length? vals.filter(function(x){return x<0.8*m;}).length/n : NaN;
  var cv = (m&&m!==0)? sd/m : NaN;
  var nivel = !isFinite(cv)?'n.a.' : cv<0.25?'Bajo' : cv<0.35?'Medio' : 'Alto';
  return { n:n, mediaQq:m, mediaTn:m/10, desvio:sd, cv:cv, p10:p10, cvar:cvar, peorVsMedia:peor, freqMalas:freqMalas, nivelCV:nivel };
}

// ---- Shock relativo: rinde/media - 1 (por campaña) ----
function rpShocks(serie){
  var m=rpMedia(serie);
  return serie.map(function(x){ return (x!=null&&isFinite(x)&&m)? x/m-1 : null; });
}

// ---- Correlación entre dos series de shocks (solo campañas con dato en ambas) ----
function rpCorrel(a, b){
  var pares=[];
  for(var i=0;i<a.length;i++){ if(a[i]!=null&&isFinite(a[i])&&b[i]!=null&&isFinite(b[i])) pares.push([a[i],b[i]]); }
  if(pares.length<2) return NaN;
  var xa=pares.map(function(p){return p[0];}), xb=pares.map(function(p){return p[1];});
  var ma=rpMedia(xa), mb=rpMedia(xb);
  var num=0, da=0, db=0;
  for(var i=0;i<pares.length;i++){ num+=(xa[i]-ma)*(xb[i]-mb); da+=(xa[i]-ma)*(xa[i]-ma); db+=(xb[i]-mb)*(xb[i]-mb); }
  return (da&&db)? num/Math.sqrt(da*db) : NaN;
}

// ---- Inversión de matriz (Gauss-Jordan) ----
function rpInversa(M){
  var n=M.length;
  var A=M.map(function(row,i){ return row.concat(row.map(function(_,j){return i===j?1:0;})); });
  for(var col=0;col<n;col++){
    // pivote
    var piv=col;
    for(var r=col+1;r<n;r++){ if(Math.abs(A[r][col])>Math.abs(A[piv][col])) piv=r; }
    if(Math.abs(A[piv][col])<1e-12) return null; // singular
    var tmp=A[col]; A[col]=A[piv]; A[piv]=tmp;
    var d=A[col][col];
    for(var k=0;k<2*n;k++) A[col][k]/=d;
    for(var r=0;r<n;r++){ if(r!==col){ var f=A[r][col]; for(var k=0;k<2*n;k++) A[r][k]-=f*A[col][k]; } }
  }
  return A.map(function(row){ return row.slice(n); });
}

// ---- Producto matriz × vector ----
function rpMatVec(M, v){ return M.map(function(row){ return row.reduce(function(a,x,i){return a+x*v[i];},0); }); }

// ---- Cartera de mínima varianza: w = inv(Σ)·1 / (1ᵀ·inv(Σ)·1) ----
function rpMinVarianza(cov){
  var n=cov.length;
  var inv=rpInversa(cov);
  if(!inv) return null;
  var unos=[]; for(var i=0;i<n;i++) unos.push(1);
  var z=rpMatVec(inv, unos);
  var suma=z.reduce(function(a,x){return a+x;},0);
  if(!suma) return null;
  return z.map(function(x){ return x/suma; });
}


// ---- Proyección sobre el símplex {w >= 0, suma w = 1} ----
function rpProyectarSimplex(v){
  var n=v.length, u=v.slice().sort(function(a,b){return b-a;});
  var css=0, rho=-1, theta=0;
  for(var i=0;i<n;i++){
    css+=u[i];
    var t=(css-1)/(i+1);
    if(u[i]-t>0){ rho=i; theta=t; }
  }
  if(rho<0) theta=(v.reduce(function(a,b){return a+b;},0)-1)/n;
  return v.map(function(x){ return Math.max(0, x-theta); });
}

// ---- Proyección sobre el símplex con restricciones de doble cultivo ----
// restr = [{ seg:[i,…], inv:j }]: la suma de los cultivos de segunda no puede
// pasar al cultivo de invierno sobre el que se siembran (mismo campo).
// Algoritmo de Dykstra: proyecta por turnos sobre el símplex y sobre cada
// semiespacio suma(seg) − inv ≤ 0, con correcciones, y converge a la
// proyección sobre la intersección.
function rpProyectarRestringido(v, restr){
  if(!restr || !restr.length) return rpProyectarSimplex(v);
  var n = v.length, i, k;
  var x = v.slice(), p = [], q = restr.map(function(){ var z=[]; for(var t=0;t<n;t++) z.push(0); return z; });
  for(i=0;i<n;i++) p.push(0);
  for(var it=0; it<500; it++){
    var antes = x.slice();
    var y = rpProyectarSimplex(x.map(function(xi,t){ return xi+p[t]; }));
    for(i=0;i<n;i++) p[i] = x[i]+p[i]-y[i];
    x = y;
    for(k=0;k<restr.length;k++){
      var r = restr[k];
      var z = x.map(function(xi,t){ return xi+q[k][t]; });
      var exceso = -z[r.inv];
      r.seg.forEach(function(s){ exceso += z[s]; });
      if(exceso > 0){
        var d = exceso/(r.seg.length+1);
        r.seg.forEach(function(s){ z[s] -= d; });
        z[r.inv] += d;
      }
      for(i=0;i<n;i++) q[k][i] = x[i]+q[k][i]-z[i];
      x = z;
    }
    var dif=0; for(i=0;i<n;i++) dif+=Math.abs(x[i]-antes[i]);
    if(dif<1e-13) break;
  }
  return x.map(function(xi){ return Math.max(0, xi); });
}

// ---- Mínima varianza SOLO LARGO (0% a 100% por cultivo) ----
// El óptimo sin restricciones puede dar pesos negativos o superiores a 100%
// (matemáticamente válidos, agronómicamente imposibles: no se siembran hectáreas
// negativas). Acá se minimiza w'Σw con w>=0 y suma(w)=1 por descenso proyectado.
// Con `restr`, además, lo de segunda no supera al cultivo de invierno sobre el
// que se siembra. Sin `restr` el resultado es exactamente el de siempre.
function rpMinVarianzaLongOnly(cov, restr){
  var n=cov.length;
  if(!n) return null;
  var conRestr = !!(restr && restr.length);
  var w=[], i, j; for(i=0;i<n;i++) w.push(1/n);
  if(conRestr) w = rpProyectarRestringido(w, restr);
  var maxDiag=0; for(i=0;i<n;i++) maxDiag=Math.max(maxDiag, Math.abs(cov[i][i]));
  var lr = maxDiag>0 ? 1/(4*maxDiag) : 0.1;
  for(var it=0; it<4000; it++){
    var grad=[];
    for(i=0;i<n;i++){ var g=0; for(j=0;j<n;j++) g+=2*cov[i][j]*w[j]; grad.push(g); }
    var nw=[]; for(i=0;i<n;i++) nw.push(w[i]-lr*grad[i]);
    nw = conRestr ? rpProyectarRestringido(nw, restr) : rpProyectarSimplex(nw);
    var dif=0; for(i=0;i<n;i++) dif+=Math.abs(nw[i]-w[i]);
    w=nw;
    if(dif<1e-10) break;
  }
  return w;
}

// ---- Autovalores de una matriz simétrica (Jacobi cíclico) ----
function rpJacobi(A){
  var n = A.length, a = A.map(function(r){ return r.slice(); }), i, j, k;
  var v = A.map(function(_,r){ return A.map(function(__,c){ return r===c ? 1 : 0; }); });
  for(var barrido=0; barrido<100; barrido++){
    var fuera = 0;
    for(i=0;i<n;i++) for(j=i+1;j<n;j++) fuera += a[i][j]*a[i][j];
    if(fuera < 1e-22) break;
    for(var p=0;p<n;p++) for(var q=p+1;q<n;q++){
      if(Math.abs(a[p][q]) < 1e-300) continue;
      var th = (a[q][q]-a[p][p])/(2*a[p][q]);
      var t = (th>=0 ? 1 : -1)/(Math.abs(th)+Math.sqrt(th*th+1));
      var c = 1/Math.sqrt(t*t+1), s = t*c;
      for(k=0;k<n;k++){ var akp=a[k][p], akq=a[k][q]; a[k][p]=c*akp-s*akq; a[k][q]=s*akp+c*akq; }
      for(k=0;k<n;k++){ var apk=a[p][k], aqk=a[q][k]; a[p][k]=c*apk-s*aqk; a[q][k]=s*apk+c*aqk; }
      for(k=0;k<n;k++){ var vkp=v[k][p], vkq=v[k][q]; v[k][p]=c*vkp-s*vkq; v[k][q]=s*vkp+c*vkq; }
    }
  }
  return { valores: a.map(function(r,d){ return r[d]; }), vectores: v };
}

// ---- Covarianza válida (semidefinida positiva) ----
// La covarianza por pares mide cada celda sobre las campañas comunes de ese
// par. Con muchas columnas y pocas campañas en común, el conjunto puede no
// ser una covarianza posible: aparecen combinaciones con «varianza negativa»
// y el panel mostraba «variabilidad 0,0%». Se corrige en la matriz de
// correlación: los autovalores negativos pasan a 0 y se vuelve a poner 1 en
// la diagonal. Los desvíos de cada cultivo no cambian.
// No se usan solo las campañas completas (como en el tambo) porque una sola
// columna con un hueco en la campaña de la sequía la sacaría para todos.
// Si la matriz ya era válida, se devuelve sin tocar.
function rpReparaPSD(cov){
  var n = cov.length, i, j;
  var sd = cov.map(function(r,d){ return Math.sqrt(Math.max(r[d],0)); });
  var act = []; for(i=0;i<n;i++) if(sd[i] > 0) act.push(i);
  if(act.length < 2) return { cov: cov, reparada: false, minAutovalor: null };
  var R = act.map(function(a){ return act.map(function(b){ return cov[a][b]/(sd[a]*sd[b]); }); });
  var e = rpJacobi(R);
  var minAv = Math.min.apply(null, e.valores);
  if(minAv >= -1e-10) return { cov: cov, reparada: false, minAutovalor: minAv };
  var m = act.length;
  var R2 = R.map(function(_,a){ return R.map(function(__,b){
    var s = 0; for(var k=0;k<m;k++) s += Math.max(e.valores[k],0)*e.vectores[a][k]*e.vectores[b][k];
    return s;
  }); });
  var nueva = cov.map(function(r){ return r.slice(); });
  act.forEach(function(a, ia){ act.forEach(function(b, ib){
    var den = Math.sqrt(R2[ia][ia]*R2[ib][ib]);
    nueva[a][b] = (den>0 ? R2[ia][ib]/den : (a===b ? 1 : 0))*sd[a]*sd[b];
  }); });
  return { cov: nueva, reparada: true, minAutovalor: minAv };
}

// ---- Riesgo (desvío) de una cartera dado pesos y covarianza ----
function rpRiesgoCartera(pesos, cov){
  var n=pesos.length, s=0;
  for(var i=0;i<n;i++) for(var j=0;j<n;j++) s+=pesos[i]*pesos[j]*cov[i][j];
  return Math.sqrt(Math.max(s,0));
}


// ---- Covarianza por PARES COMPLETOS (solo campañas donde ambos tienen dato) ----
// Estadísticamente correcto: desvío y correlación se miden sobre el MISMO conjunto
// de campañas comunes, evitando mezclar períodos distintos.
function rpParesComunes(a, b){
  var xa=[], xb=[];
  for(var i=0;i<a.length;i++){
    if(a[i]!=null&&isFinite(a[i])&&b[i]!=null&&isFinite(b[i])){ xa.push(a[i]); xb.push(b[i]); }
  }
  return { a:xa, b:xb, n:xa.length };
}
function rpCovar(shocksA, shocksB){
  var par = rpParesComunes(shocksA, shocksB);
  if(par.n < 2) return { cov:NaN, n:par.n };
  var corr = rpCorrel(shocksA, shocksB);           // ya usa pares comunes
  var da = rpDesvio(par.a), db = rpDesvio(par.b);  // desvíos SOBRE las campañas comunes
  return { cov: corr*da*db, n:par.n, corr:corr };
}
// Matriz de covarianza y matriz de conteo de campañas comunes, para un set de series de shocks
function rpMatrizCov(listaShocks){
  var n=listaShocks.length, cov=[], comunes=[];
  for(var i=0;i<n;i++){ cov[i]=[]; comunes[i]=[]; for(var j=0;j<n;j++){
    var r=rpCovar(listaShocks[i], listaShocks[j]);
    cov[i][j]=r.cov; comunes[i][j]=r.n;
  }}
  return { cov:cov, comunes:comunes };
}




/* ============================================================
   RIESGO PRODUCTIVO — Interfaz (pasos 1 y 2)
   1) Carga de rindes históricos: grilla editable + pegar desde Excel
   2) Tabla de riesgo individual por cultivo
   Solo Agricultura PRO. Usa el motor rp* (Markowitz sobre rindes).
   ============================================================ */

/* ============================================================
   PRECARGA DE RINDES POR DEPARTAMENTO / PARTIDO
   ------------------------------------------------------------
   Fuente: estimaciones agrícolas por departamento del Ministerio
   (serie 1990/91 en adelante), empaquetada en un JSON por provincia
   bajo datos/rindes/. Se baja solo la provincia elegida.

   POR QUE 15 CAMPAÑAS POR DEFECTO, Y NO TODA LA SERIE:
   El rinde departamental tiene tendencia tecnológica. Medido sobre
   estos mismos datos, el maíz sube 88 kg/ha por año: tomando las 35
   campañas el CV da 22,0%, y descontando la tendencia, 13,3%. O sea
   que la serie larga INFLA el riesgo medido un 65% y manda al maíz a
   "Alto" cuando en realidad es "Medio/Bajo". En trigo infla 36%.
   Con las últimas 15 campañas esa distorsión desaparece (1% en maíz
   y soja, 10% en trigo) y todavía quedan datos de sobra para el P10.
   Menos de 15 tampoco conviene: con 10 la muestra es tan corta que
   las medidas de cola se vuelven inestables.
   ============================================================ */

/* ============================================================
   MAPA DE CALOR DE RIESGO POR DEPARTAMENTO
   ------------------------------------------------------------
   Mientras no esté la geometría para el mapa real, la misma lectura
   en tabla: los departamentos ordenados por variabilidad, pintados
   con una escala común.

   QUÉ SE PINTA Y POR QUÉ:
   No el rinde. Un mapa de rindes redibuja el suelo y la lluvia, que
   el productor ya conoce. Lo que nadie tiene a mano es el RIESGO: la
   variabilidad del rinde del departamento. Medido sobre esta misma
   base, va de 15% a 33% en soja y de 15% a 36% en maíz — un rango de
   2,2 a 2,5 veces entre el más parejo y el más errático.

   LA ESCALA:
   Divergente azul↔rojo con el gris en la mediana, no verde↔rojo: el
   par verde/rojo es justo el que no distingue un daltónico, y acá el
   color ordena 300 celdas. Los cortes son FIJOS, no relativos a lo que
   estás mirando: así el color significa lo mismo cambiando de cultivo
   o de provincia, y filtrar no repinta lo que quedó. Salen de la
   distribución real medida (p10 ≈ 15%, mediana ≈ 22%, p90 ≈ 34%, casi
   idéntica en soja, maíz y trigo).
   Además cada celda imprime su número: el color nunca es el único canal.
   ============================================================ */

/* ============================================================
   MAPA — el mismo riesgo de la tabla, sobre los departamentos
   ------------------------------------------------------------
   Geometría: IGN vía georef (datos.gob.ar), simplificada con
   topología compartida. Dos niveles de detalle, elegidos por el
   píxel y no por el gusto: a 700 px de ancho, el país entra con un
   píxel ≈ 5 km y una provincia con un píxel ≈ 1 km.

   SVG propio, sin tiles ni librería: funciona sin señal dentro del
   cache del service worker y no depende de que un proveedor de
   mapas siga vivo. Misma escala, mismos cortes y mismos datos que
   la tabla — lo único que cambia es que en vez de filas son
   polígonos.
   ============================================================ */

var MAPA = { cache: {}, vista: 'tabla' };

// El Ministerio todavía usa el código viejo de Chascomús; georef usa el nuevo.
// Verificado: mismo nombre, misma provincia, y Lezama —el partido que se separó
// de Chascomús— coincide en las dos fuentes.
var GEO_ALIAS = { '06217': '06218' };
function geoId(did){ return GEO_ALIAS[did] || did; }

function mapaGeo(clave){
  if(MAPA.cache[clave]) return Promise.resolve(MAPA.cache[clave]);
  return fetch('/agro-reporte/datos/geo/' + clave + '.json', { cache:'force-cache' })
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(j){ if(j) MAPA.cache[clave] = j; return j; });
}

function hmVista(v){
  MAPA.vista = v;
  var t = document.getElementById('hm_tab_tabla'), m = document.getElementById('hm_tab_mapa');
  if(t) t.className = (v === 'tabla' ? 'on' : '');
  if(m) m.className = (v === 'mapa' ? 'on' : '');
  hmRender();
}

/* ---------- Proyección ---------- */
// Equirectangular con corrección por latitud. Argentina es mucho más larga de
// norte a sur que de este a oeste: sin el coseno, el país sale aplastado.
function mapaProyector(feats, ancho, altoMax){
  var lo0 = 180, lo1 = -180, la0 = 90, la1 = -90;
  feats.forEach(function(f){
    mapaAnillos(f).forEach(function(r){
      r.forEach(function(p){
        if(p[0] < lo0) lo0 = p[0]; if(p[0] > lo1) lo1 = p[0];
        if(p[1] < la0) la0 = p[1]; if(p[1] > la1) la1 = p[1];
      });
    });
  });
  var k = Math.cos((la0 + la1) / 2 * Math.PI / 180);
  var x0 = lo0 * k, x1 = lo1 * k, y0 = -la1, y1 = -la0;
  var esc = Math.min(ancho / (x1 - x0), altoMax / (y1 - y0));
  var dx = (ancho - (x1 - x0) * esc) / 2;
  return {
    w: ancho, h: (y1 - y0) * esc,
    px: function(p){ return [ (p[0]*k - x0)*esc + dx, (-p[1] - y0)*esc ]; }
  };
}
function mapaAnillos(f){
  var g = f.geometry;
  if(!g) return [];
  return g.type === 'Polygon' ? g.coordinates
       : g.coordinates.reduce(function(a, p){ return a.concat(p); }, []);
}
function mapaPath(f, pr){
  var g = f.geometry; if(!g) return '';
  var polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  var d = '';
  polys.forEach(function(poly){
    poly.forEach(function(r){
      for(var i = 0; i < r.length; i++){
        var q = pr.px(r[i]);
        d += (i ? 'L' : 'M') + q[0].toFixed(1) + ',' + q[1].toFixed(1);
      }
      d += 'Z';
    });
  });
  return d;
}

/* ---------- Render ---------- */
function mapaRender(box, filas, cult, nCamp, pid){
  var porId = {};
  filas.forEach(function(f){ porId[geoId(f.did)] = f; });
  var clave = pid || 'pais';

  box.innerHTML = '<div class="hm-cargando">Dibujando el mapa…</div>';
  mapaGeo(clave).then(function(geo){
    if(!geo){ box.innerHTML = '<div class="rp-vacio">No se pudo traer la geometría.</div>'; return; }
    var ancho = Math.max(320, Math.min(760, (box.clientWidth || 700) - 4));
    // El encuadre se calcula SOLO con los departamentos que tienen dato. Si se
    // usaran todos, la Antártida y las islas del Atlántico Sur estiran el mapa
    // y el área agrícola queda del tamaño de una estampilla. Lo que caiga fuera
    // del encuadre se dibuja igual y lo recorta el viewBox.
    var marco = geo.features.filter(function(f){ return porId[f.properties.id]; });
    if(marco.length < 3) marco = geo.features;
    var pr = mapaProyector(marco, ancho, pid ? 620 : 900);
    var elegido = document.getElementById('rpz_dep') ? geoId(document.getElementById('rpz_dep').value) : '';

    var conDato = 0, paths = '';
    geo.features.forEach(function(f){
      var id = f.properties.id, d = porId[id];
      var nom = f.properties.n || (d ? d.dep : id);
      var fill, titulo;
      if(d){
        conDato++;
        var b = hmBanda(d.cv);
        fill = b.c;
        titulo = nom + ' · ' + b.n + ' · ' + rpFmt(d.cv*100,1) + '% de variabilidad · '
               + rpFmt(d.media/100,1) + ' qq/ha de media en ' + d.n + ' campañas';
      } else {
        fill = 'rgba(255,255,255,.055)';
        titulo = nom + ' · sin datos de ' + cult;
      }
      paths += '<path d="' + mapaPath(f, pr) + '" fill="' + fill + '" fill-rule="evenodd"'
            +  (id === elegido ? ' class="mp-mio"' : '')
            +  '><title>' + titulo + '</title></path>';
    });

    var h = '<div class="mp-wrap"><svg viewBox="0 0 ' + pr.w + ' ' + pr.h.toFixed(0) + '" '
          + 'width="100%" preserveAspectRatio="xMidYMid meet" class="mp-svg">'
          + 'style="overflow:hidden">'
          + '<g stroke="rgba(13,32,53,.75)" stroke-width="0.4">' + paths + '</g></svg></div>';
    h += '<div class="rp-glosario">' + conDato + ' de ' + geo.features.length
      +  ' departamentos tienen 8 o más campañas de <b>' + cult + '</b> en las últimas ' + nCamp
      +  '; los grises no. Pasá el mouse por encima para ver el número de cada uno. '
      +  'Son promedios del departamento: tu lote varía más que esto.</div>';
    box.insertAdjacentHTML('beforeend', h);
    box.querySelector('.hm-cargando').remove();
  });
}


var HM = { cache: {}, cargando: false };

// Cortes fijos de variabilidad y su paso de color. Brazo frío = más parejo que
// la mediana, brazo cálido = más errático. El centro recede contra el fondo.
/* Paleta de riesgo. Reemplaza a la divergente azul<->naranja, que tenia tres
   bandas por debajo de 2:1 contra el fondo de las tarjetas y se empastaba.

   POR QUE NO VERDE<->ROJO PURO: es el par que no distingue una persona con
   deficiencia rojo-verde (~8% de los hombres), y aca el color ordena ~300
   departamentos. Simulado con Vienot-Brettel-Mollon, una rampa verde->rojo de
   7 bandas colapsa a un campo de oliva con dE2000 de 3,2 entre bandas
   contiguas: ilegible. Por eso el extremo bueno arranca en AZUL y VERDE
   AZULADO, que conservan el eje azul-amarillo, el unico que sobrevive.

   MEDIDO sobre el fondo #1a3349: ninguna banda baja de 3:1, dE2000 minimo
   entre contiguas 15,7 en vision normal y 6,9 en el peor caso daltonico.

   EL EXTREMO ES EL MAS LUMINOSO, no el mas oscuro: sobre un panel oscuro la
   convencion se invierte. Un granate (#7E0E08) medido daba 1,21:1 — se hundia
   justo en la banda que tiene que gritar.

   Texto oscuro en todas; en Extremo, negro puro: #0d2035 sobre ese rojo da
   4,30:1 y no alcanza el 4,5:1 que pide un texto chico, el negro da 5,44:1. */
var HM_BANDAS = [
  { max: 0.15, c:'#3ba5ff', t:'#0d2035', n:'Muy estable' },
  { max: 0.19, c:'#00b5b0', t:'#0d2035', n:'Estable' },
  { max: 0.22, c:'#89fa9e', t:'#0d2035', n:'Algo más parejo' },
  { max: 0.26, c:'#f0fa73', t:'#0d2035', n:'En la media' },
  { max: 0.31, c:'#ffab00', t:'#0d2035', n:'Inestable' },
  { max: 0.38, c:'#ff7a33', t:'#0d2035', n:'Muy inestable' },
  { max: 99,   c:'#fa2e23', t:'#000000', n:'Extremo' }
];
function hmBanda(cv){
  for(var i = 0; i < HM_BANDAS.length; i++) if(cv < HM_BANDAS[i].max) return HM_BANDAS[i];
  return HM_BANDAS[HM_BANDAS.length - 1];
}

/* ---------- Estadística ---------- */
function hmMedia(xs){ return xs.reduce(function(a,b){ return a+b; }, 0) / xs.length; }
function hmCV(xs){
  if(xs.length < 8) return null;
  var m = hmMedia(xs);
  if(!m) return null;
  var s = xs.reduce(function(a,x){ return a + (x-m)*(x-m); }, 0) / (xs.length - 1);
  return Math.sqrt(s) / m;
}

/* ---------- Datos ---------- */
// Una provincia se baja una sola vez por sesión.
function hmProvincia(pid){
  if(HM.cache[pid]) return Promise.resolve(HM.cache[pid]);
  return fetch('/agro-reporte/datos/rindes/' + pid + '.json', { cache:'force-cache' })
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(j){ if(j) HM.cache[pid] = j; return j; });
}

function hmInit(){
  var sel = document.getElementById('hm_prov');
  if(!sel || !RPZ.index || sel.dataset.listo) return;
  var h = '<option value="">Todo el país</option>';
  RPZ.index.provincias.forEach(function(p){ h += '<option value="' + p.id + '">' + p.n + '</option>'; });
  sel.innerHTML = h;
  sel.dataset.listo = '1';
  // El cultivo sale del catálogo nacional, no de una provincia suelta.
  var sc = document.getElementById('hm_cult');
  if(sc && !sc.dataset.listo){
    ['Soja 1ra','Maíz','Trigo','Girasol','Sorgo','Soja 2da','Cebada cervecera','Avena','Centeno','Maní','Sorgo']
      .filter(function(v,i,a){ return a.indexOf(v) === i; })
      .forEach(function(c){ sc.innerHTML += '<option value="' + c + '">' + c + '</option>'; });
    sc.dataset.listo = '1';
  }
}

function hmRender(){
  var box = document.getElementById('hm_body');
  if(!box) return;
  hmInit();
  var cult = document.getElementById('hm_cult').value;
  var pid  = document.getElementById('hm_prov').value;
  var nCamp = parseInt(document.getElementById('hm_camp').value, 10) || 15;
  var ids = pid ? [pid] : RPZ.index.provincias.map(function(p){ return p.id; });

  box.innerHTML = '<div class="hm-cargando">Calculando…</div>';
  HM.cargando = true;
  Promise.all(ids.map(hmProvincia)).then(function(provs){
    HM.cargando = false;
    var filas = [];
    provs.filter(Boolean).forEach(function(j){
      var ci = j.c.indexOf(cult);
      if(ci < 0) return;
      var desde = Math.max(0, j.k.length - nCamp);
      Object.keys(j.d).forEach(function(did){
        var s = j.d[did].s[String(ci)];
        if(!s) return;
        var serie = s.slice(desde).filter(function(x){ return x > 0; });
        var cv = hmCV(serie);
        if(cv == null) return;
        // "sin definir" es el cajón de sastre del Ministerio para la producción
        // que no se asignó a ningún departamento: no es un lugar y no se mapea.
        if(/^sin definir$/i.test((j.d[did].n || '').trim())) return;
        var media = hmMedia(serie);
        var peor = Math.min.apply(null, serie);
        filas.push({ prov:j.p, dep:j.d[did].n, did:did, n:serie.length,
                     cv:cv, media:media, peor: peor/media - 1 });
      });
    });

    if(!filas.length){
      box.innerHTML = '<div class="rp-vacio">No hay departamentos con al menos 8 campañas de ' + cult
        + ' en la ventana elegida.</div>';
      return;
    }
    filas.sort(function(a,b){ return a.cv - b.cv; });
    var cvs = filas.map(function(f){ return f.cv; }).sort(function(a,b){ return a-b; });
    var mediana = cvs[Math.floor(cvs.length/2)];
    var elegido = (RPZ.prov && document.getElementById('rpz_dep')) ? document.getElementById('rpz_dep').value : '';

    var h = '<div class="hm-resumen">' + filas.length + ' departamentos con 8 o más campañas de <b>' + cult
      + '</b> en las últimas ' + nCamp + '. Variabilidad mediana <b>' + rpFmt(mediana*100,1) + '%</b>, '
      + 'del <b>' + rpFmt(cvs[0]*100,1) + '%</b> al <b>' + rpFmt(cvs[cvs.length-1]*100,1) + '%</b>.</div>';

    // Leyenda: el color nunca va solo, y acá dice qué significa cada paso.
    h += '<div class="hm-leyenda"><span class="k">Variabilidad del rinde</span>';
    HM_BANDAS.forEach(function(b, i){
      var desde = i === 0 ? 0 : HM_BANDAS[i-1].max;
      h += '<span class="hm-chip" style="background:' + b.c + ';color:' + b.t + '">'
        +  b.n + ' <small>' + (i === 0 ? '<' + Math.round(b.max*100)
             : (i === HM_BANDAS.length-1 ? '≥' + Math.round(desde*100)
                : Math.round(desde*100) + '–' + Math.round(b.max*100))) + '%</small></span>';
    });
    h += '</div>';

    if(MAPA.vista === 'mapa'){
      box.innerHTML = h;
      var cont = document.createElement('div');
      box.appendChild(cont);
      mapaRender(cont, filas, cult, nCamp, pid);
      return;
    }

    h += '<div class="hm-wrap"><table class="hm-tabla"><thead><tr>'
      +  '<th class="hm-rank">#</th><th>Departamento</th><th>Provincia</th>'
      +  '<th>Campañas</th><th>Rinde medio<br><small>qq/ha</small></th>'
      +  '<th>Peor campaña<br><small>vs su media</small></th>'
      +  '<th class="hm-cv">Variabilidad</th></tr></thead><tbody>';
    filas.forEach(function(f, i){
      var b = hmBanda(f.cv);
      var mio = (f.did === elegido) ? ' hm-mio' : '';
      h += '<tr class="' + mio + '">'
        +  '<td class="hm-rank">' + (i+1) + '</td>'
        +  '<td class="hm-dep">' + f.dep + (mio ? '<span class="hm-tag">tu zona</span>' : '') + '</td>'
        +  '<td class="hm-prov">' + f.prov + '</td>'
        +  '<td>' + f.n + '</td>'
        +  '<td>' + rpFmt(f.media/100, 1) + '</td>'
        +  '<td class="' + (f.peor < -0.4 ? 'rp-neg' : '') + '">' + rpFmt(f.peor*100, 0) + '%</td>'
        +  '<td class="hm-cv"><span class="hm-celda" style="background:' + b.c + ';color:' + b.t + '"'
        +     ' title="' + f.dep + ' · ' + b.n + ' · ' + rpFmt(f.cv*100,1) + '% de variabilidad sobre '
        +     f.n + ' campañas">' + rpFmt(f.cv*100, 1) + '%</span></td>'
        +  '</tr>';
    });
    h += '</tbody></table></div>';
    h += '<div class="rp-glosario">Ordenado del más parejo al más errático. <b>Variabilidad</b> es el desvío '
      + 'del rinde sobre su propia media: no mide si rinde mucho, mide si rinde parecido todos los años. '
      + 'Los cortes de color son fijos, así que el mismo color significa lo mismo cambiando de cultivo o de '
      + 'provincia. Son promedios del departamento: tu lote varía más que esto.</div>';
    box.innerHTML = h;
  }).catch(function(){
    HM.cargando = false;
    box.innerHTML = '<div class="rp-vacio">No se pudieron traer los datos de rindes.</div>';
  });
}


var RPZ = { index: null, prov: null, cargando: false };

function rpzEl(id){ return document.getElementById(id); }

function rpzEstado(msg, tipo){
  var el = rpzEl('rpz_estado');
  if(!el) return;
  el.textContent = msg || '';
  el.className = 'rp-fb' + (tipo ? ' rp-fb-' + tipo : '');
  el.style.display = msg ? '' : 'none';
}

// Catálogo de provincias. Se pide una sola vez, al abrir el módulo.
function rpzInit(){
  if(RPZ.index || RPZ.cargando) return;
  RPZ.cargando = true;
  fetch('/agro-reporte/datos/rindes/index.json', { cache: 'force-cache' })
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(j){
      RPZ.cargando = false;
      if(!j || !j.provincias) { rpzEstado('No se pudo leer el catálogo de provincias.', 'err'); return; }
      RPZ.index = j;
      if(typeof hmInit === 'function') hmInit();
      var sel = rpzEl('rpz_prov');
      if(!sel) return;
      var h = '<option value="">Elegí la provincia…</option>';
      j.provincias.forEach(function(p){
        h += '<option value="' + p.id + '">' + p.n + ' (' + p.deps + ')</option>';
      });
      sel.innerHTML = h;
      sel.disabled = false;
    })
    .catch(function(){
      RPZ.cargando = false;
      rpzEstado('Sin conexión: no se pudieron traer los rindes de referencia.', 'err');
    });
}

function rpzCambioProvincia(){
  var pid = rpzEl('rpz_prov').value;
  var selD = rpzEl('rpz_dep');
  selD.innerHTML = '<option value="">—</option>';
  selD.disabled = true;
  rpzEl('rpz_btn').disabled = true;
  RPZ.prov = null;
  if(!pid) { rpzEstado('', ''); return; }
  rpzEstado('Trayendo los departamentos…', '');
  fetch('/agro-reporte/datos/rindes/' + pid + '.json', { cache: 'force-cache' })
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(j){
      if(!j){ rpzEstado('No se pudo leer la provincia.', 'err'); return; }
      RPZ.prov = j;
      var deps = Object.keys(j.d).map(function(k){ return { id:k, n:j.d[k].n }; });
      deps.sort(function(a,b){ return a.n.localeCompare(b.n, 'es'); });
      var h = '<option value="">Elegí el departamento o partido…</option>';
      deps.forEach(function(d){ h += '<option value="' + d.id + '">' + d.n + '</option>'; });
      selD.innerHTML = h;
      selD.disabled = false;
      rpzEstado('', '');
    })
    .catch(function(){ rpzEstado('Sin conexión: no se pudo traer la provincia.', 'err'); });
}

function rpzCambioDepto(){
  var hay = !!rpzEl('rpz_dep').value && !!RPZ.prov;
  rpzEl('rpz_btn').disabled = !hay;
  if(hay) rpzVistaPrevia();
  else rpzEstado('', '');
}

// Qué cultivos tiene ese departamento en la ventana elegida, y con cuántas
// campañas cada uno. Se precargan los que tienen al menos 5.
function rpzCultivosDisponibles(){
  var j = RPZ.prov, did = rpzEl('rpz_dep').value;
  if(!j || !j.d[did]) return null;
  var n = parseInt(rpzEl('rpz_camp').value, 10) || 15;
  var desde = Math.max(0, j.k.length - n);
  var camps = j.k.slice(desde);
  var s = j.d[did].s;
  var out = [];
  Object.keys(s).forEach(function(ci){
    var serie = s[ci].slice(desde);
    var con = serie.filter(function(x){ return x > 0; }).length;
    if(con >= 5) out.push({ nombre: j.c[parseInt(ci, 10)], serie: serie, n: con });
  });
  // El catálogo j.c ya viene en orden de importancia; se respeta y se corta en 8
  // columnas, que es lo que entra sin que la grilla se vuelva ilegible.
  out.sort(function(a, b){ return j.c.indexOf(a.nombre) - j.c.indexOf(b.nombre); });
  return { camps: camps, cultivos: out.slice(0, 8), descartados: Math.max(0, out.length - 8) };
}

function rpzVistaPrevia(){
  var d = rpzCultivosDisponibles();
  if(!d){ rpzEstado('', ''); return; }
  if(!d.cultivos.length){
    rpzEstado('Ese departamento no tiene ningún cultivo con al menos 5 campañas en la ventana elegida.', 'err');
    return;
  }
  rpzEstado('Va a cargar ' + d.cultivos.length + ' cultivos × ' + d.camps.length + ' campañas: '
    + d.cultivos.map(function(c){ return c.nombre + ' (' + c.n + ')'; }).join(', ')
    + (d.descartados ? '. Quedan afuera ' + d.descartados + ' cultivos menores.' : '.'), 'ok');
}

function rpzPrecargar(){
  var d = rpzCultivosDisponibles();
  if(!d || !d.cultivos.length) return;
  var dep = RPZ.prov.d[rpzEl('rpz_dep').value].n;
  if(RP.filas.some(function(f){ return f.v.some(function(x){ return x != null; }); })){
    if(!confirm('Esto reemplaza los rindes que tengas cargados en la grilla.\n\n¿Seguir?')) return;
  }

  RP.cultivos = d.cultivos.map(function(c){ return c.nombre; });
  RP.filas = d.camps.map(function(camp, i){
    return {
      camp: camp.slice(2, 4) + '/' + camp.slice(7, 9),          // 2010/2011 → 10/11
      v: d.cultivos.map(function(c){
        var kg = c.serie[i];
        return kg > 0 ? Math.round(kg / 10) / 10 : null;        // kg/ha → qq/ha, 1 decimal
      })
    };
  });
  RP.filas.reverse();        // la grilla va de la campaña más nueva a la más vieja
  // Marca de origen: estas columnas son promedios del departamento. El rinde a
  // proteger les aplica el aforo (la variabilidad de un campo es mayor).
  RP.zonal = { prov: RPZ.prov.p, pid: RPZ.prov.pid || null, did: rpzEl('rpz_dep').value,
               depto: dep, cultivos: RP.cultivos.slice() };
  RP.cerosOk = [];
  RP.dobleSugerido = false;

  rpRenderGrilla();
  rpRenderTodo();
  rpzEstado('Cargados los rindes de ' + dep + ' (' + RPZ.prov.p + '): '
    + RP.cultivos.length + ' cultivos × ' + RP.filas.length + ' campañas. '
    + 'Son promedios del departamento, no de tu campo: editá las celdas con tus números donde los tengas.', 'ok');
  var av = rpzEl('rpz_aviso');
  if(av) av.style.display = '';
}


var RP = {
  cultivos: ['Soja de primera','Soja de segunda','Maíz temprano','Maíz de segunda','Trigo'],
  filas: [],          // [{camp:'23/24', v:[null,...]}]
  init: false,
  localId: null,      // vínculo con el análisis guardado que se está editando
  // Nombre con el que se guardó o cargó ese análisis. Es lo que distingue
  // "actualizar el que estoy editando" de "crear una variante": si el usuario
  // cambia el nombre, guardar NO renombra el anterior, crea uno nuevo.
  // Antes, cualquier guardado posterior renombraba la fila vinculada y el
  // análisis previo desaparecía de la lista — por eso parecía que no se podían
  // guardar más de tres.
  localNombre: '',
  zonal: null,        // {prov, pid, did, depto, cultivos[]}: columnas precargadas del departamento
  aforo: null,        // factor de aforo elegido; null = RP_AFORO_DEFECTO
  nivelProt: 1,       // rinde a proteger: 1 = «Protege +», media − 1 desvío (68%); 2 = «Protege −», media − 2 desvíos (95%)
  cerosOk: []         // ceros confirmados como pérdida total: 'cultivo|campaña'
};

function rpNuevaFila(camp){
  return { camp: camp || '', v: RP.cultivos.map(function(){ return null; }) };
}

// Siembra la grilla con algunas campañas vacías para arrancar.
function rpSembrarFilas(n){
  var hoy = new Date().getFullYear();
  RP.filas = [];
  for(var i=n-1;i>=0;i--){
    var a = hoy - 1 - i;
    var camp = String(a).slice(2) + '/' + String(a+1).slice(2);
    RP.filas.push(rpNuevaFila(camp));
  }
}

/* ---------- Render de la grilla de carga ---------- */
function rpRenderGrilla(){
  var cont = document.getElementById('rp_grilla');
  if(!cont) return;
  var h = '<table class="rp-tabla"><thead><tr>';
  h += '<th class="rp-th-camp">Campaña</th>';
  RP.cultivos.forEach(function(c,i){
    h += '<th><div class="rp-th-cult">'
      +  '<input class="rp-cult-nom" list="rp_cultivos_ar" value="'+String(c).replace(/"/g,'&quot;')+'" oninput="rpRenombrarCultivo('+i+',this.value)" title="Editá el nombre del cultivo">'
      +  '<button class="rp-x" onclick="rpQuitarCultivo('+i+')" title="Quitar cultivo">×</button>'
      +  '</div></th>';
  });
  h += '<th class="rp-th-acc"></th></tr></thead><tbody>';
  RP.filas.forEach(function(f,fi){
    h += '<tr><td><input class="rp-camp" value="'+String(f.camp).replace(/"/g,'&quot;')+'" oninput="rpEditarCamp('+fi+',this.value)" placeholder="23/24"></td>';
    RP.cultivos.forEach(function(_,ci){
      var val = (f.v[ci]==null) ? '' : f.v[ci];
      h += '<td><input class="rp-val" inputmode="decimal" value="'+val+'" oninput="rpEditarVal('+fi+','+ci+',this.value)" placeholder="—"></td>';
    });
    h += '<td class="rp-td-acc"><button class="rp-x" onclick="rpQuitarFila('+fi+')" title="Quitar campaña">×</button></td></tr>';
  });
  h += '</tbody></table>';
  cont.innerHTML = h;
}

/* ---------- Edición ---------- */
function rpEditarCamp(fi, val){ if(RP.filas[fi]) RP.filas[fi].camp = val; }
function rpEditarVal(fi, ci, val){
  if(!RP.filas[fi]) return;
  RP.filas[fi].v[ci] = rpNumero(val);   // «4.698» = 4698 y «31,5» = 31,5 (formato argentino)
  rpRenderTodo();              // recalcula sin redibujar la grilla (no pierde el foco)
}
function rpRenombrarCultivo(i, val){
  var ant = RP.cultivos[i];
  RP.cultivos[i] = val;
  // La marca de «serie del departamento» sigue a la columna aunque cambie el nombre.
  if(RP.zonal && Array.isArray(RP.zonal.cultivos)){
    var k = RP.zonal.cultivos.indexOf(ant);
    if(k >= 0) RP.zonal.cultivos[k] = val;
  }
  rpRenderTodo();
}
function rpQuitarCultivo(i){
  if(RP.cultivos.length<=1){ alert('Tiene que quedar al menos un cultivo.'); return; }
  RP.cultivos.splice(i,1);
  RP.filas.forEach(function(f){ f.v.splice(i,1); });
  rpRenderGrilla(); rpRenderTodo();
}
function rpAgregarCultivo(){
  RP.cultivos.push('');
  RP.filas.forEach(function(f){ f.v.push(null); });
  rpRenderGrilla(); rpRenderTodo();
}
function rpAgregarFila(){
  // continúa la serie hacia atrás si se puede
  var ult = RP.filas.length ? RP.filas[0].camp : '';
  var m = String(ult).match(/^(\d{2})\/(\d{2})$/);
  var nueva = '';
  if(m){ var a=Number(m[1])-1; nueva = String((a+100)%100).padStart(2,'0')+'/'+String((a+1+100)%100).padStart(2,'0'); }
  RP.filas.unshift(rpNuevaFila(nueva));
  rpRenderGrilla(); rpRenderTodo();
}
function rpQuitarFila(fi){
  RP.filas.splice(fi,1);
  rpRenderGrilla(); rpRenderTodo();
}

/* ---------- Números con formato argentino ----------
   Un Excel en castellano copia «4.698» (punto de miles) y «31,5» (coma
   decimal). Con parseFloat, «4.698» quedaba 4,698: el rinde mil veces más
   chico. Y como los valores menores a 1.000 vienen sin punto («872»), en una
   misma columna convivían escalas distintas sin ningún error a la vista: la
   peor campaña podía quedar como la mejor. Lo mismo pasaba al tipear
   hectáreas o costos («1.500» ha quedaban 1,5).

   rpSepDecimal mira todas las celdas de una columna y decide cuál es el
   separador decimal:
     'coma'  → los puntos son de miles: «4.698» = 4698 · «4.698,5» = 4698,5
     'punto' → las comas son de miles:  «4,698» = 4698 · «4698.5» = 4698,5
     null    → sin pista: el punto seguido de exactamente tres cifras es de
               miles (es lo que copia un Excel en castellano) y la coma es
               decimal.
   rpNumero devuelve null para lo que no es un número.                        */
function rpLimpioNum(txt){ return String(txt==null?'':txt).replace(/[\s  ]/g,''); }
function rpSepDecimal(celdas){
  var coma = false, punto = false;
  (celdas||[]).forEach(function(c){
    var t = rpLimpioNum(c);
    if(!t) return;
    var ic = t.lastIndexOf(','), ip = t.lastIndexOf('.');
    if(ic>=0 && ip>=0){ if(ic>ip) coma = true; else punto = true; return; }
    if(ic>=0 && !/^-?\d{1,3}(,\d{3})+$/.test(t)) coma = true;    // 31,5 · 4,25
    if(ip>=0 && !/^-?\d{1,3}(\.\d{3})+$/.test(t)) punto = true;  // 31.5 · 4.25
  });
  if(coma && !punto) return 'coma';
  if(punto && !coma) return 'punto';
  return null;
}
function rpNumero(txt, sep){
  var t = rpLimpioNum(txt);
  if(t==='') return null;
  if(sep==='punto') t = t.replace(/,/g,'');
  else if(sep==='coma') t = t.replace(/\./g,'').replace(',', '.');
  else if(/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g,'').replace(',', '.');
  else if(/^-?\d{1,3}(,\d{3})+\.\d+$/.test(t) || /^-?\d{1,3}(,\d{3}){2,}$/.test(t)) t = t.replace(/,/g,'');
  else t = t.replace(',', '.');
  if(!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  var n = parseFloat(t);
  return isFinite(n) ? n : null;
}

/* ---------- Pegar desde Excel ----------
   Acepta un bloque TSV/CSV. Primera columna = campaña; el resto, rindes.
   Si la primera fila trae texto no numérico en las columnas de datos, se
   toma como encabezado.

   Antes de cargar se muestra una vista previa por columna: cómo se leyó el
   número, en qué unidad parece venir (qq/ha, kg/ha o tn/ha) y los avisos de
   columna sospechosa. La unidad se puede cambiar antes de confirmar.        */
var RP_UNIDAD = {
  qq: { f: 1,    txt: 'qq/ha' },
  kg: { f: 0.01, txt: 'kg/ha' },
  tn: { f: 10,   txt: 'tn/ha' }
};
var RP_PEGADO = null;    // lo leído y todavía no confirmado

function rpMediana(xs){
  var v = xs.filter(function(x){ return x!=null && isFinite(x); }).sort(function(a,b){ return a-b; });
  if(!v.length) return NaN;
  var m = Math.floor(v.length/2);
  return v.length % 2 ? v[m] : (v[m-1]+v[m])/2;
}

// Unidad probable de una columna. Solo kg/ha es inequívoco (ningún cultivo
// rinde 200 qq/ha de mediana); tn/ha se sugiere en la vista previa pero no
// se aplica solo, porque un garbanzo o un cártamo rinden legítimamente
// menos de 15 qq/ha.
function rpUnidadSugerida(vals){
  var med = rpMediana(vals.filter(function(x){ return x>0; }));
  return (med > 200) ? 'kg' : 'qq';
}

// Avisos de una columna ya convertida a qq/ha.
function rpAvisosColumna(nombre, qq){
  var av = [];
  var pos = qq.filter(function(x){ return x!=null && x>0; });
  if(pos.length >= 2){
    var mx = Math.max.apply(null, pos), mn = Math.min.apply(null, pos);
    if(mx/mn > 20) av.push('valores muy dispersos (el mayor es '+rpFmt(mx/mn,0)+' veces el menor): ¿mezcla de unidades?');
  }
  var techo = /ma[ií]z|sorgo/i.test(String(nombre||'')) ? 250 : 150;
  var fuera = pos.filter(function(x){ return x > techo; }).length;
  if(fuera) av.push(fuera+' valor'+(fuera>1?'es':'')+' arriba de '+techo+' qq/ha');
  var med = rpMediana(pos);
  if(isFinite(med) && med < 8) av.push('mediana de '+rpFmt(med,1)+' qq/ha: ¿viene en tn/ha?');
  return av;
}

// Lee el texto pegado sin tocar el estado del panel.
function rpAnalizarPegado(texto){
  var lineas = String(texto).replace(/\r/g,'').split('\n').filter(function(l){ return l.trim()!==''; });
  if(!lineas.length) return { ok:false, msg:'No hay datos para pegar.' };
  var sep = lineas[0].indexOf('\t')>=0 ? '\t' : (lineas[0].indexOf(';')>=0 ? ';' : ',');
  var tabla = lineas.map(function(l){ return l.split(sep).map(function(c){ return c.trim(); }); });

  // ¿la primera fila es encabezado? (sus celdas de datos no son números)
  var prim = tabla[0].slice(1);
  var esHeader = prim.length && prim.every(function(c){ return c!=='' && rpNumero(c)==null; });
  var cabecera = esHeader ? tabla.shift() : null;
  if(!tabla.length) return { ok:false, msg:'Solo se encontró el encabezado.' };

  var nCols = Math.max.apply(null, tabla.map(function(r){ return r.length-1; }));
  var nombres;
  if(cabecera){
    nombres = cabecera.slice(1, nCols+1).map(function(c,i){ return c || ('Cultivo '+(i+1)); });
    while(nombres.length < nCols) nombres.push('Cultivo '+(nombres.length+1));
  } else {
    nombres = RP.cultivos.slice();
    while(nombres.length < nCols) nombres.push('Cultivo '+(nombres.length+1));
    nombres = nombres.slice(0, Math.max(nCols,1));
  }

  var columnas = nombres.map(function(nom, i){
    var crudas = tabla.map(function(r){ return r[i+1]||''; });
    // Con una coma en el separador de campos (CSV) no puede haber coma decimal.
    var sd = (sep===',') ? 'punto' : rpSepDecimal(crudas);
    var vals = crudas.map(function(c){ return rpNumero(c, sd); });
    return { nombre: nom, crudas: crudas, sep: sd, vals: vals, unidad: rpUnidadSugerida(vals) };
  });
  return { ok:true, camps: tabla.map(function(r){ return r[0]||''; }), columnas: columnas };
}

function rpColumnaEnQq(col){
  var f = RP_UNIDAD[col.unidad].f;
  return col.vals.map(function(x){ return x==null ? null : Math.round(x*f*100)/100; });
}

// Carga lo leído en la grilla, con la unidad elegida en cada columna.
function rpAplicarPegado(p){
  RP.cultivos = p.columnas.map(function(c){ return c.nombre; });
  var qq = p.columnas.map(rpColumnaEnQq);
  RP.filas = p.camps.map(function(camp, k){
    return { camp: camp, v: qq.map(function(col){ return col[k]; }) };
  });
  // La serie nueva es del cliente: no hereda la marca de serie del departamento,
  // ni ceros confirmados, y el doble cultivo se vuelve a sugerir.
  RP.zonal = null;
  RP.cerosOk = [];
  RP.dobleSugerido = false;
  rpRenderGrilla(); rpRenderTodo();
  return { ok:true, msg:'Se cargaron '+RP.filas.length+' campañas y '+RP.cultivos.length+' cultivos.' };
}

// Pega y carga en un paso, con la unidad sugerida (sin vista previa).
function rpPegarDesdeTexto(texto){
  var p = rpAnalizarPegado(texto);
  if(!p.ok) return p;
  return rpAplicarPegado(p);
}

function rpRenderPegarPrev(){
  var box = document.getElementById('rp_pegar_prev');
  if(!box) return;
  var p = RP_PEGADO;
  if(!p){ box.style.display = 'none'; box.innerHTML = ''; return; }
  var conAviso = 0;
  var h = '<div class="rp-sub" style="margin-top:4px">Antes de cargar: revisá cómo se leyó cada columna</div>'
    + '<div class="rp-tabla-wrap"><table class="rp-tabla rp-prev"><thead><tr>'
    + '<th>Columna</th><th>Así vino</th><th>Unidad</th><th>Mediana<br><small>qq/ha</small></th>'
    + '<th>Rango<br><small>qq/ha</small></th><th>Avisos</th></tr></thead><tbody>';
  p.columnas.forEach(function(col, i){
    var qq = rpColumnaEnQq(col);
    var pos = qq.filter(function(x){ return x!=null && x>0; });
    var av = rpAvisosColumna(col.nombre, qq);
    if(av.length) conAviso++;
    var muestra = col.crudas.filter(function(c){ return c!==''; }).slice(0,3).map(rpEsc).join(' · ');
    var opts = Object.keys(RP_UNIDAD).map(function(k){
      return '<option value="'+k+'"'+(k===col.unidad?' selected':'')+'>'+RP_UNIDAD[k].txt+'</option>';
    }).join('');
    h += '<tr' + (av.length ? ' class="rp-prev-aviso"' : '') + '>'
      + '<td class="rp-nom">'+rpEsc(col.nombre)+'</td>'
      + '<td class="rp-prev-muestra">'+(muestra||'—')+'</td>'
      + '<td><select onchange="rpCambiarUnidadPegado('+i+',this.value)">'+opts+'</select></td>'
      + '<td>'+rpFmt(rpMediana(pos),1)+'</td>'
      + '<td>'+(pos.length ? rpFmt(Math.min.apply(null,pos),1)+' – '+rpFmt(Math.max.apply(null,pos),1) : '—')+'</td>'
      + '<td class="rp-prev-av">'+(av.length ? av.map(rpEsc).join('<br>') : '<span class="rp-prev-ok">OK</span>')+'</td>'
      + '</tr>';
  });
  h += '</tbody></table></div>';
  h += '<p class="rp-expl" style="margin-top:8px">'+p.camps.length+' campañas × '+p.columnas.length+' cultivos. '
    + 'La grilla trabaja en <b>qq/ha</b>: los kg/ha se dividen por 100 y las tn/ha se multiplican por 10. '
    + (conAviso ? '<b>Hay '+conAviso+' columna'+(conAviso>1?'s':'')+' con avisos</b>: revisá la unidad antes de cargar.' : 'Todo parece en orden.')
    + '</p>';
  h += '<div class="rp-pegar-acc">'
    + '<button class="rp-btn rp-btn-ok" onclick="rpConfirmarPegado()">Confirmar y cargar</button>'
    + '<button class="rp-btn" onclick="rpCancelarPegado()">Volver</button></div>';
  box.innerHTML = h;
  box.style.display = 'block';
}

function rpCambiarUnidadPegado(i, u){
  if(!RP_PEGADO || !RP_PEGADO.columnas[i] || !RP_UNIDAD[u]) return;
  RP_PEGADO.columnas[i].unidad = u;
  rpRenderPegarPrev();
}
function rpCancelarPegado(){
  RP_PEGADO = null;
  rpRenderPegarPrev();
}
function rpConfirmarPegado(){
  if(!RP_PEGADO) return;
  var r = rpAplicarPegado(RP_PEGADO);
  RP_PEGADO = null;
  rpRenderPegarPrev();
  var fb = document.getElementById('rp_pegar_fb');
  if(fb){ fb.textContent = r.msg; fb.className = 'rp-fb ok'; fb.style.display='block'; }
  var ta = document.getElementById('rp_pegar_ta'); if(ta) ta.value = '';
  setTimeout(function(){
    var b = document.getElementById('rp_pegar_box'); if(b) b.style.display = 'none';
    if(fb) fb.style.display = 'none';
  }, 1500);
}

function rpAbrirPegar(){
  var box = document.getElementById('rp_pegar_box');
  if(box) box.style.display = (box.style.display==='none') ? 'block' : 'none';
  RP_PEGADO = null;
  rpRenderPegarPrev();
}
function rpProcesarPegado(){
  var ta = document.getElementById('rp_pegar_ta');
  if(!ta) return;
  var fb = document.getElementById('rp_pegar_fb');
  var p = rpAnalizarPegado(ta.value);
  if(!p.ok){
    if(fb){ fb.textContent = p.msg; fb.className = 'rp-fb err'; fb.style.display='block'; }
    return;
  }
  if(fb) fb.style.display = 'none';
  RP_PEGADO = p;
  rpRenderPegarPrev();
}

/* ---------- Aviso de ceros y de valores fuera de rango ----------
   Vacío ≠ cero: una celda vacía es «ese año no se sembró» y un 0 es una
   pérdida total. Un 0 cargado por un cultivo que no se sembró infla mucho el
   riesgo y la pérdida esperada, sin ningún error a la vista. Cada 0 se
   pregunta: se vacía, o se confirma como pérdida total (y no se pregunta más). */
function rpClaveCero(fi, ci){ return String(RP.cultivos[ci]) + '|' + String((RP.filas[fi]||{}).camp); }
function rpCerosPendientes(){
  var ok = RP.cerosOk || [], out = [];
  RP.filas.forEach(function(f, fi){
    f.v.forEach(function(x, ci){
      if(x === 0 && ci < RP.cultivos.length && ok.indexOf(rpClaveCero(fi, ci)) < 0) out.push({ fi: fi, ci: ci });
    });
  });
  return out;
}
function rpTechoQq(nombre){ var n = rpNorm(nombre); return (n.indexOf('maiz')>=0 || n.indexOf('sorgo')>=0) ? 250 : 150; }

function rpRenderCeros(){
  var cont = document.getElementById('rp_ceros');
  if(!cont) return;
  var pend = rpCerosPendientes();
  var altos = [];
  RP.filas.forEach(function(f){
    f.v.forEach(function(x, ci){
      if(ci < RP.cultivos.length && x != null && x > rpTechoQq(RP.cultivos[ci])) altos.push(RP.cultivos[ci] + ' ' + f.camp + ': ' + rpFmt(x, 0));
    });
  });
  if(!pend.length && !altos.length){ cont.innerHTML = ''; return; }
  var h = '<div class="rp-avisos">';
  if(pend.length){
    h += '<div class="rp-aviso rp-ceros">⚠ <b>' + (pend.length===1 ? 'Hay una celda en 0' : 'Hay '+pend.length+' celdas en 0') + '.</b> '
      + 'Un 0 cuenta como <b>pérdida total</b>. Si ese año no se sembró, la celda va vacía.'
      + '<div class="rp-ceros-lista">';
    pend.forEach(function(p){
      h += '<span class="rp-cero"><span>' + rpEsc(RP.cultivos[p.ci]) + ' · ' + rpEsc(RP.filas[p.fi].camp || 'sin campaña') + '</span>'
        + '<button class="rp-mini" onclick="rpVaciarCero('+p.fi+','+p.ci+')">No se sembró</button>'
        + '<button class="rp-mini" onclick="rpConfirmarCero('+p.fi+','+p.ci+')">Fue pérdida total</button></span>';
    });
    h += '</div>';
    if(pend.length > 1) h += '<button class="rp-mini" onclick="rpVaciarCeros()">Vaciar todas: no se sembraron</button>';
    h += '</div>';
  }
  if(altos.length){
    h += '<div class="rp-aviso">⚠ Valores fuera de rango para una grilla en qq/ha: '
      + altos.slice(0, 6).map(rpEsc).join(' · ') + (altos.length > 6 ? ' y ' + (altos.length-6) + ' más' : '')
      + '. Si están en kg/ha, dividilos por 100.</div>';
  }
  h += '</div>';
  cont.innerHTML = h;
}
function rpVaciarCero(fi, ci){
  if(RP.filas[fi] && RP.filas[fi].v[ci] === 0) RP.filas[fi].v[ci] = null;
  rpRenderGrilla(); rpRenderTodo();
}
function rpVaciarCeros(){
  rpCerosPendientes().forEach(function(p){ RP.filas[p.fi].v[p.ci] = null; });
  rpRenderGrilla(); rpRenderTodo();
}
function rpConfirmarCero(fi, ci){
  if(!RP.cerosOk) RP.cerosOk = [];
  var k = rpClaveCero(fi, ci);
  if(RP.cerosOk.indexOf(k) < 0) RP.cerosOk.push(k);
  rpRenderCeros();
}

/* ============================================================
   RINDES POR CAMPAÑA — gráfico de puntos (campaña × qq/ha)
   ------------------------------------------------------------
   Todos los cultivos juntos, cada uno con su color en orden fijo
   por columna (paleta categórica validada contra el fondo de la
   tarjeta, #1a3349). En un gráfico de puntos cualquier par de
   colores puede quedar junto, y con daltonismo más de tres colores
   no alcanzan: por eso cada columna lleva además una forma, elegida
   para que no compartan forma los pares que se confunden (medidos
   con el validador de paleta): azul–violeta; naranja con amarillo,
   magenta, verde y rojo; aqua con magenta, verde y rojo; amarillo
   con verde y rojo; magenta–rojo y verde–rojo. De la novena columna
   en adelante los colores se repiten con la marca hueca.
   La leyenda prende y apaga cultivos (no se guarda); al pasar el
   mouse se resalta un cultivo y se unen sus puntos, cortando la
   línea donde falta una campaña. Los puntos se corren apenas a los
   costados dentro de su campaña para que no se tapen.
   ============================================================ */
var RP_SERIE_COLOR = ['#338ced','#e76624','#00a888','#d28e05','#e24d8b','#0aac23','#9887ef','#eb6263'];
var RP_SERIE_FORMA = ['circulo','cuadrado','cuadrado','rombo','triangulo','triangulo','cuadrado','circulo'];
var RP_FONDO = '#1a3349';      // superficie de la tarjeta: anillo de los puntos y relleno de las marcas huecas

function rpSerieEstilo(ci){
  return { color: RP_SERIE_COLOR[ci % 8], forma: RP_SERIE_FORMA[ci % 8], hueca: Math.floor(ci / 8) % 2 === 1 };
}

// Una marca: círculo, cuadrado, rombo o triángulo, de área parecida.
function rpMarca(est, x, y, r, conAnillo){
  function n(v){ return v.toFixed(1); }
  var a = est.hueca
    ? ' fill="' + RP_FONDO + '" stroke="' + est.color + '" stroke-width="2"'
    : ' fill="' + est.color + '"' + (conAnillo ? ' stroke="' + RP_FONDO + '" stroke-width="3.5" paint-order="stroke"' : '');
  if(est.forma === 'cuadrado'){
    var s = 1.77 * r;
    return '<rect x="' + n(x - s/2) + '" y="' + n(y - s/2) + '" width="' + n(s) + '" height="' + n(s) + '" rx="1"' + a + '/>';
  }
  if(est.forma === 'rombo'){
    var d = 1.3 * r;
    return '<path d="M' + n(x) + ',' + n(y - d) + 'L' + n(x + d) + ',' + n(y) + 'L' + n(x) + ',' + n(y + d) + 'L' + n(x - d) + ',' + n(y) + 'Z"' + a + '/>';
  }
  if(est.forma === 'triangulo'){
    var l = 2.69 * r, h = 0.866 * l;
    return '<path d="M' + n(x) + ',' + n(y - 2*h/3) + 'L' + n(x + l/2) + ',' + n(y + h/3) + 'L' + n(x - l/2) + ',' + n(y + h/3) + 'Z"' + a + '/>';
  }
  return '<circle cx="' + n(x) + '" cy="' + n(y) + '" r="' + n(r) + '"' + a + '/>';
}
function rpMuestra(ci){
  return '<svg class="rp-muestra" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">'
    + rpMarca(rpSerieEstilo(ci), 7, 7, 4.2, false) + '</svg>';
}

// Escala «redonda» para el eje: paso de 1, 2, 2,5 o 5 por potencia de 10.
function rpEscalaNice(max){
  if(!(max > 0)) return { max: 10, paso: 2 };
  var bruto = max / 5, pot = Math.pow(10, Math.floor(Math.log(bruto) / Math.LN10)), r = bruto / pot;
  var paso = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * pot;
  return { max: Math.ceil(max / paso - 1e-9) * paso, paso: paso };
}

function rpRenderHistorico(){
  var cont = document.getElementById('rp_hist');
  if(!cont) return;
  var ocultas = RP._histOcultas || (RP._histOcultas = {});
  var pts = [], sinCamp = 0, aMin = Infinity, aMax = -Infinity, vMax = 0, vMin = 0;
  RP.filas.forEach(function(f, fi){
    var a = rpAnioCamp(f.camp);
    f.v.forEach(function(v, ci){
      if(ci >= RP.cultivos.length || v == null || !isFinite(v)) return;
      if(a == null){ sinCamp++; return; }
      pts.push({ fi: fi, ci: ci, a: a, v: v });
      if(a < aMin) aMin = a;
      if(a > aMax) aMax = a;
      if(v > vMax) vMax = v;
      if(v < vMin) vMin = v;
    });
  });
  var h = '<div class="rp-sub">Rindes por campaña (qq/ha)</div>';
  if(!pts.length){
    RP._hist = null;
    cont.innerHTML = h + '<div class="rp-vacio">Cuando cargues rindes en la grilla, acá vas a ver cada campaña como un punto.</div>'
      + (sinCamp ? '<p class="rp-hint">Hay rindes cargados, pero su campaña no tiene el formato 23/24.</p>' : '');
    return;
  }

  var W = 1000, H = 300, mL = 46, mR = 14, mT = 14, mB = 34;
  var nA = aMax - aMin + 1, banda = (W - mL - mR) / nA;
  var esc = rpEscalaNice(vMax * 1.04);
  var y0 = vMin < 0 ? -Math.ceil(-vMin / esc.paso) * esc.paso : 0;
  function X(a){ return mL + (a - aMin + 0.5) * banda; }
  function Y(v){ return H - mB - (v - y0) / (esc.max - y0) * (H - mT - mB); }
  var m = RP.cultivos.length, corr = Math.min(7, banda * 0.6 / Math.max(1, m));
  function DX(ci){ return (ci - (m - 1) / 2) * corr; }

  var s = '', t, a;
  for(t = y0; t <= esc.max + 1e-9; t += esc.paso){
    var yy = Y(t).toFixed(1);
    s += '<line x1="' + mL + '" x2="' + (W - mR) + '" y1="' + yy + '" y2="' + yy + '" class="' + (Math.abs(t) < 1e-9 ? 'rp-g-eje' : 'rp-g-grid') + '"/>'
      +  '<text x="' + (mL - 8) + '" y="' + (Y(t) + 3.5).toFixed(1) + '" class="rp-g-tick" text-anchor="end">' + rpFmt(t, esc.paso % 1 ? 1 : 0) + '</text>';
  }
  var cada = [1, 2, 5, 10].filter(function(c){ return banda * c >= 46; })[0] || 10;
  for(a = aMin; a <= aMax; a++){
    var xx = X(a).toFixed(1);
    s += '<line x1="' + xx + '" x2="' + xx + '" y1="' + (H - mB) + '" y2="' + (H - mB + 4) + '" class="rp-g-eje"/>';
    if(a % cada === 0 || nA === 1) s += '<text x="' + xx + '" y="' + (H - mB + 17) + '" class="rp-g-tick" text-anchor="middle">' + rpCampTxt(a) + '</text>';
  }

  var porSerie = {};
  pts.forEach(function(p){ (porSerie[p.ci] = porSerie[p.ci] || []).push(p); });
  var visibles = [], nSeries = 0;
  RP.cultivos.forEach(function(nom, ci){
    var ps = porSerie[ci];
    if(!ps) return;
    nSeries++;
    if(ocultas[nom]) return;
    var est = rpSerieEstilo(ci), lin = '', prev = null;
    ps.sort(function(p, q){ return p.a - q.a; });
    ps.forEach(function(p){
      p.x = X(p.a) + DX(ci); p.y = Y(p.v);
      lin += (prev != null && p.a - prev <= 1 ? 'L' : 'M') + p.x.toFixed(1) + ',' + p.y.toFixed(1);
      prev = p.a;
    });
    s += '<g class="rp-hist-s" data-ci="' + ci + '">'
      +  '<path class="rp-hist-lin" d="' + lin + '" fill="none" stroke="' + est.color + '" stroke-width="1.5" stroke-opacity=".65" stroke-linejoin="round"/>';
    ps.forEach(function(p){ s += rpMarca(est, p.x, p.y, 4.5, true); visibles.push(p); });
    s += '</g>';
  });

  var ley = '<div class="rp-hist-ley" role="group" aria-label="Cultivos del gráfico">';
  RP.cultivos.forEach(function(nom, ci){
    if(!porSerie[ci]) return;
    var off = !!ocultas[nom];
    ley += '<button type="button" class="rp-hist-item' + (off ? ' off' : '') + '" data-ci="' + ci + '" aria-pressed="' + (!off) + '"'
      +  ' onclick="rpHistAlternar(' + ci + ')" onmouseenter="rpHistFoco(' + ci + ')" onmouseleave="rpHistFoco(null)"'
      +  ' onfocus="rpHistFoco(' + ci + ')" onblur="rpHistFoco(null)" title="' + (off ? 'Mostrar' : 'Ocultar') + ' en el gráfico">'
      +  rpMuestra(ci) + '<span>' + rpEsc(nom || 'Sin nombre') + (rpEsZonal(nom) ? ' · depto' : '') + '</span></button>';
  });
  ley += '</div>';

  var desc = 'Rindes de ' + nSeries + (nSeries === 1 ? ' cultivo' : ' cultivos') + ' entre ' + rpCampTxt(aMin) + ' y ' + rpCampTxt(aMax);
  h += ley
    +  '<div class="rp-graf-caja"><div class="rp-graf-scroll" onmousemove="rpHistMover(event)" onmouseleave="rpHistSalir()">'
    +  '<svg class="rp-hist-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + rpEsc(desc) + '">'
    +  s + '<g class="rp-hist-hover"></g></svg></div><div class="rp-tip" style="display:none"></div></div>'
    +  '<p class="rp-hint">Cada punto es el rinde de un cultivo en una campaña; los valores están en la grilla de arriba. '
    +  'Tocá un cultivo en la leyenda para ocultarlo o mostrarlo; al pasar el mouse, se resalta y se unen sus puntos.'
    +  (sinCamp ? ' ' + sinCamp + (sinCamp === 1 ? ' rinde no aparece porque su campaña' : ' rindes no aparecen porque su campaña') + ' no tiene el formato 23/24.' : '')
    +  '</p>';
  cont.innerHTML = h;
  RP._hist = { W: W, pts: visibles };
}

function rpHistAlternar(ci){
  var nom = RP.cultivos[ci];
  if(nom == null) return;
  var oc = RP._histOcultas || (RP._histOcultas = {});
  if(oc[nom]) delete oc[nom]; else oc[nom] = true;
  rpRenderHistorico();
  var b = document.querySelector('#rp_hist .rp-hist-item[data-ci="' + ci + '"]');
  if(b) b.focus();
}

// Resalta un cultivo (los demás quedan tenues) y une sus puntos; null lo apaga.
function rpHistFoco(ci){
  var svg = document.querySelector('#rp_hist .rp-hist-svg');
  if(!svg) return;
  var gs = svg.querySelectorAll('.rp-hist-s'), hay = false;
  for(var i = 0; i < gs.length; i++){
    var on = ci != null && gs[i].getAttribute('data-ci') === String(ci);
    gs[i].classList.toggle('on', on);
    if(on) hay = true;
  }
  svg.classList.toggle('rp-foco', hay);
}

// Tooltip: busca el punto más cercano al puntero (hasta 16 px de pantalla).
function rpHistMover(ev){
  var D = RP._hist;
  if(!D || !D.pts.length) return;
  var svg = ev.currentTarget.querySelector('svg'), caja = ev.currentTarget.parentNode;
  var r = svg.getBoundingClientRect();
  if(!r.width) return;
  var k = D.W / r.width, x = (ev.clientX - r.left) * k, y = (ev.clientY - r.top) * k;
  var mejor = null, dMin = 16 * k;
  D.pts.forEach(function(p){
    var d = Math.sqrt((p.x - x)*(p.x - x) + (p.y - y)*(p.y - y));
    if(d < dMin){ dMin = d; mejor = p; }
  });
  if(!mejor){ rpHistSalir(); return; }
  svg.querySelector('.rp-hist-hover').innerHTML = '<circle cx="' + mejor.x.toFixed(1) + '" cy="' + mejor.y.toFixed(1)
    + '" r="9.5" fill="none" stroke="#dce8f5" stroke-width="1.5"/>';
  rpHistFoco(mejor.ci);
  var tip = caja.querySelector('.rp-tip');
  tip.textContent = '';
  var b = document.createElement('b');
  b.textContent = rpFmt(mejor.v, 1) + ' qq/ha';
  tip.appendChild(b);
  var fila = document.createElement('div');
  fila.className = 'rp-tip-fila';
  fila.innerHTML = rpMuestra(mejor.ci);
  var txt = document.createElement('span');
  var camp = RP.filas[mejor.fi] ? RP.filas[mejor.fi].camp : rpCampTxt(mejor.a);
  txt.textContent = (RP.cultivos[mejor.ci] || 'Sin nombre') + ' · ' + camp;
  fila.appendChild(txt);
  tip.appendChild(fila);
  rpTipUbicar(tip, caja, ev);
}
function rpHistSalir(){
  var cont = document.getElementById('rp_hist');
  if(!cont) return;
  var capa = cont.querySelector('.rp-hist-hover');
  if(capa) capa.innerHTML = '';
  rpTipOcultar(cont.querySelector('.rp-graf-caja'));
  rpHistFoco(null);
}

// Ubica el tooltip junto al puntero sin salirse de su caja.
function rpTipUbicar(tip, caja, ev){
  tip.style.display = 'block';
  var c = caja.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  var x = ev.clientX - c.left + 14, y = ev.clientY - c.top - h - 10;
  if(x + w > c.width - 4) x = ev.clientX - c.left - w - 14;
  if(x < 4) x = 4;
  if(y < 4) y = ev.clientY - c.top + 18;
  tip.style.left = Math.round(x) + 'px';
  tip.style.top = Math.round(y) + 'px';
}
function rpTipOcultar(caja){
  var t = caja && caja.querySelector('.rp-tip');
  if(t) t.style.display = 'none';
}

/* ============================================================
   PASO 2 — Tabla de riesgo individual por cultivo
   ============================================================ */

// Serie de rindes de un cultivo (por índice de columna), en orden de campaña.
function rpSerie(ci){
  return RP.filas.map(function(f){ return f.v[ci]; });
}

function rpFmt(x, dec){
  if(x==null || !isFinite(x)) return '—';
  return Number(x).toLocaleString('es-AR',{minimumFractionDigits:dec,maximumFractionDigits:dec});
}

function rpRenderRiesgo(){
  var cont = document.getElementById('rp_riesgo');
  if(!cont) return;

  var conDato = RP.cultivos.map(function(c,i){
    return { nombre:c, i:i, serie:rpSerie(i), n:rpCount(rpSerie(i)) };
  });
  var validos = conDato.filter(function(x){ return x.n>=2; });

  if(!validos.length){
    cont.innerHTML = '<div class="rp-vacio">Cargá al menos 2 campañas con rinde para ver el análisis de riesgo.</div>';
    return;
  }

  var h = '<div class="rp-sub">Riesgo individual por cultivo</div>';
  h += '<div class="rp-tabla-wrap"><table class="rp-tabla rp-tabla-riesgo"><thead><tr>'
    +  '<th>Cultivo</th><th>Campañas</th><th>Media<br><small>qq/ha</small></th><th>Media<br><small>tn/ha</small></th>'
    +  '<th>Desvío<br><small>qq/ha</small></th><th>Variabilidad<br><small>CV</small></th>'
    +  '<th>P10<br><small>qq/ha</small></th><th>CVaR 10%<br><small>qq/ha</small></th>'
    +  '<th>Peor campaña<br><small>vs media</small></th><th>Campañas malas<br><small>&lt;80% media</small></th><th>Riesgo</th>'
    +  '</tr></thead><tbody>';

  conDato.forEach(function(x){
    if(x.n<2){
      h += '<tr class="rp-sin"><td>'+x.nombre+'</td><td>'+x.n+'</td>'
        +  '<td colspan="9" class="rp-sin-txt">Necesita al menos 2 campañas con dato</td></tr>';
      return;
    }
    var r = rpRiesgoIndividual(x.serie);
    var clase = r.nivelCV==='Bajo' ? 'rp-bajo' : (r.nivelCV==='Medio' ? 'rp-medio' : 'rp-alto');
    h += '<tr>'
      + '<td class="rp-nom">'+x.nombre+'</td>'
      + '<td>'+r.n+'</td>'
      + '<td>'+rpFmt(r.mediaQq,1)+'</td>'
      + '<td>'+rpFmt(r.mediaTn,2)+'</td>'
      + '<td>'+rpFmt(r.desvio,1)+'</td>'
      + '<td>'+rpFmt(r.cv*100,1)+'%</td>'
      + '<td>'+rpFmt(r.p10,1)+'</td>'
      + '<td>'+rpFmt(r.cvar,1)+'</td>'
      + '<td class="'+(r.peorVsMedia<-0.5?'rp-neg':'')+'">'+rpFmt(r.peorVsMedia*100,0)+'%</td>'
      + '<td>'+rpFmt(r.freqMalas*100,0)+'%</td>'
      + '<td><span class="rp-chip '+clase+'">'+r.nivelCV+'</span></td>'
      + '</tr>';
  });
  h += '</tbody></table></div>';

  // Avisos de robustez
  var avisos = [];
  var pocos = conDato.filter(function(x){ return x.n>0 && x.n<10; });
  if(pocos.length){
    avisos.push('Con pocas campañas las estimaciones son poco robustas: '
      + pocos.map(function(x){ return x.nombre+' ('+x.n+')'; }).join(', ')
      + '. Cargá más años para mejorar el análisis.');
  }
  var sinDato = conDato.filter(function(x){ return x.n===0; });
  if(sinDato.length){
    avisos.push('Sin datos cargados: ' + sinDato.map(function(x){ return x.nombre; }).join(', ') + '.');
  }
  var maxN = Math.max.apply(null, conDato.map(function(x){ return x.n; }));
  if(maxN>0 && maxN<15){
    avisos.push('Tenés '+maxN+' campañas como máximo. Con 15 o más, las medidas de riesgo de cola (P10, CVaR) ganan precisión.');
  }
  if(avisos.length){
    h += '<div class="rp-avisos">' + avisos.map(function(a){ return '<div class="rp-aviso">⚠ '+a+'</div>'; }).join('') + '</div>';
  }

  // Glosario corto
  h += '<div class="rp-glosario">'
    + '<b>Cómo leerlo.</b> <b>CV</b> (coeficiente de variación): cuánto varía el rinde respecto de su media; más alto, más incierto. '
    + '<b>P10</b>: el rinde que solo se perfora en 1 de cada 10 campañas. '
    + '<b>CVaR 10%</b>: el rinde promedio de ese 10% de peores campañas. '
    + 'Referencia de riesgo por CV: bajo &lt;25%, medio 25–35%, alto &gt;35%.'
    + '</div>';

  cont.innerHTML = h;
}

/* ---------- Apertura del módulo ---------- */
function rpInitSiHaceFalta(){
  if(typeof rpzInit === 'function') rpzInit();   // catálogo de provincias (una sola vez)
  if(RP.init) return; RP.init = true;
  if(!RP.filas.length) rpSembrarFilas(10);
  rpRenderGrilla();
  rpRenderTodo();
  if(typeof rpListar==='function') rpListar();
}
function abrirRiesgoProductivo(){
  var cont = document.getElementById('rp-contenido');
  if(!cont) return;
  // Del tamaño del Panel BCRA (botón MACRO): hasta 1240 × 900, sin pasarse
  // del 96% del ancho ni del 92% del alto de la pantalla.
  FloatWin.abrir('riesgo-productivo', {
    titulo: 'Análisis estadístico de riesgo productivo',
    contenidoEl: cont,
    ancho: Math.min(1240, Math.round(window.innerWidth * 0.96)),
    alto: Math.min(900, Math.round(window.innerHeight * 0.92))
  });
  rpInitSiHaceFalta();
}



/* ============================================================
   PASO 3 — Matriz de correlaciones (pares completos + avisos)
   ============================================================ */

// Cultivos con datos suficientes para el análisis conjunto.
function rpCultivosValidos(){
  return RP.cultivos.map(function(c,i){
    return { nombre:c, i:i, serie:rpSerie(i), n:rpCount(rpSerie(i)) };
  }).filter(function(x){ return x.n>=3; });
}

// Shocks de cada cultivo válido (rinde/media - 1).
function rpShocksValidos(){
  return rpCultivosValidos().map(function(x){ return { nombre:x.nombre, s:rpShocks(x.serie) }; });
}

function rpRenderCorrelaciones(){
  var cont = document.getElementById('rp_correl');
  if(!cont) return;
  var vs = rpShocksValidos();
  if(vs.length<2){
    cont.innerHTML = '<div class="rp-vacio">Se necesitan al menos 2 cultivos con 3 o más campañas para medir cómo se relacionan entre sí.</div>';
    return;
  }
  var mat = rpMatrizCov(vs.map(function(v){ return v.s; }));

  var h = '<div class="rp-sub">¿Los cultivos fallan juntos?</div>';
  h += '<p class="rp-expl">La correlación muestra si dos cultivos tienen años buenos y malos <b>al mismo tiempo</b>. '
    +  'Cerca de <b>+1</b>: se mueven juntos (no diversifican). Cerca de <b>0</b> o negativo: cuando uno falla el otro puede compensar (diversifica).</p>';
  h += '<div class="rp-tabla-wrap"><table class="rp-tabla rp-matriz"><thead><tr><th></th>';
  vs.forEach(function(v){ h += '<th>'+v.nombre+'</th>'; });
  h += '</tr></thead><tbody>';
  vs.forEach(function(va,i){
    h += '<tr><th class="rp-nom">'+va.nombre+'</th>';
    vs.forEach(function(vb,j){
      if(i===j){ h += '<td class="rp-diag">—</td>'; return; }
      var corr = rpCorrel(va.s, vb.s);
      var n = mat.comunes[i][j];
      var cls = !isFinite(corr) ? '' : (corr>0.6 ? 'rp-corr-alta' : (corr<0.2 ? 'rp-corr-baja' : 'rp-corr-media'));
      var pocos = n<10 ? ' rp-corr-pocos' : '';
      h += '<td class="'+cls+pocos+'" title="'+n+' campañas comparables">'
        +  (isFinite(corr)? rpFmt(corr,2) : '—')
        +  '<small>'+n+' camp.</small></td>';
    });
    h += '</tr>';
  });
  h += '</tbody></table></div>';

  // Avisos por pares con pocas campañas comunes
  var flojos = [];
  for(var i=0;i<vs.length;i++) for(var j=i+1;j<vs.length;j++){
    if(mat.comunes[i][j] < 10) flojos.push(vs[i].nombre+' vs '+vs[j].nombre+' ('+mat.comunes[i][j]+')');
  }
  if(flojos.length){
    h += '<div class="rp-avisos"><div class="rp-aviso">⚠ Pocas campañas comparables en: '+flojos.join(', ')
      +  '. La relación entre esos cultivos es poco confiable; cargá más años en común para mejorarla.</div></div>';
  }
  h += '<div class="rp-glosario"><b>Leé el color:</b> <span class="rp-chip rp-corr-alta">alta</span> se mueven juntos · '
    +  '<span class="rp-chip rp-corr-media">media</span> relación parcial · '
    +  '<span class="rp-chip rp-corr-baja">baja</span> diversifican bien. El número chico es cuántas campañas se pudieron comparar.</div>';
  cont.innerHTML = h;
}

/* ============================================================
   PASO 4 — Optimizador: cartera de mínima varianza
   ============================================================ */
function rpCalcularOptimo(){
  var vs = rpShocksValidos();
  RP.optimoExcluidos = [];
  if(vs.length<2) return null;
  var mat = rpMatrizCov(vs.map(function(v){ return v.s; }));
  // Una columna sin campañas en común con alguna otra deja una covarianza sin
  // dato. Antes eso dejaba sin óptimo a todo el análisis (y el panel seguía
  // mostrando y guardando el óptimo anterior). Ahora sale del cálculo la
  // columna con más cruces sin dato, de a una, y se avisa cuáles salieron.
  var excl = [];
  while(vs.length >= 2){
    var peor = -1, iPeor = -1;
    mat.cov.forEach(function(fila, i){
      var malos = fila.filter(function(x){ return !isFinite(x); }).length;
      if(malos > peor || (malos === peor && malos > 0 && rpCount(vs[i].s) < rpCount(vs[iPeor].s))){ peor = malos; iPeor = i; }
    });
    if(peor <= 0) break;
    excl.push(vs[iPeor].nombre);
    vs.splice(iPeor, 1);
    mat = rpMatrizCov(vs.map(function(v){ return v.s; }));
  }
  RP.optimoExcluidos = excl;
  if(vs.length < 2) return null;
  var nombres = vs.map(function(v){ return v.nombre; });
  var rep = rpReparaPSD(mat.cov);                  // matriz válida (si ya lo era, la misma)
  var restr = rpRestriccionesDoble(nombres);       // segunda ≤ invierno del mismo campo
  var pesos = rpMinVarianzaLongOnly(rep.cov, restr);   // 0%-100% por cultivo
  if(!pesos) return null;
  return { nombres: nombres, pesos: pesos, cov: rep.cov,
           riesgo: rpRiesgoCartera(pesos, rep.cov), comunes: mat.comunes,
           excluidos: excl, reparada: rep.reparada,
           restricciones: restr.map(function(r){
             return { segunda: r.seg.map(function(s){ return nombres[s]; }), invierno: nombres[r.inv] };
           }) };
}

function rpRenderOptimo(){
  var cont = document.getElementById('rp_optimo');
  if(!cont) return;
  var o = rpCalcularOptimo();
  // Si no hay óptimo, no queda uno viejo: el planteo y el guardado usaban
  // RP.optimo aunque ya no correspondiera a la grilla.
  RP.optimo = o;
  if(!o){
    var fuera = RP.optimoExcluidos || [];
    cont.innerHTML = '<div class="rp-vacio">Se necesitan al menos 2 cultivos con 3 o más campañas, y con campañas en común entre sí, para calcular la combinación de menor riesgo.'
      + (fuera.length ? '<br>Sin campañas en común con el resto: ' + fuera.map(rpEsc).join(', ') + '.' : '')
      + '</div>';
    return;
  }

  var h = '<div class="rp-sub">Combinación de menor riesgo</div>';
  h += '<p class="rp-expl">Esta es la distribución de hectáreas que <b>menos variabilidad de rinde</b> habría tenido según tu historia, '
    +  'con cada cultivo entre 0% y 100%'
    +  (o.restricciones.length ? ' y <b>lo de segunda nunca por encima del cultivo de invierno sobre el que se siembra</b>' : '')
    +  '. Es un resultado estadístico: no considera rotación, precios, contratos ni límites agronómicos.</p>';
  h += '<div class="rp-opt-grid">';
  o.nombres.forEach(function(n,i){
    var pct = o.pesos[i]*100;
    var ancho = Math.max(0, Math.min(100, pct));
    h += '<div class="rp-opt-row">'
      +  '<span class="rp-opt-nom">'+n+'</span>'
      +  '<div class="rp-opt-bar"><div class="rp-opt-fill'+(pct<0?' rp-opt-neg':'')+'" style="width:'+Math.abs(ancho)+'%"></div></div>'
      +  '<span class="rp-opt-pct'+(pct<0?' rp-neg':'')+'">'+rpFmt(pct,1)+'%</span>'
      +  '</div>';
  });
  h += '</div>';
  // Nunca un «0,0%»: si la variabilidad conjunta da prácticamente cero, es que
  // la historia en común no alcanza para medirla, no que el riesgo desaparezca.
  var sinMedida = !(o.riesgo >= 0.0005);
  h += '<div class="rp-opt-resumen">Variabilidad de la cartera óptima: <b>'
    +  (sinMedida ? 'no se puede medir' : rpFmt(o.riesgo*100,1)+'%') + '</b> '
    +  '<small>(desvío del rinde conjunto respecto de su media)</small></div>';
  // Si el modelo concentra casi todo en un cultivo, conviene explicar por qué.
  var maxPeso = Math.max.apply(null, o.pesos);
  var iMax = o.pesos.indexOf(maxPeso);
  var enCero = o.pesos.filter(function(w){ return w < 0.005; }).length;
  if(maxPeso > 0.85){
    h += '<div class="rp-avisos"><div class="rp-aviso">⚠ El modelo concentra casi todo en <b>'+o.nombres[iMax]+'</b>. '
      +  'Eso suele pasar cuando tus cultivos tienen años buenos y malos muy parecidos (mirá la tabla de arriba): si todos fallan juntos, '
      +  'repartir hectáreas no baja el riesgo y el modelo elige el más estable. '
      +  '<b>No lo tomes como una recomendación de sembrar un solo cultivo</b>: la rotación, los precios y los contratos pesan igual o más.</div></div>';
  } else if(enCero){
    h += '<div class="rp-avisos"><div class="rp-aviso">⚠ Algunos cultivos quedan en 0%: según tu historia no ayudan a bajar la variabilidad del conjunto. '
      +  'Puede que igual convengan por precio, rotación o logística.</div></div>';
  }
  var notas = [];
  if(sinMedida){
    notas.push('La historia que tienen en común tus cultivos no alcanza para medir la variabilidad del conjunto. '
      + 'Cargá más campañas en las que estén todos.');
  }
  if(o.excluidos.length){
    notas.push('Quedan afuera de este cálculo, porque no tienen campañas en común con algún otro cultivo: <b>'
      + o.excluidos.map(rpEsc).join(', ') + '</b>. Cargá años en común para sumarlos.');
  }
  if(o.reparada){
    notas.push('Algunos cultivos tienen pocas campañas en común, y sus relaciones medidas de a pares no cerraban entre sí. '
      + 'Se ajustaron a la combinación coherente más cercana, sin cambiar la variabilidad de cada cultivo. '
      + 'El resultado es aproximado: con más años en común mejora.');
  }
  if(notas.length){
    h += '<div class="rp-avisos">' + notas.map(function(t){ return '<div class="rp-aviso">⚠ '+t+'</div>'; }).join('') + '</div>';
  }
  if(o.restricciones.length){
    h += '<div class="rp-doble-info"><b>Doble cultivo respetado:</b> '
      + o.restricciones.map(function(r){
          return r.segunda.map(rpEsc).join(' + ') + ' no supera a ' + rpEsc(r.invierno);
        }).join(' · ')
      + '.</div>';
  }
  cont.innerHTML = h;
}

/* ============================================================
   PASO 5 — Simulador de planteo (hectáreas del usuario)
   ============================================================ */

// ── Doble cultivo: el cultivo de invierno comparte lote con uno de verano ──
// (trigo/cebada + soja o maíz de segunda). Sin esto se contarían dos veces
// las mismas hectáreas: 100 soja 1ª + 100 soja 2ª + 100 trigo son 200 ha, no 300.
var RP_INVIERNO = ['trigo','cebada','avena','centeno','colza','canola','carinata','arveja','garbanzo','lenteja','vicia'];

// Nombre en minúsculas y sin tildes: «Maíz tardío» y «MAIZ TARDIO» se leen igual.
function rpNorm(nombre){
  return String(nombre||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
}
function rpEsInvierno(nombre){
  var n = rpNorm(nombre);
  return RP_INVIERNO.some(function(c){ return n.indexOf(c)>=0; });
}
// «segunda», «2da», «2a», «2ª», «2°», «2º», «2 do»…
function rpEsDeSegunda(nombre){
  var n = rpNorm(nombre);
  return n.indexOf('segunda')>=0 || /(^|[^0-9])2\s*(da|do|a|o|ª|º|°)(?![a-z])/.test(n);
}

// Campo o ambiente de una columna: lo que queda del nombre al sacar el cultivo
// y la época. «SOJA 2° NORTE» → «norte», «Trigo A1» → «a1», «Soja de primera» → «».
var RP_PALABRAS_CULTIVO = ['soja','maiz','trigo','cebada','avena','centeno','colza','canola','carinata',
  'girasol','sorgo','mani','arveja','garbanzo','lenteja','algodon','arroz','poroto','lino','alpiste',
  'mijo','cartamo','vicia','cervecera','forrajera','candeal','de','y','/','-'];
var RP_PALABRAS_EPOCA = /^(primera|segunda|temprano|temprana|tardio|tardia|tard|tdo|temp|1|2|1ra|2da|1a|2a|1o|2o|1do|2do|ra|da|1ª|2ª|1º|2º|1°|2°|ª|º|°)$/;
function rpCampoDe(nombre){
  return rpNorm(nombre).split(/\s+/).filter(function(t){
    return t && RP_PALABRAS_CULTIVO.indexOf(t)<0 && !RP_PALABRAS_EPOCA.test(t);
  }).join(' ');
}

// Sugiere sobre qué cultivo de invierno va un cultivo de segunda.
// La soja y el maíz DE SEGUNDA se siembran sobre el trigo (o cebada) ya cosechado.
// Ojo: "maíz tardío" NO es maíz de segunda — ese va en lote propio.
// Con columnas por campo, se busca el invierno del MISMO campo: la soja de
// segunda de un campo no puede ir sobre el trigo de otro.
function rpSocioSugerido(nombreSegunda){
  var inv = RP.cultivos.filter(function(c){ return rpEsInvierno(c); });
  var campo = rpCampoDe(nombreSegunda);
  if(campo){
    var mismo = inv.filter(function(c){ return rpCampoDe(c)===campo; });
    inv = mismo.length ? mismo : inv.filter(function(c){ return !rpCampoDe(c); });
  }
  var trigo = inv.find(function(c){ return rpNorm(c).indexOf('trigo')>=0; });
  return trigo || (inv.length ? inv[0] : '');
}

// Un par de doble cultivo tiene sentido solo como segunda → invierno. Hay
// análisis viejos con la clave al revés ({"Trigo":"Soja 2da"}); se ignoran para
// no contar dos veces el solape ni restringir el óptimo al revés.
function rpParDobleValido(seg, inv){
  return !!(inv && inv!==seg && rpEsDeSegunda(seg) && !rpEsInvierno(seg) && rpEsInvierno(inv));
}

// Completa la sugerencia de doble cultivo para los de segunda que no tienen
// una elección guardada. «Lote propio» queda guardado como '' y se respeta.
function rpSugerirDoble(){
  if(!RP.doble) RP.doble = {};
  if(RP.dobleSugerido) return;
  var vs = rpCultivosValidos();
  if(!vs.length) return;
  RP.dobleSugerido = true;
  vs.forEach(function(v){
    if(rpEsDeSegunda(v.nombre) && !rpEsInvierno(v.nombre) && RP.doble[v.nombre]===undefined){
      var socio = rpSocioSugerido(v.nombre);
      if(socio) RP.doble[v.nombre] = socio;
    }
  });
}

// Restricciones de doble cultivo para el óptimo, sobre las columnas que entran
// al cálculo: [{ seg:[índices de segunda], inv:índice del invierno }].
function rpRestriccionesDoble(nombres){
  var doble = RP.doble || {}, porInv = {};
  nombres.forEach(function(n, i){
    var inv = doble[n];
    if(!rpParDobleValido(n, inv)) return;
    var j = nombres.indexOf(inv);
    if(j < 0) return;                 // el invierno no entra al cálculo
    (porInv[j] = porInv[j] || []).push(i);
  });
  return Object.keys(porInv).map(function(j){ return { seg: porInv[j], inv: Number(j) }; });
}

// Superficie física: descuenta las hectáreas compartidas por doble cultivo.
// `soloEstos` limita la cuenta a un subconjunto de cultivos, para los paneles
// que no trabajan con el planteo entero (el resultado económico y el stress
// test climático dejan afuera a los cultivos sin costo, sin futuro o sin serie).
// Un solape solo se descuenta si los DOS cultivos del par entraron al cálculo.
function rpSuperficie(soloEstos){
  var has = RP.has || {}, doble = RP.doble || {};
  var nombres = soloEstos ? RP.cultivos.filter(function(n){ return soloEstos.indexOf(n)>=0; })
                          : RP.cultivos;
  var sembrado = nombres.reduce(function(a,n){ return a + (has[n]||0); }, 0);
  var restante = {};
  nombres.forEach(function(n){ restante[n] = has[n]||0; });
  var solape = 0, pares = [];
  // doble[cultivoDeSegunda] = cultivo de invierno sobre cuyo lote se siembra.
  nombres.forEach(function(seg){
    var inv = doble[seg];
    if(!rpParDobleValido(seg, inv) || !(has[seg]>0)) return;   // claves al revés: se ignoran
    if(nombres.indexOf(inv) < 0) return;        // el socio quedó fuera del subconjunto
    var comp = Math.min(has[seg], restante[inv]||0);   // ha realmente compartidas
    if(comp>0){ solape += comp; restante[inv] -= comp; pares.push({segunda:seg, invierno:inv, ha:comp}); }
  });
  return { sembrado: sembrado, fisica: sembrado - solape, solape: solape, pares: pares };
}

function rpRenderPlanteoInputs(){
  var cont = document.getElementById('rp_planteo_inputs');
  if(!cont) return;
  var vs = rpCultivosValidos();
  if(!vs.length){ cont.innerHTML='<div class="rp-vacio">Cargá rindes para poder simular un planteo.</div>'; return; }
  if(!RP.has) RP.has = {};
  if(!RP.doble) RP.doble = {};
  // Sugerencia automática: trigo/cebada suelen compartir lote con la soja de segunda.
  rpSugerirDoble();
  var h = '<div class="rp-has-grid">';
  vs.forEach(function(v){
    var val = (RP.has[v.nombre]!=null) ? RP.has[v.nombre] : '';
    var esSeg = rpEsDeSegunda(v.nombre) && !rpEsInvierno(v.nombre);
    h += '<div class="estr-field rp-has-item"><label>'+v.nombre+' <small>(ha)</small></label>'
      +  '<input type="text" inputmode="decimal" value="'+val+'" oninput="rpEditarHas('+JSON.stringify(v.nombre).replace(/"/g,'&quot;')+',this.value)" placeholder="0">';
    if(esSeg){
      var actual = RP.doble[v.nombre] || '';
      var inviernos = RP.cultivos.filter(function(c){ return rpEsInvierno(c); });
      if(inviernos.length){
        var opts = '<option value="">Lote propio</option>';
        inviernos.forEach(function(c){
          opts += '<option value="'+String(c).replace(/"/g,'&quot;')+'"'+(c===actual?' selected':'')+'>Sobre '+c+'</option>';
        });
        h += '<select class="rp-doble-sel" onchange="rpEditarDoble('+JSON.stringify(v.nombre).replace(/"/g,'&quot;')+',this.value)" title="Se siembra sobre el lote del cultivo de invierno ya cosechado">'+opts+'</select>';
      }
    }
    h += '</div>';
  });
  h += '</div>';
  cont.innerHTML = h;
}
function rpEditarDoble(nombre, socio){
  if(!RP.doble) RP.doble = {};
  // «Lote propio» se guarda como '' para que la sugerencia automática no lo pise.
  RP.doble[nombre] = socio || '';
  // El óptimo depende del doble cultivo (lo de segunda no supera a su invierno).
  rpRenderTodo();
}

function rpEditarHas(nombre, val){
  if(!RP.has) RP.has = {};
  var n = rpNumero(val);                 // «1.500» ha = 1500 (antes quedaba 1,5)
  RP.has[nombre] = (n!=null && isFinite(n) && n>=0) ? n : null;
  rpRenderPlanteoResultado();
  rpActualizarResultado();
  if(typeof rpRenderEnso==='function') rpRenderEnso();   // el stress test usa las hectáreas
  rpRenderEsperado();                                       // la prima en dólares usa las hectáreas
}

function rpRenderPlanteoResultado(){
  var cont = document.getElementById('rp_planteo_res');
  if(!cont) return;
  var o = RP.optimo || rpCalcularOptimo();
  if(!o){ cont.innerHTML=''; return; }
  var has = RP.has || {};
  var total = o.nombres.reduce(function(a,n){ return a + (has[n]||0); }, 0);
  if(!(total>0)){
    cont.innerHTML = '<div class="rp-vacio">Cargá las hectáreas de cada cultivo para ver el riesgo de tu planteo.</div>';
    return;
  }
  var sup = rpSuperficie();
  var w = o.nombres.map(function(n){ return (has[n]||0)/total; });
  var riesgoPlanteo = rpRiesgoCartera(w, o.cov);
  var desvio = riesgoPlanteo - o.riesgo;
  var desvioRel = o.riesgo>0 ? desvio/o.riesgo*100 : 0;

  // Serie de shocks de la cartera (campañas donde TODOS los cultivos con peso tienen dato)
  var vs = rpShocksValidos();
  var serieCartera = [];
  var nCamp = RP.filas.length;
  for(var k=0;k<nCamp;k++){
    var acum=0, completo=true;
    o.nombres.forEach(function(n,i){
      if(w[i]<=0) return;
      var v = vs.find(function(x){ return x.nombre===n; });
      var sh = v ? v.s[k] : null;
      if(sh==null || !isFinite(sh)) completo=false; else acum += w[i]*sh;
    });
    if(completo) serieCartera.push(acum);
  }
  var p10 = serieCartera.length>=3 ? rpPercentil(serieCartera,0.1) : null;
  var cvar = serieCartera.length>=3 ? rpCVaR(serieCartera,0.1) : null;

  var h = '<div class="rp-kpis">';
  if(sup.solape>0){
    h += '<div class="rp-kpi"><span>Superficie del campo</span><b>'+rpFmt(sup.fisica,0)+' ha</b>'
      +  '<small>'+rpFmt(sup.sembrado,0)+' ha sembradas · '+rpFmt(sup.solape,0)+' en doble cultivo</small></div>';
  } else {
    h += '<div class="rp-kpi"><span>Superficie total</span><b>'+rpFmt(total,0)+' ha</b></div>';
  }
  h += '<div class="rp-kpi"><span>Variabilidad de tu planteo</span><b>'+rpFmt(riesgoPlanteo*100,1)+'%</b></div>';
  h += '<div class="rp-kpi"><span>Mínima posible</span><b>'+rpFmt(o.riesgo*100,1)+'%</b></div>';
  var clsD = desvioRel<=5 ? 'rp-ok' : (desvioRel<=20 ? 'rp-warn' : 'rp-bad');
  h += '<div class="rp-kpi"><span>Exceso de riesgo</span><b class="'+clsD+'">'+(desvioRel>=0?'+':'')+rpFmt(desvioRel,0)+'%</b></div>';
  h += '</div>';

  if(p10!=null){
    h += '<div class="rp-kpis">';
    h += '<div class="rp-kpi"><span>Campaña mala (P10)</span><b class="rp-neg">'+rpFmt(p10*100,0)+'%</b><small>vs rinde medio</small></div>';
    h += '<div class="rp-kpi"><span>Promedio del 10% peor</span><b class="rp-neg">'+rpFmt(cvar*100,0)+'%</b><small>vs rinde medio</small></div>';
    h += '<div class="rp-kpi"><span>Campañas comparables</span><b>'+serieCartera.length+'</b></div>';
    h += '</div>';
  }

  // Comparación planteo vs óptimo
  h += '<div class="rp-sub" style="margin-top:16px">Tu planteo vs la combinación de menor riesgo</div>';
  h += '<div class="rp-tabla-wrap"><table class="rp-tabla"><thead><tr><th>Cultivo</th><th>Tus ha</th><th>Tu %</th><th>% óptimo</th><th>Diferencia</th></tr></thead><tbody>';
  o.nombres.forEach(function(n,i){
    var ha = has[n]||0, pw = w[i]*100, po = o.pesos[i]*100, dif = pw-po;
    h += '<tr><td class="rp-nom">'+n+'</td><td>'+rpFmt(ha,0)+'</td><td>'+rpFmt(pw,1)+'%</td>'
      +  '<td>'+rpFmt(po,1)+'%</td>'
      +  '<td class="'+(Math.abs(dif)>15?'rp-warn':'')+'">'+(dif>=0?'+':'')+rpFmt(dif,1)+'%</td></tr>';
  });
  h += '</tbody></table></div>';
  if(sup.pares.length){
    h += '<div class="rp-doble-info"><b>Doble cultivo:</b> '
      +  sup.pares.map(function(p){ return p.segunda+' sobre las mismas '+rpFmt(p.ha,0)+' ha de '+p.invierno; }).join(' · ')
      +  '. Por eso la superficie del campo ('+rpFmt(sup.fisica,0)+' ha) es menor que la sembrada ('+rpFmt(sup.sembrado,0)+' ha).</div>';
  }
  h += '<p class="rp-expl" style="margin-top:10px">Los porcentajes se calculan sobre las <b>hectáreas sembradas</b>, porque cada cultivo aporta su propio rinde al resultado. '
    +  'La <b>superficie del campo</b> es la física: la soja o el maíz de segunda se siembran sobre el lote del trigo ya cosechado, así que esas hectáreas se cuentan una sola vez. '
    +  'Un exceso de riesgo chico (menos de 5%) significa que tu planteo ya está bien diversificado. '
    +  'Recordá que el óptimo es sólo estadístico: la rotación, los contratos y el precio también mandan.</p>';
  cont.innerHTML = h;
}

/* ============================================================
   PASO 6 — Persistencia en Supabase
   Reusa escenarios_productivos con modulo='agricultura_riesgo'.
   RLS: cada cliente ve y edita solo lo suyo (auth.uid() = user_id).
   ============================================================ */

function rpDatosParaGuardar(){
  var d = {
    version: 1,
    cultivos: RP.cultivos.slice(),
    filas: RP.filas.map(function(f){ return { camp:f.camp, v:f.v.slice() }; }),
    has: RP.has || {},
    doble: RP.doble || {},
    costo: RP.costo || {},
    fut: RP.fut || {}
  };
  // Campos nuevos: solo se guardan si tienen algo (un análisis viejo que no los
  // usa se guarda igual que antes).
  if(RP.zonal) d.zonal = RP.zonal;                                   // columnas que vienen del departamento
  if(RP.aforo != null && RP.aforo !== RP_AFORO_DEFECTO) d.aforo = RP.aforo;
  if(RP.nivelProt === 2) d.nivel_prot = 2;                           // 95%; el 68% es el defecto
  if(RP.cerosOk && RP.cerosOk.length) d.ceros_ok = RP.cerosOk.slice(); // ceros confirmados como pérdida total
  return d;
}

function rpRestaurarDatos(d){
  if(!d) return;
  if(Array.isArray(d.cultivos) && d.cultivos.length) RP.cultivos = d.cultivos.slice();
  if(Array.isArray(d.filas)) RP.filas = d.filas.map(function(f){ return { camp:f.camp||'', v:(f.v||[]).slice() }; });
  RP.has = d.has || {};
  RP.doble = d.doble || {};
  RP.costo = d.costo || {};
  RP.fut = d.fut || {};
  RP.zonal = d.zonal || null;
  RP.aforo = (typeof d.aforo === 'number' && d.aforo > 0) ? d.aforo : null;
  RP.nivelProt = (d.nivel_prot === 2) ? 2 : 1;
  RP.cerosOk = Array.isArray(d.ceros_ok) ? d.ceros_ok.slice() : [];
  RP.dobleSugerido = false;   // un análisis cargado también recibe la sugerencia de doble cultivo
  RP._histOcultas = {};       // el gráfico de rindes arranca con todos los cultivos a la vista
  // asegurar consistencia de anchos
  RP.filas.forEach(function(f){
    while(f.v.length < RP.cultivos.length) f.v.push(null);
    f.v = f.v.slice(0, RP.cultivos.length);
  });
  rpRenderGrilla(); rpRenderTodo();
}

function rpEstado(msg, tipo){
  var el = document.getElementById('rp_estado');
  if(!el) return;
  el.textContent = msg;
  el.className = 'rp-fb ' + (tipo||'ok');
  el.style.display = msg ? 'block' : 'none';
  if(msg) setTimeout(function(){ el.style.display='none'; }, 4000);
}

// ── VÍNCULO CON EL ANÁLISIS GUARDADO ──
// Tres estados, visibles para el usuario:
//   · sin vínculo             → "Guardar" crea un análisis nuevo
//   · vinculado, mismo nombre → "Guardar" actualiza ese análisis
//   · vinculado, nombre distinto → "Guardar" crea uno nuevo y deja intacto el
//     anterior; para renombrar de verdad está el botón "Renombrar"
function rpEstadoVinculo(){
  var el = document.getElementById('rp_nombre');
  var nombre = (el && el.value || '').trim();
  if(!RP.localId) return { tipo:'nuevo', nombre:nombre };
  if(nombre && nombre !== RP.localNombre) return { tipo:'renombrado', nombre:nombre, anterior:RP.localNombre };
  return { tipo:'vinculado', nombre:nombre || RP.localNombre };
}

function rpActualizarVinculoUI(){
  var el = document.getElementById('rp_vinculo');
  var btn = document.getElementById('rp_btn_renombrar');
  var v = rpEstadoVinculo();
  if(btn) btn.style.display = (v.tipo === 'renombrado') ? '' : 'none';
  if(!el) return;
  var repetido = '';
  if(v.tipo !== 'vinculado' && v.nombre){
    var otros = (RP.guardados||[]).filter(function(it){
      return String(it.origen_local_id||'') !== String(RP.localId||'')
          && String(it.nombre_escenario||'').trim() === v.nombre;
    });
    if(otros.length) repetido = ' Ojo: ya tenés otro análisis llamado así.';
  }
  if(v.tipo === 'nuevo'){
    el.textContent = 'Análisis nuevo: al guardar se crea uno aparte.' + repetido;
  } else if(v.tipo === 'renombrado'){
    el.textContent = 'Cambiaste el nombre: al guardar se crea un análisis nuevo y «' + v.anterior + '» queda intacto.' + repetido;
  } else {
    el.textContent = 'Editando «' + v.nombre + '»: al guardar se actualiza ese análisis.';
  }
}

async function rpGuardar(){
  var nombreEl = document.getElementById('rp_nombre');
  var nombre = (nombreEl && nombreEl.value || '').trim();
  if(!nombre){ rpEstado('Poné un nombre al análisis antes de guardar.','err'); if(nombreEl) nombreEl.focus(); return; }
  if(typeof sb==='undefined' || !sb){ rpEstado('Sin conexión para guardar.','err'); return; }

  var v = rpEstadoVinculo();
  // Un nombre distinto del vinculado significa variante nueva, no renombre.
  var creaNuevo = (v.tipo !== 'vinculado');

  try{
    var u = await sb.auth.getUser();
    var uid = u && u.data && u.data.user && u.data.user.id;
    if(!uid){ rpEstado('Tenés que estar logueado para guardar.','err'); return; }
    var cliId = (typeof currentClienteId!=='undefined' && currentClienteId) ? currentClienteId : uid;

    var localId = creaNuevo ? ('rp_' + Date.now()) : RP.localId;
    var payload = {
      user_id: uid, cliente_id: cliId,
      modulo: 'agricultura_riesgo', modo: 'PRO',
      nombre_escenario: nombre,
      actividades: {}, escenarios: {},
      datos: rpDatosParaGuardar(),
      outputs: rpOutputsResumen(),
      fuente: 'dashboard',
      origen_local_id: localId,
      activo: true
      // updated_at NO se manda: lo pone el trigger set_updated_at_timestamp en
      // los UPDATE y el default de la tabla en los INSERT. Mandarlo desde el
      // cliente dejaba filas con updated_at anterior a created_at, y la lista
      // ordena por updated_at.
    };

    var res;
    if(creaNuevo){
      res = await sb.from('escenarios_productivos').insert(payload);
    } else {
      var ex = await sb.from('escenarios_productivos').select('id')
        .eq('user_id', uid).eq('modulo','agricultura_riesgo')
        .eq('origen_local_id', localId).maybeSingle();
      if(ex.data && ex.data.id){
        res = await sb.from('escenarios_productivos').update(payload).eq('id', ex.data.id);
      } else {
        // El vínculo apuntaba a algo que ya no está (lo borraron desde otra
        // pestaña): se inserta en vez de perder el guardado.
        res = await sb.from('escenarios_productivos').insert(payload);
      }
    }
    if(res.error) throw res.error;
    RP.localId = localId;
    RP.localNombre = nombre;
    rpEstado(creaNuevo
      ? ('Análisis nuevo guardado: '+nombre+(v.tipo==='renombrado' ? ' · «'+v.anterior+'» quedó intacto' : ''))
      : ('Actualizado: '+nombre), 'ok');
    await rpListar();
    rpActualizarVinculoUI();
  }catch(e){ rpEstado('No se pudo guardar: '+(e.message||e),'err'); }
}

// Renombrar el análisis vinculado, en lugar de crear una variante.
async function rpRenombrar(){
  var nombreEl = document.getElementById('rp_nombre');
  var nombre = (nombreEl && nombreEl.value || '').trim();
  if(!RP.localId){ rpEstado('No hay un análisis guardado vinculado.','err'); return; }
  if(!nombre){ rpEstado('Poné un nombre al análisis.','err'); return; }
  if(nombre === RP.localNombre){ rpEstado('El nombre no cambió.','err'); return; }
  if(!confirm('¿Renombrar «'+RP.localNombre+'» a «'+nombre+'»?\n\nNo se crea un análisis nuevo: se le cambia el nombre al que estás editando.')) return;
  if(typeof sb==='undefined' || !sb){ rpEstado('Sin conexión para guardar.','err'); return; }
  try{
    var u = await sb.auth.getUser();
    var uid = u && u.data && u.data.user && u.data.user.id;
    if(!uid){ rpEstado('Tenés que estar logueado para guardar.','err'); return; }
    var res = await sb.from('escenarios_productivos')
      .update({ nombre_escenario: nombre, datos: rpDatosParaGuardar(), outputs: rpOutputsResumen() })
      .eq('user_id', uid).eq('modulo','agricultura_riesgo').eq('origen_local_id', RP.localId);
    if(res.error) throw res.error;
    RP.localNombre = nombre;
    rpEstado('Renombrado: '+nombre,'ok');
    await rpListar();
    rpActualizarVinculoUI();
  }catch(e){ rpEstado('No se pudo renombrar: '+(e.message||e),'err'); }
}

async function rpListar(){
  var sel = document.getElementById('rp_guardados');
  if(!sel || typeof sb==='undefined' || !sb) return;
  try{
    var u = await sb.auth.getUser();
    var uid = u && u.data && u.data.user && u.data.user.id;
    if(!uid) return;
    var res = await sb.from('escenarios_productivos')
      .select('id,nombre_escenario,origen_local_id,updated_at')
      .eq('user_id', uid).eq('modulo','agricultura_riesgo').eq('activo',true)
      .order('updated_at',{ascending:false});
    if(res.error) throw res.error;
    var items = res.data||[];
    RP.guardados = items;
    sel.innerHTML = '<option value="">— Análisis guardados ('+items.length+') —</option>'
      + items.map(function(it){
          var f = new Date(it.updated_at).toLocaleDateString('es-AR');
          return '<option value="'+it.id+'">'+(it.nombre_escenario||'(sin nombre)')+' · '+f+'</option>';
        }).join('');
    rpActualizarVinculoUI();
  }catch(e){ /* silencioso: la lista es secundaria */ }
}

async function rpCargar(id){
  if(!id || typeof sb==='undefined' || !sb) return;
  try{
    var res = await sb.from('escenarios_productivos').select('*').eq('id', id).maybeSingle();
    if(res.error) throw res.error;
    if(!res.data){ rpEstado('No se encontró el análisis.','err'); return; }
    RP.localId = res.data.origen_local_id || null;
    // El nombre vinculado sale del análisis cargado, no de lo que haya quedado
    // escrito en el campo: si no, el primer "Guardar" posterior lo renombraría.
    RP.localNombre = String(res.data.nombre_escenario || '').trim();
    var n = document.getElementById('rp_nombre');
    if(n) n.value = RP.localNombre;
    rpRestaurarDatos(res.data.datos || {});
    rpActualizarVinculoUI();
    rpEstado('Cargado: '+(res.data.nombre_escenario||''),'ok');
  }catch(e){ rpEstado('No se pudo cargar: '+(e.message||e),'err'); }
}

async function rpEliminar(){
  var sel = document.getElementById('rp_guardados');
  var id = sel && sel.value;
  if(!id){ rpEstado('Elegí un análisis guardado para eliminar.','err'); return; }
  var it = (RP.guardados||[]).find(function(x){ return String(x.id)===String(id); });
  if(!confirm('¿Eliminar "'+(it? it.nombre_escenario : '')+'"?')) return;
  try{
    var res = await sb.from('escenarios_productivos').delete().eq('id', id);
    if(res.error) throw res.error;
    // Si se borró el que estaba vinculado, el formulario queda desvinculado:
    // el próximo guardado tiene que crear uno nuevo, no fallar.
    if(it && String(it.origen_local_id||'') === String(RP.localId||'')){
      RP.localId = null; RP.localNombre = '';
    }
    rpEstado('Eliminado.','ok');
    sel.value=''; await rpListar(); rpActualizarVinculoUI();
  }catch(e){ rpEstado('No se pudo eliminar: '+(e.message||e),'err'); }
}

function rpNuevo(){
  RP.localId = null;
  RP.localNombre = '';
  var n = document.getElementById('rp_nombre'); if(n) n.value='';
  var sel = document.getElementById('rp_guardados'); if(sel) sel.value='';
  rpActualizarVinculoUI();
  rpEstado('Análisis nuevo: al guardar se crea uno aparte.','ok');
}

// Resumen que se guarda junto a los datos (para consultas rápidas sin recalcular).
function rpOutputsResumen(){
  var o = RP.optimo || rpCalcularOptimo();
  var out = { cultivos: RP.cultivos.length, campanias: RP.filas.length };
  if(o){
    out.riesgo_optimo = o.riesgo;
    out.pesos_optimos = {};
    o.nombres.forEach(function(n,i){ out.pesos_optimos[n] = o.pesos[i]; });
  }
  return out;
}

/* ---------- Render conjunto ---------- */
/* ============================================================
   CAPA CONDICIONAL POR CLIMA (ENSO)
   ------------------------------------------------------------
   Complementa el modelo histórico; no lo reemplaza. Responde cuánto
   se corre el rinde de cada cultivo según el estado del Pacífico, y
   qué le pasa al planteo cargado si la campaña viene Niña.

   POR QUÉ UNA REGRESIÓN Y NO TRES GRUPOS (evaluación del 01/10/2026):
   Partir las campañas en Niño/Niña/Neutro deja 4 o 5 por grupo con las
   series que maneja el panel (mediana 12-14 campañas) y el efecto deja
   de ser medible: por simulación, con 14 campañas y un efecto real del
   15%, la comparación de medias lo detecta el 9% de las veces y la
   regresión sobre el ONI continuo el 93%. Diez veces más. La regresión
   usa TODAS las campañas y estima un parámetro en lugar de tres medias.

   LO QUE DELIBERADAMENTE NO SE CALCULA, y por qué:
   · correlaciones por evento   — con 5 campañas Niña, una correlación
     real de 0,50 se estima con un IC de [-0,46 , 0,94];
   · optimización por evento    — el peso de mínima varianza de dos
     cultivos con esa submuestra tiene un error de ±51 puntos;
   · CVaR/P10/mínimo por evento — con 5 campañas el percentil 10 cae
     debajo de la observación más baja: se extrapola, no se mide;
   · corte por ambiente         — divide la muestra otra vez.

   SUPUESTOS: el modelo es lineal en el índice, así que Niña y Niño salen
   simétricos (una sequía probablemente pegue más fuerte de lo que ayuda
   un año húmedo, y eso no se captura). El efecto de cada cultivo se
   encoge hacia el promedio de los cultivos en proporción a su propia
   precisión, para que uno con pocos datos no muestre una sensibilidad
   espectacular que es ruido. Desde 20 campañas la regresión incluye la
   campaña como segundo regresor: el rinde sube por tecnología y eso no
   es clima, así que el efecto que se informa es "a igualdad de año".
   ============================================================ */

// Índices climáticos por campaña, en cuatro ventanas trimestrales cada uno.
// Valores de los archivos oni.ascii.txt y RONI.ascii.txt del Climate Prediction
// Center (NOAA). La campaña YY/YY+1 toma SON y NDJ del año YY, y DJF y JFM del
// año YY+1.
//
//   ONI   anomalía de temperatura del Pacífico central (Niño 3.4). Índice
//         estándar y base del listado oficial de episodios.
//   RONI  el mismo Niño 3.4 menos la anomalía media de todo el trópico,
//         ajustado por varianza. Separa mejor "Pacífico cálido" de "planeta
//         cálido", pero deriva -0,25 por década en esta serie, y por eso el
//         panel controla la tendencia antes de interpretar cualquiera de los
//         dos. No tiene listado oficial de episodios.
//
// El `evento` sale de la lista oficial de episodios de NOAA, que aplica un
// criterio de PERSISTENCIA sobre el pico y por eso puede no coincidir con el
// valor puntual de DJF: 16/17 figura Niña con un DJF de -0,08 porque el
// episodio sí persistió. Esa diferencia no afecta el cálculo — la regresión
// usa el VALOR del ONI, no la etiqueta, que solo colorea la tira.
//
// La serie viva está en la tabla `enso_oni` de Supabase y se administra desde
// el panel de admin (Índice climático ENSO). Esto de abajo es el RESPALDO que
// se usa si la consulta falla o todavía no cargó: así el análisis no queda en
// blanco por un problema de red. rpCargarOni() la reemplaza al arrancar.
// campaña: [ONI DJF, evento, ONI SON, ONI NDJ, ONI JFM, RONI DJF, RONI SON, RONI NDJ, RONI JFM]
// Las cuatro ventanas de los dos índices están completas desde el 90/91, así
// que ningún cultivo tiene que caer a DJF por falta de dato.
var RP_ONI = {
  '90/91':[0.35,'Neutro',0.27,0.34,0.26,0.57,0.27,0.43,0.53],
  '91/92':[1.54,'Niño',0.83,1.43,1.50,2.12,1.20,1.97,2.08],
  '92/93':[0.13,'Neutro',-0.22,-0.05,0.31,0.55,0.10,0.35,0.70],
  '93/94':[0.07,'Neutro',0.20,0.19,0.00,0.33,0.46,0.42,0.24],
  '94/95':[0.88,'Niño',0.66,0.97,0.65,1.17,0.97,1.28,0.86],
  '95/96':[-0.88,'Niña',-0.97,-1.01,-0.70,-0.87,-0.93,-0.99,-0.75],
  '96/97':[-0.41,'Neutro',-0.33,-0.41,-0.26,-0.21,-0.25,-0.29,-0.03],
  '97/98':[2.22,'Niño',2.24,2.37,1.91,2.13,2.22,2.28,1.82],
  '98/99':[-1.51,'Niña',-1.12,-1.47,-1.25,-1.56,-1.33,-1.61,-1.28],
  '99/00':[-1.47,'Niña',-1.13,-1.53,-1.26,-1.50,-1.06,-1.56,-1.31],
  '00/01':[-0.76,'Niña',-0.54,-0.78,-0.54,-0.79,-0.55,-0.82,-0.62],
  '01/02':[-0.15,'Neutro',-0.26,-0.32,0.07,-0.16,-0.18,-0.32,0.01],
  '02/03':[0.90,'Niño',0.99,1.08,0.59,0.85,1.18,1.13,0.47],
  '03/04':[0.34,'Neutro',0.23,0.29,0.27,0.23,0.17,0.22,0.12],
  '04/05':[0.62,'Niño',0.61,0.71,0.55,0.54,0.70,0.69,0.40],
  '05/06':[-0.86,'Niña',-0.27,-0.82,-0.80,-0.90,-0.18,-0.81,-0.87],
  '06/07':[0.62,'Niño',0.71,0.88,0.19,0.60,0.73,0.89,0.16],
  '07/08':[-1.76,'Niña',-1.38,-1.72,-1.61,-1.73,-1.33,-1.65,-1.62],
  '08/09':[-0.89,'Niña',-0.36,-0.79,-0.84,-0.96,-0.38,-0.86,-0.92],
  '09/10':[1.47,'Niño',0.92,1.50,1.21,1.44,0.86,1.50,1.11],
  '10/11':[-1.29,'Niña',-1.54,-1.48,-1.06,-1.42,-1.61,-1.55,-1.21],
  '11/12':[-0.71,'Niña',-0.94,-0.92,-0.56,-0.77,-0.91,-0.96,-0.60],
  '12/13':[-0.24,'Neutro',0.28,-0.03,-0.28,-0.55,0.21,-0.27,-0.57],
  '13/14':[-0.24,'Neutro',-0.14,-0.11,-0.21,-0.43,-0.22,-0.27,-0.38],
  '14/15':[0.73,'Niño',0.51,0.80,0.65,0.54,0.35,0.62,0.47],
  '15/16':[2.50,'Niño',2.28,2.59,2.21,2.14,2.03,2.25,1.81],
  '16/17':[-0.08,'Niña',-0.51,-0.37,0.08,-0.60,-0.96,-0.89,-0.44],
  '17/18':[-0.71,'Niña',-0.44,-0.76,-0.67,-1.08,-0.82,-1.14,-1.04],
  '18/19':[0.99,'Niño',0.82,1.05,0.94,0.68,0.62,0.78,0.64],
  '19/20':[0.71,'Niño',0.51,0.75,0.66,0.14,0.15,0.22,0.10],
  '20/21':[-0.99,'Niña',-1.00,-1.06,-0.85,-1.32,-1.37,-1.39,-1.18],
  '21/22':[-0.76,'Niña',-0.77,-0.83,-0.68,-1.18,-1.08,-1.22,-1.13],
  '22/23':[-0.55,'Niña',-0.89,-0.70,-0.33,-0.86,-1.10,-0.99,-0.68],
  '23/24':[1.84,'Niño',1.74,1.99,1.53,1.13,1.30,1.40,0.78],
  '24/25':[-0.46,'Neutro',-0.19,-0.43,-0.22,-1.10,-0.76,-1.05,-0.85],
  '25/26':[-0.39,'Neutro',-0.57,-0.60,-0.21,-0.91,-0.93,-1.04,-0.76]
};

// Índice activo. El ONI es el que manda por defecto y hay una razón medida:
// el RONI deriva −0,25 por década en las cuatro ventanas (el ONI, nada), y
// una serie larga regresada contra un índice que deriva confunde la tendencia
// tecnológica del rinde con un efecto climático. Ver RP_INDICE_NOTA.
var RP_INDICE = 'oni';
var RP_INDICE_NOMBRE = { oni:'ONI', roni:'RONI' };
function rpSetIndice(v){
  if(v!==RP_INDICE){ RP_INDICE = v; if(typeof rpRenderEnso==='function') rpRenderEnso(); }
}
// Umbral de clasificación cuando el índice es el RONI: el listado de episodios
// de la NOAA está definido sobre el ONI, no sobre el RONI, así que no se puede
// reusar la etiqueta oficial. Se clasifica por umbral ±0,5 en la ventana DJF y
// el panel lo dice. La regresión no usa la etiqueta, usa el valor.
function rpEventoDe(v){
  if(v==null || !isFinite(v)) return 's/d';
  return v >= 0.5 ? 'Niño' : (v <= -0.5 ? 'Niña' : 'Neutro');
}

// Año de siembra de una campaña 'YY/YY'. Hace falta para el control de
// tendencia: el orden de las filas de la grilla no sirve como reloj, porque el
// cliente puede cargarlas desordenadas o salteadas. 90..99 son los noventa;
// 00..89, los dos mil.
function rpAnioCamp(clave){
  var m = String(clave||'').match(/^(\d{2})\//);
  if(!m) return null;
  var yy = Number(m[1]);
  return yy >= 90 ? 1900+yy : 2000+yy;
}

// Pronóstico de la campaña que viene. Se llena desde enso_oni (fila marcada
// es_pronostico) y alimenta un escenario aparte del stress test. Nunca entra
// a la regresión histórica: es un valor previsto, no observado.
var RP_ONI_PRONOSTICO = null;

// Ventana estacional que usa cada cultivo, según su período crítico.
//   SON  set-oct-nov   espigazón y llenado del trigo
//   NDJ  nov-dic-ene   floración del maíz temprano
//   DJF  dic-ene-feb   floración y llenado de la soja de primera
//   JFM  ene-feb-mar   floración de los cultivos de segunda
// Medir el trigo con DJF es medirlo con el clima de un momento en que ya está
// cosechado, y por eso su respuesta puede salir "no concluyente" aunque exista.
// El nombre se lee sin tildes y con las abreviaturas de uso común: «Maíz
// tardío» (el del propio datalist), «MAIZ TARD» y «Maiz tdo» son tardíos;
// «SOJA 2°» es de segunda.
function rpVentanaCultivo(nombre){
  var n = rpNorm(nombre);
  if(rpEsDeSegunda(nombre) || /(^|[^a-z])(tard|tdo\b)/.test(n)) return 'jfm';
  if(n.indexOf('trigo')>=0 || n.indexOf('cebada')>=0 || n.indexOf('avena')>=0
     || n.indexOf('centeno')>=0 || n.indexOf('colza')>=0 || n.indexOf('canola')>=0
     || n.indexOf('carinata')>=0) return 'son';
  if(n.indexOf('maiz')>=0)   return 'ndj';
  return 'djf';   // soja de primera, girasol, sorgo y cualquier otro
}
var RP_VENTANA_NOMBRE = { son:'set-nov', ndj:'nov-ene', djf:'dic-feb', jfm:'ene-mar' };

// Trae la serie viva de enso_oni. Si falla, queda la tabla de respaldo.
// Se pide una sola vez por sesión; el admin es quien la mantiene.
var _rpOniPedida = false;
async function rpCargarOni(){
  if(_rpOniPedida || typeof sb==='undefined' || !sb) return;
  _rpOniPedida = true;
  try{
    var res = await sb.from('enso_oni')
      .select('campania,oni,son,ndj,jfm,roni,roni_son,roni_ndj,roni_jfm,evento,es_pronostico,pronostico_fecha,pronostico_fuente');
    if(res.error || !res.data || !res.data.length) return;   // se conserva el respaldo
    var tabla = {}, pron = null;
    res.data.forEach(function(r){
      var k = rpNormCamp(r.campania);
      if(!k) return;
      var num = function(v){ return (v==null) ? null : Number(v); };
      if(r.es_pronostico){
        pron = { camp:k, evento:r.evento, fecha:r.pronostico_fecha, fuente:r.pronostico_fuente,
                 oni:  { djf:num(r.oni),  son:num(r.son),      ndj:num(r.ndj),      jfm:num(r.jfm) },
                 roni: { djf:num(r.roni), son:num(r.roni_son), ndj:num(r.roni_ndj), jfm:num(r.roni_jfm) } };
        return;                       // fuera de la serie histórica
      }
      tabla[k] = [num(r.oni), r.evento, num(r.son), num(r.ndj), num(r.jfm),
                  num(r.roni), num(r.roni_son), num(r.roni_ndj), num(r.roni_jfm)];
    });
    if(Object.keys(tabla).length) RP_ONI = tabla;
    RP_ONI_PRONOSTICO = pron;
    if(typeof rpRenderEnso === 'function') rpRenderEnso();
  }catch(e){ /* queda el respaldo embebido */ }
}

// Normaliza la etiqueta de campaña a 'YY/YY'. Acepta las formas que usan los
// clientes: 12/13 · 14-15 · '91/92 · 2012/2013 · 2012/13.
function rpNormCamp(s){
  var m = String(s==null?'':s).match(/(\d{2,4})\s*[\/\-]\s*(\d{2,4})/);
  if(!m) return null;
  var a = m[1].slice(-2), b = m[2].slice(-2);
  return a + '/' + b;
}

// Serie ENSO alineada con RP.filas, resuelta contra el índice activo.
// `oni` es el DJF del índice elegido —el valor de referencia de la campaña y el
// que colorea la tira— y `v` trae las cuatro ventanas para que cada cultivo use
// la suya. `ev` es la etiqueta: con ONI es la del listado de episodios de la
// NOAA; con RONI, que no tiene listado oficial, sale del umbral ±0,5.
function rpEnsoSerie(){
  var roni = (RP_INDICE === 'roni');
  return RP.filas.map(function(f){
    var k = rpNormCamp(f.camp);
    var e = k ? RP_ONI[k] : null;
    var n = function(j){ return (e && e[j]!=null && isFinite(e[j])) ? e[j] : null; };
    var v = roni ? { djf:n(5), son:n(6), ndj:n(7), jfm:n(8) }
                 : { djf:n(0), son:n(2), ndj:n(3), jfm:n(4) };
    return {
      camp:f.camp, clave:k,
      oni: v.djf,
      ev:  roni ? rpEventoDe(v.djf) : (e ? e[1] : 's/d'),
      v:   v
    };
  });
}

// Elige la ventana que va a usar un cultivo. Prefiere la de su período
// crítico, pero solo si está cargada en TODAS las campañas que tienen rinde:
// mezclar ventanas entre campañas sería regresar contra un regresor que
// cambia de significado a mitad de la serie. Si no alcanza, cae a DJF, que
// es la que está completa desde el 90/91.
function rpVentanaUsada(enso, idx, serie, pref){
  if(pref === 'djf') return 'djf';
  var completa = idx.every(function(i){
    var hayRinde = (serie[i] != null && isFinite(serie[i]));
    return !hayRinde || enso[i].v[pref] != null;
  });
  return completa ? pref : 'djf';
}

// Mínimos cuadrados con varios regresores. Devuelve los coeficientes y sus
// errores estándar. Se resuelve por eliminación sobre las ecuaciones normales:
// con dos o tres columnas eso es exacto de sobra y no hace falta traer una
// librería al bundle.
function rpOls(X, y){
  var n = y.length, p = X[0].length, i, a, b, r, c;
  var A = [], bv = [];
  for(a=0;a<p;a++){
    A.push([]);
    for(b=0;b<p;b++){ var s=0; for(i=0;i<n;i++) s += X[i][a]*X[i][b]; A[a].push(s); }
    var sb=0; for(i=0;i<n;i++) sb += X[i][a]*y[i]; bv.push(sb);
  }
  // [A | I | bv] → [I | A⁻¹ | beta]
  var M = [];
  for(a=0;a<p;a++){
    var fila = A[a].slice();
    for(b=0;b<p;b++) fila.push(a===b?1:0);
    fila.push(bv[a]);
    M.push(fila);
  }
  var W = 2*p+1;
  for(i=0;i<p;i++){
    var piv = i;
    for(r=i+1;r<p;r++) if(Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    if(Math.abs(M[piv][i]) < 1e-12) return null;      // regresores colineales
    var tmp = M[i]; M[i] = M[piv]; M[piv] = tmp;
    var d = M[i][i];
    for(c=i;c<W;c++) M[i][c] /= d;
    for(r=0;r<p;r++){
      if(r===i) continue;
      var f = M[r][i];
      if(!f) continue;
      for(c=i;c<W;c++) M[r][c] -= f*M[i][c];
    }
  }
  var beta = [], inv = [];
  for(a=0;a<p;a++){
    beta.push(M[a][2*p]);
    inv.push(M[a].slice(p, 2*p));      // fila completa de (X'X)⁻¹
  }
  var sse = 0;
  for(i=0;i<n;i++){
    var pred = 0;
    for(a=0;a<p;a++) pred += X[i][a]*beta[a];
    sse += (y[i]-pred)*(y[i]-pred);
  }
  if(n <= p) return null;
  var s2 = sse/(n-p);
  var se = [];
  for(a=0;a<p;a++) se.push(Math.sqrt(Math.max(s2*inv[a][a], 0)));
  return { beta:beta, se:se, inv:inv, n:n, p:p, s2:s2 };
}

// Error estándar de una combinación lineal de coeficientes, c'β.
// Hace falta para comparar dos pendientes del mismo ajuste: la varianza de la
// diferencia NO es la suma de varianzas, porque los dos coeficientes están
// correlacionados y ignorar la covarianza infla o desinfla el test.
function rpSeContraste(fit, c){
  if(!fit || !fit.inv) return NaN;
  var v = 0;
  for(var a=0;a<c.length;a++)
    for(var b=0;b<c.length;b++)
      v += c[a]*c[b]*fit.inv[a][b];
  return Math.sqrt(Math.max(fit.s2*v, 0));
}

// Desde cuántas campañas conviene controlar la tendencia. Con series cortas la
// tendencia no se identifica y el control solo cuesta potencia; con series
// largas, no controlarla es lo que rompe el cálculo.
var RP_ENSO_MIN_TEND = 20;

// Desde cuántas campañas se prueba el modelo ASIMÉTRICO, con una pendiente
// para el lado Niña y otra para el lado Niño. Por debajo de esto no se intenta:
// con 13 campañas el error de cada punta casi se duplica (de ±4,4 a ±8,7 puntos)
// porque una sola campaña extrema carga toda la información de su lado, y una
// asimetría grande se detecta menos de una vez de cada cinco. Con 35 campañas
// la detección sube al 63% en el caso extremo y ahí sí paga el costo.
// Además se exigen campañas suficientes de cada lado: una serie de 35 con 30
// Niñas y 5 Niños tiene el largo pero no el balance.
var RP_ENSO_MIN_ASIM = 30;
var RP_ENSO_MIN_LADO = 10;

// Regresión del shock relativo sobre el índice climático, por cultivo, con
// encogimiento. Devuelve null si no hay suficientes campañas con dato.
//
// Cuando la serie es larga se agrega la campaña como segundo regresor. El
// motivo es concreto: el rinde sube por mejora tecnológica unos puntos por
// década, y si el índice también se mueve en el tiempo, la regresión simple le
// atribuye al clima una parte de esa mejora. Medido por simulación sobre un
// cultivo con tendencia tecnológica y SIN efecto climático real, la regresión
// simple contra el RONI y 35 campañas marca efecto "firme" entre el 9% y el
// 12% de las veces cuando debería marcarlo el 5%; con la campaña dentro del
// modelo baja al 5% y, además, la potencia sube (con el ONI y 35 campañas,
// del 99% al 100%; con el RONI, del 92% al 99,8%). El control no es un lujo
// estadístico: es lo que hace que los dos índices se puedan usar.
function rpEnsoRegresion(){
  var enso = rpEnsoSerie();
  var idx = [];                         // índices de filas con índice conocido
  enso.forEach(function(e,i){ if(e.oni!=null) idx.push(i); });
  if(idx.length < 6) return null;
  var oni = idx.map(function(i){ return enso[i].oni; });
  var mo = rpMedia(oni);
  var sxx = oni.reduce(function(s,o){ return s + (o-mo)*(o-mo); }, 0);
  if(!(sxx > 0)) return null;           // sin variación del índice no hay nada que estimar

  var conTend = idx.length >= RP_ENSO_MIN_TEND;
  var out = [], tendencias = [];
  rpCultivosValidos().forEach(function(c){
    var sh = rpShocks(c.serie);
    // Cada cultivo se mide con la ventana de su período crítico.
    var vent = rpVentanaUsada(enso, idx, c.serie, rpVentanaCultivo(c.nombre));
    var xs=[], ys=[], ts=[], sinAnio=false;
    idx.forEach(function(i){
      var x = enso[i].v[vent];
      if(x!=null && sh[i]!=null && isFinite(sh[i])){
        var a = rpAnioCamp(enso[i].clave);
        if(a==null) sinAnio = true;
        xs.push(x); ys.push(sh[i]); ts.push(a);
      }
    });
    if(xs.length < 5) return;           // muy pocas campañas para este cultivo
    var mx = rpMedia(xs);
    var sxxC = xs.reduce(function(s,x){ return s+(x-mx)*(x-mx); }, 0);
    if(!(sxxC > 0)) return;

    // La campaña entra centrada y en décadas, para que el coeficiente de
    // tendencia se lea como "puntos de rinde por década". Si alguna etiqueta no
    // da año, no se controla la tendencia en ese cultivo: mejor sin control que
    // con un reloj inventado.
    var mt = rpMedia(ts);
    var usaTend = conTend && !sinAnio && xs.length >= RP_ENSO_MIN_TEND;
    var X = xs.map(function(x,k){
      return usaTend ? [1, x, (ts[k]-mt)/10] : [1, x];
    });
    var fit = rpOls(X, ys);
    if(!fit && usaTend){                // colineal: se cae a la simple
      usaTend = false;
      X = xs.map(function(x){ return [1, x]; });
      fit = rpOls(X, ys);
    }
    if(!fit) return;

    var b = fit.beta[1], seB = fit.se[1];

    /* ── Modelo asimétrico (bisagra en cero) ──────────────────────────────
       shock = a + bNiña·min(x,0) + bNiño·max(x,0) [+ tendencia]
       Una sequía suele pegar más fuerte de lo que ayuda un año húmedo, así que
       el supuesto lineal probablemente sea falso. Lo que no se puede es
       estimarlo con cualquier serie: hace falta largo Y balance entre lados.
       Se calcula aparte y solo se muestra si la diferencia entre las dos
       pendientes resiste un test; si no, el panel sigue informando el modelo
       simétrico y dice que se probó.                                        */
    var asim = null;
    var nNeg = xs.filter(function(x){ return x < 0; }).length;
    var nPos = xs.length - nNeg;
    if(xs.length >= RP_ENSO_MIN_ASIM && nNeg >= RP_ENSO_MIN_LADO && nPos >= RP_ENSO_MIN_LADO){
      var Xa = xs.map(function(x,k){
        var fila = [1, Math.min(x,0), Math.max(x,0)];
        if(usaTend) fila.push((ts[k]-mt)/10);
        return fila;
      });
      var fa = rpOls(Xa, ys);
      if(fa){
        var bNeg = fa.beta[1], bPos = fa.beta[2];
        var seDif = rpSeContraste(fa, usaTend ? [0,1,-1,0] : [0,1,-1]);
        var tDif  = (isFinite(seDif) && seDif > 0) ? (bNeg - bPos)/seDif : NaN;
        asim = {
          bNeg: bNeg, bPos: bPos, seNeg: fa.se[1], sePos: fa.se[2],
          nNeg: nNeg, nPos: nPos,
          // efecto a índice −1 y a índice +1, en shock de rinde
          efNina: -bNeg, efNino: bPos,
          seDif: seDif, tDif: tDif,
          distinta: isFinite(tDif) && Math.abs(tDif) > 1.96
        };
      }
    }

    out.push({
      asim: asim,
      nombre:c.nombre, i:c.i,
      // La grilla se carga en qq/ha; acá se pasa a tn/ha porque el stress test
      // y la columna de media se muestran en toneladas.
      media: rpMedia(c.serie.filter(function(x){return x!=null&&isFinite(x);}))/10,
      ventana: vent, ventanaPref: rpVentanaCultivo(c.nombre),
      n:xs.length, b:b, seB:seB, t:(isFinite(seB)&&seB>0)? b/seB : NaN,
      lo: b - 1.96*seB, hi: b + 1.96*seB,
      firme: isFinite(seB) && seB>0 && Math.abs(b/seB) > 1.96,
      conTend: usaTend,
      bTend:  usaTend ? fit.beta[2] : null,
      seTend: usaTend ? fit.se[2]   : null,
      tendFirme: usaTend && fit.se[2] > 0 && Math.abs(fit.beta[2]/fit.se[2]) > 1.96
    });
    if(usaTend) tendencias.push(fit.beta[2]);
  });
  if(!out.length) return null;

  // Encogimiento hacia el efecto común (James-Stein): varianza entre cultivos
  // descontando el error de medición. Si el ruido explica toda la dispersión,
  // todos los cultivos colapsan al promedio.
  var bs = out.map(function(o){ return o.b; });
  var bProm = rpMedia(bs);
  var varObs = out.length>1 ? bs.reduce(function(s,x){ return s+(x-bProm)*(x-bProm); },0)/(out.length-1) : 0;
  var varErr = rpMedia(out.map(function(o){ return isFinite(o.seB)? o.seB*o.seB : 0; }));
  var varEntre = Math.max(0, varObs - varErr);
  out.forEach(function(o){
    var w = (varEntre>0 && isFinite(o.seB)) ? varEntre/(varEntre + o.seB*o.seB) : 0;
    o.peso = w;
    o.bEnc = w*o.b + (1-w)*bProm;
  });
  return { cultivos:out, enso:enso, nConOni:idx.length, bProm:bProm,
           indice:RP_INDICE, conTend:out.some(function(o){ return o.conTend; }),
           tendProm: tendencias.length ? rpMedia(tendencias) : null,
           asimProbada: out.some(function(o){ return o.asim; }),
           asimDetectada: out.some(function(o){ return o.asim && o.asim.distinta; }) };
}

// Producción del planteo cargado bajo un ONI dado (tn), y la peor campaña real.
function rpEnsoStress(reg){
  var has = RP.has || {};
  var usados = reg.cultivos.filter(function(c){ return (has[c.nombre]||0) > 0; });
  if(!usados.length) return null;
  var haTot = usados.reduce(function(s,c){ return s + has[c.nombre]; }, 0);
  var base  = usados.reduce(function(s,c){ return s + has[c.nombre]*c.media; }, 0);
  var bajo  = function(oni){
    return usados.reduce(function(s,c){ return s + has[c.nombre]*c.media*(1 + c.bEnc*oni); }, 0);
  };
  // Peor campaña observada: solo las que tienen dato en todos los cultivos sembrados
  var peor = null;
  RP.filas.forEach(function(f, i){
    var tn = 0, completo = true;
    usados.forEach(function(c){
      var v = f.v[c.i];
      if(v==null || !isFinite(v)) { completo = false; return; }
      tn += has[c.nombre]*v/10;      // qq/ha → tn/ha
    });
    if(completo && (!peor || tn < peor.tn)) peor = { camp:f.camp, tn:tn };
  });
  return { haTot:haTot, base:base, bajo:bajo, peor:peor, usados:usados,
           sup: rpSuperficie(usados.map(function(c){ return c.nombre; })) };
}

function rpRenderEnso(){
  var cont = document.getElementById('rp_enso');
  if(!cont) return;
  var reg = rpEnsoRegresion();
  if(!reg){
    var enso0 = rpEnsoSerie();
    var reconocidas = enso0.filter(function(e){ return e.oni!=null; }).length;
    cont.innerHTML = '<div class="rp-sub">Análisis condicional por clima · ENSO</div>'
      + '<div class="rp-vacio">'
      + (reconocidas===0
          ? 'No se pudo reconocer ninguna campaña contra la tabla de índices climáticos. Revisá que las etiquetas tengan la forma 23/24 o 2023/24.'
          : 'Se necesitan al menos 6 campañas con índice climático conocido (hay '+reconocidas+') y 5 por cultivo.')
      + '</div>';
    return;
  }

  var pc = function(x,d){ return (x>=0?'+':'−') + rpFmt(Math.abs(x*100), d==null?1:d) + '%'; };
  var DOM = 0.25;                                   // dominio de la barra: ±25%
  var pos = function(v){ return Math.max(0, Math.min(100, (v+DOM)/(2*DOM)*100)); };

  var IX = RP_INDICE_NOMBRE[reg.indice];            // ONI o RONI, para los textos

  var h = '<div class="rp-sub">Análisis condicional por clima · ENSO</div>';
  h += '<p class="rp-expl">El modelo histórico sigue siendo el que manda: usa todas las campañas y es el que alimenta la combinación de menor riesgo. '
    +  'Esta capa le agrega una pregunta: <b>cuánto se corre el rinde de cada cultivo según el estado del Pacífico</b>, y qué le pasa a tu planteo si la campaña viene Niña.</p>';

  // ── selector de índice ──
  h += '<div class="rp-enso-sel">'
    +  '<span class="k">Índice</span>'
    +  '<button type="button" class="'+(reg.indice==='oni'?'on':'')+'" onclick="rpSetIndice(\'oni\')">ONI</button>'
    +  '<button type="button" class="'+(reg.indice==='roni'?'on':'')+'" onclick="rpSetIndice(\'roni\')">RONI</button>'
    +  '<span class="n">'
    +  (reg.indice==='oni'
        ? 'Anomalía de temperatura del Pacífico central (Niño 3.4). Es el índice estándar y el que define el listado de episodios de la NOAA.'
        : 'Igual que el ONI pero descontándole el calentamiento promedio de todo el trópico, para que un Pacífico apenas más cálido que el resto no cuente como Niño.')
    +  '</span></div>';

  // ── tira de campañas ──
  h += '<div class="rp-enso-tira-wrap"><div class="rp-enso-tira">';
  reg.enso.forEach(function(e){
    var cls = e.ev==='Niño'?'nino':e.ev==='Niña'?'nina':e.ev==='Neutro'?'neutro':'sd';
    h += '<div class="rp-enso-camp '+cls+'">'
      +  '<div class="et">'+e.camp+'</div>'
      +  '<div class="oni">'+(e.oni==null?'—':(e.oni>0?'+':'')+rpFmt(e.oni,1))+'</div>'
      +  '<div class="ev">'+e.ev+'</div></div>';
  });
  h += '</div></div>';
  h += '<div class="rp-enso-leyenda">'
    +  '<span><i class="nino"></i>Niño · Pacífico cálido</span>'
    +  '<span><i class="neutro"></i>Neutro</span>'
    +  '<span><i class="nina"></i>Niña · Pacífico frío</span>'
    +  '<span><i class="sd"></i>Sin dato</span></div>';
  h += '<p class="rp-expl">El número es el <b>índice '+IX+'</b> de diciembre-enero-febrero, la ventana que cubre floración y llenado de los cultivos de verano. '
    +  'Se resuelve solo desde la etiqueta de la campaña; no hay nada que clasificar a mano. Las campañas sin dato quedan fuera del cálculo. '
    +  (reg.indice==='oni'
        ? 'La etiqueta Niño/Niña es la del <b>listado oficial de episodios</b> de la NOAA, que pide cinco trimestres encadenados por encima de ±0,5: por eso alguna campaña puede figurar Niña con un DJF de −0,08, porque el episodio sí persistió.'
        : 'La NOAA no publica un listado de episodios para el RONI, así que acá la etiqueta sale del <b>umbral ±0,5 sobre el propio RONI</b> y no es comparable con la clasificación oficial. El cálculo no la usa: la regresión va contra el valor, no contra la etiqueta.')
    +  '</p>';

  // ── sensibilidad por cultivo ──
  h += '<div class="rp-sub" style="margin-top:20px">Sensibilidad de cada cultivo</div>';
  h += '<div class="rp-tabla-wrap"><table class="rp-tabla rp-tabla-riesgo"><thead><tr>'
    +  '<th style="text-align:left">Cultivo</th>'
    +  '<th>Media<small>tn/ha</small></th>'
    +  '<th>Ventana<small>período crítico</small></th>'
    +  '<th>Campañas<small>con dato</small></th>'
    +  '<th>Niña típica<small>'+IX+' −1</small></th>'
    +  '<th>Niño típico<small>'+IX+' +1</small></th>'
    +  '<th style="min-width:190px">Intervalo 95% · Niña<small>−25% · 0 · +25%</small></th>'
    +  '<th>Evidencia</th></tr></thead><tbody>';
  reg.cultivos.forEach(function(c){
    // efecto a ONI −1: el encogido para mostrar, el crudo para el intervalo
    var ef = -c.bEnc, lo = -c.hi, hi = -c.lo;
    var izq = Math.min(pos(lo), pos(hi)), der = Math.max(pos(lo), pos(hi));
    var ttl = c.nombre+': '+pc(ef)+' a '+IX+' −1 · intervalo '+pc(lo)+' a '+pc(hi)+' · '+c.n+' campañas'
            + (c.conTend ? ' · neto de una tendencia de '+pc(c.bTend)+' por década' : '');
    h += '<tr class="'+(c.firme?'':'rp-enso-flojo')+'">'
      +  '<td class="rp-nom">'+c.nombre+'</td>'
      +  '<td>'+rpFmt(c.media,1)+'</td>'
      +  '<td'+(c.ventana!==c.ventanaPref
            ? ' title="Su período crítico es '+RP_VENTANA_NOMBRE[c.ventanaPref]+', pero esa ventana no está cargada en todas las campañas con rinde, así que se usa dic-feb para no mezclar."'
            : '')+'>'
      +  RP_VENTANA_NOMBRE[c.ventana]
      +  (c.ventana!==c.ventanaPref ? ' <span style="color:var(--gris-l)">*</span>' : '')
      +  '</td>'
      +  '<td>'+c.n+'</td>'
      // Si el modelo asimétrico detectó que las dos puntas son distintas, se
      // muestran por separado: ahí el espejo deja de ser una simplificación
      // razonable y pasa a ser una afirmación falsa sobre estos datos.
      +  '<td style="font-weight:700">'
         + (c.asim && c.asim.distinta ? pc(c.asim.efNina)+' <span style="color:var(--oro-l)" title="Estimada por separado: con esta serie la respuesta a Niña y a Niño son distintas.">†</span>'
            : (c.firme?pc(ef):'—'))
      +  '</td>'
      // El modelo es lineal en el ONI, así que el efecto de un Niño típico es
      // el espejo exacto del de una Niña. Se muestra igual porque el productor
      // piensa en años, no en pendientes; la nota de abajo aclara que es
      // simétrico por construcción y no una segunda medición.
      +  '<td style="font-weight:700">'
         + (c.asim && c.asim.distinta ? pc(c.asim.efNino)+' <span style="color:var(--oro-l)">†</span>'
            : (c.firme?pc(-ef):'—'))
      +  '</td>'
      +  '<td><div class="rp-enso-bar" title="'+ttl+'">'
        +  '<span class="tick" style="left:0"></span><span class="tick" style="left:25%"></span>'
        +  '<span class="tick" style="left:75%"></span><span class="tick" style="left:calc(100% - 1px)"></span>'
        +  '<span class="eje"></span>'
        +  '<span class="ic" style="left:'+izq+'%;width:'+(der-izq)+'%"></span>'
        +  '<span class="tope" style="left:'+izq+'%"></span><span class="tope" style="left:'+der+'%"></span>'
        +  '<span class="pt" style="left:'+pos(ef)+'%"></span>'
      +  '</div></td>'
      +  '<td>'+(c.firme ? '<span class="rp-enso-chip firme">Firme</span>'
                         : '<span class="rp-enso-chip">No concluyente</span>')+'</td>'
      +  '</tr>';
  });
  h += '</tbody></table></div>';
  h += '<p class="rp-expl">El efecto se estima con una regresión del shock de rinde sobre el valor del '+IX+', usando las '+reg.nConOni+' campañas con dato. '
    +  'No se parten las campañas en tres grupos: con series de este largo quedarían 4 o 5 por grupo y el efecto dejaría de ser medible. '
    +  'El punto es la estimación y la línea el intervalo de confianza; <b>cuando cruza el cero el panel lo dice</b> en lugar de mostrar un número que no se sostiene.</p>';

  // ── control de tendencia ──
  if(reg.conTend){
    h += '<p class="rp-expl"><b>El efecto está medido neto de la tendencia de la serie.</b> '
      +  'Con '+reg.nConOni+' campañas el rinde no es plano: sube por mejora genética y de manejo'
      +  (reg.tendProm!=null ? ' —acá, alrededor de <b>'+pc(reg.tendProm)+' por década</b> en promedio de los cultivos—' : '')
      +  ' y esa suba no es clima. Si el índice también se corre con los años, una regresión simple le atribuye al Pacífico una parte de la mejora tecnológica. '
      +  'Por eso la campaña entra como segundo regresor y lo que se muestra es el efecto climático <b>a igualdad de año</b>. '
      +  'Sobre un cultivo simulado con tendencia tecnológica y sin ningún efecto climático real, la regresión sin este control marca efecto «firme» hasta en 1 de cada 8 casos; con el control, en 1 de cada 20, que es lo que corresponde. '
      +  'Y no se paga con precisión: controlando la tendencia el efecto verdadero se detecta <b>más</b> seguido, no menos.</p>';
  } else {
    h += '<p class="rp-expl">Con '+reg.nConOni+' campañas <b>no se controla la tendencia de la serie</b>: por debajo de '+RP_ENSO_MIN_TEND+' campañas la tendencia y el clima no se pueden separar con confianza y meterla al modelo solo resta precisión. '
      +  'La contrapartida es que si el rinde de la serie viene subiendo por mejora tecnológica, parte de esa suba puede quedar mezclada con el efecto climático. '
      +  'Con '+RP_ENSO_MIN_TEND+' campañas o más el panel la separa solo.</p>';
  }

  h += '<p class="rp-expl">Cada cultivo se mide con la ventana de su <b>período crítico</b>, no con una sola para todos: '
    +  'el trigo define rendimiento en set-nov y para esa fecha el verano todavía no pasó, mientras que un cultivo de segunda florece en feb-mar. '
    +  'Medirlos a todos con la misma ventana es medir a varios con el clima de un momento que no vivieron. '
    +  'Las cuatro ventanas están cargadas desde el 90/91 para los dos índices; un asterisco significa que en esta serie esa ventana no está disponible en todas las campañas con rinde y se usó dic-feb, para no mezclar ventanas dentro de la misma serie.</p>';
  // ── asimetría Niña / Niño ──
  if(reg.asimDetectada){
    var asims = reg.cultivos.filter(function(c){ return c.asim && c.asim.distinta; });
    h += '<p class="rp-expl"><b>Las dos puntas se midieron por separado y salieron distintas.</b> '
      +  'Con '+reg.nConOni+' campañas ya hay datos para estimar una pendiente para el lado Niña y otra para el lado Niño en vez de suponerlas espejo. '
      +  'Donde la diferencia resiste el test, la tabla muestra cada punta con su propio número y lo marca con †: '
      +  asims.map(function(c){
           return '<b>'+c.nombre+'</b> '+pc(c.asim.efNina)+' con Niña contra '+pc(c.asim.efNino)+' con Niño';
         }).join(' · ')
      +  '. En los demás cultivos se probó la asimetría y no se distingue del ruido, así que siguen con el modelo simétrico.</p>';
  } else if(reg.asimProbada){
    h += '<p class="rp-expl">Las columnas de Niña y Niño son <b>espejo una de la otra</b>: el modelo supone que el efecto crece parejo con el '+IX+'. '
      +  'Con '+reg.nConOni+' campañas el panel <b>probó estimarlas por separado</b> —una pendiente para cada lado— y la diferencia no se distingue del ruido en ningún cultivo, '
      +  'así que informa la versión simétrica, que es más precisa. Probablemente la asimetría exista igual: una sequía suele pegar más fuerte de lo que ayuda un año húmedo, '
      +  'pero con estos datos no se puede afirmar cuánto.</p>';
  } else {
    h += '<p class="rp-expl">Las columnas de Niña y Niño son <b>espejo una de la otra por construcción</b>: el modelo supone que el efecto crece parejo con el '+IX+', así que lo que una Niña saca, un Niño lo pone. '
      +  'Probablemente la realidad sea asimétrica —una sequía suele pegar más fuerte de lo que ayuda un año húmedo— pero medir las dos puntas por separado necesita más campañas de las que hay: '
      +  'con una serie de este largo, aun una asimetría grande se detecta menos de una vez de cada cinco, y el error de cada punta se duplica. '
      +  'Desde '+RP_ENSO_MIN_ASIM+' campañas, con al menos '+RP_ENSO_MIN_LADO+' de cada lado, el panel las estima solo.</p>';
  }

  // ── stress test del planteo ──
  var st = rpEnsoStress(reg);
  h += '<div class="rp-sub" style="margin-top:20px">Qué le pasa a tu planteo</div>';
  if(!st){
    h += '<div class="rp-vacio">Cargá las hectáreas en «Simulá tu planteo» para ver el efecto del clima sobre tu propia combinación.</div>';
  } else {
    var escenarios = [
      ['Niña típica', -1], ['Neutro', 0], ['Niño típico', 1]
    ];
    h += '<div class="rp-enso-kpis">';
    escenarios.forEach(function(e){
      var tn = st.bajo(e[1]), dif = tn/st.base - 1;
      var cls = Math.abs(dif)<0.0005 ? 'cero' : (dif<0 ? 'baja' : 'sube');
      h += '<div class="rp-enso-kpi"><div class="k">'+e[0]+'</div>'
        +  '<div class="v">'+rpFmt(tn,0)+'<small>tn</small></div>'
        +  '<div class="d '+cls+'">'+pc(dif)+' vs media histórica</div></div>';
    });
    if(st.peor){
      var difP = st.peor.tn/st.base - 1;
      h += '<div class="rp-enso-kpi peor"><div class="k">Peor campaña ('+st.peor.camp+')</div>'
        +  '<div class="v">'+rpFmt(st.peor.tn,0)+'<small>tn</small></div>'
        +  '<div class="d baja">'+pc(difP)+' vs media histórica</div></div>';
    }
    h += '</div>';

    // Escenario de pronóstico: la campaña que se está decidiendo todavía no
    // tiene ONI observado, y es justo la que importa. Va separado y marcado,
    // porque descansa en una previsión y no en la serie.
    var pr = RP_ONI_PRONOSTICO;
    // El pronóstico puede estar publicado en un índice y no en el otro. Si falta
    // el del índice activo se usa el que haya y se avisa, en lugar de ocultar
    // la campaña que justamente se está decidiendo.
    var prV = null, prIX = IX, prPrestado = false;
    if(pr){
      if(pr[reg.indice] && pr[reg.indice].djf != null){ prV = pr[reg.indice]; }
      else if(pr.oni && pr.oni.djf != null){ prV = pr.oni;  prIX = 'ONI';  prPrestado = true; }
      else if(pr.roni && pr.roni.djf != null){ prV = pr.roni; prIX = 'RONI'; prPrestado = true; }
    }
    if(pr && prV){
      // cada cultivo entra con el valor de SU ventana en el pronóstico
      var tnPr = st.usados.reduce(function(s,c){
        var x = prV[c.ventana];
        if(x==null) x = prV.djf;
        return s + (RP.has[c.nombre]||0)*c.media*(1 + c.bEnc*x);
      }, 0);
      var difPr = tnPr/st.base - 1;
      var clsPr = Math.abs(difPr)<0.0005 ? 'cero' : (difPr<0 ? 'baja' : 'sube');
      var fecha = pr.fecha ? new Date(pr.fecha+'T12:00:00Z').toLocaleDateString('es-AR') : null;
      var dias  = pr.fecha ? Math.round((Date.now()-new Date(pr.fecha+'T12:00:00Z').getTime())/86400000) : null;
      h += '<div class="rp-enso-pron">'
        +  '<div class="rp-enso-pron-k">Campaña '+pr.camp+' · según pronóstico</div>'
        +  '<div class="rp-enso-pron-fila">'
        +  '<div class="rp-enso-pron-v '+clsPr+'">'+rpFmt(tnPr,0)+'<small>tn</small></div>'
        +  '<div class="rp-enso-pron-d"><b>'+pc(difPr)+'</b> contra la media histórica de tu planteo<br>'
        +  prIX+' previsto '+(prV.djf>=0?'+':'')+rpFmt(prV.djf,1)+' · '+(pr.evento||'')
        +  '</div></div>'
        +  '<div class="rp-enso-pron-n">Esto <b>no es una campaña observada</b>: sale de un pronóstico'
        +  (pr.fuente ? ' de '+pr.fuente : '')
        +  (fecha ? ' con fecha '+fecha : '')
        +  (dias!=null && dias>45 ? ' <b class="rp-bad">— tiene '+dias+' días, conviene actualizarlo</b>' : '')
        +  '. Los pronósticos de ENSO cambian mes a mes y el de la campaña entrante es el que más se mueve.'
        +  (prPrestado
             ? ' <b>El pronóstico cargado está en '+prIX+' y la sensibilidad de arriba está medida en '+IX+'</b>, '
               + 'así que este escenario mezcla dos escalas y hay que leerlo como un orden de magnitud. '
               + 'Cargando el pronóstico en '+IX+' desde el panel de administración, el número queda consistente.'
             : '')
        +  '</div>'
        +  '</div>';
    }
    h += '<p class="rp-expl">Sobre las <b>'+rpFmt(st.haTot,0)+' ha sembradas</b> de tu planteo'
      +  (st.sup && st.sup.solape>0
           ? ', que son <b>'+rpFmt(st.sup.fisica,0)+' ha de campo</b> porque '
             + st.sup.pares.map(function(p){ return p.segunda+' va sobre el lote de '+p.invierno; }).join(' y ')
             + '. Las toneladas se cuentan sobre lo sembrado, que es lo que se cosecha'
           : '')
      +  '. El panel evalúa la asignación que vos elegiste; no propone una cartera climática. '
      +  'Medir un planteo fijo necesita muchos menos datos que optimizar uno, y es lo único que una serie de este largo sustenta.</p>';
  }

  // ── método ──
  h += '<div class="rp-enso-met">'
    +  '<div class="t">Lo que este cálculo no muestra, y por qué</div>'
    +  '<ul>'
    +  '<li><b>Correlaciones por evento.</b> Con 5 campañas Niña, una correlación real de 0,50 se estima con un intervalo de −0,46 a 0,94: no responde si los cultivos fallan juntos, lo simula.</li>'
    +  '<li><b>Cartera óptima por evento.</b> El peso de mínima varianza de dos cultivos con esa submuestra tiene un error de ±51 puntos porcentuales.</li>'
    +  '<li><b>CVaR 10%, P10 y mínimo por evento.</b> Con 5 campañas el percentil 10 cae debajo de la observación más baja: se extrapola en vez de medirse.</li>'
    +  '<li><b>Corte por ambiente.</b> Divide la muestra otra vez y deja celdas de una o dos campañas.</li>'
    +  '</ul>'
    +  '<p>Dos supuestos: el modelo es <b>lineal en el '+IX+'</b>, así que Niña y Niño salen simétricos aunque una sequía probablemente pegue más fuerte de lo que ayuda un año húmedo. '
    +  'Y el efecto de cada cultivo está <b>encogido hacia el promedio</b> de los cultivos en proporción a su precisión, para que uno con pocos datos no muestre una sensibilidad que es ruido.</p>'
    +  '<p><b>Por qué el ONI está por defecto y no el RONI.</b> El RONI es conceptualmente mejor: le descuenta al Pacífico el calentamiento del resto del trópico, '
    +  'y con eso campañas como la 24/25 o la 25/26 pasan de Neutro a Niña, que es más parecido a lo que se vivió en el lote. '
    +  'El problema es medible: en esta serie el RONI <b>deriva unos −0,25 por década</b> en las cuatro ventanas, mientras que el ONI no muestra ninguna deriva. '
    +  'Un regresor que deriva contra un rinde que sube por tecnología produce efectos climáticos que no existen. '
    +  'Con el control de tendencia activado ese problema desaparece y los dos índices quedan parejos, así que el selector es una elección real y no una trampa; '
    +  'el ONI queda por defecto porque es el que define la clasificación oficial de episodios y el que usa el resto de la cadena. '
    +  'Mirar los dos y comparar es mejor que elegir uno a ciegas: si el efecto aparece con ambos, es más creíble que si aparece solo con uno.</p>'
    +  '</div>';

  cont.innerHTML = h;
}

/* ============================================================
   RINDE ESPERADO Y RINDE A PROTEGER
   ------------------------------------------------------------
   Para cada cultivo:
   1) Rinde esperado de la próxima campaña. Con 10 o más campañas se
      ajusta una tendencia lineal por año de siembra, y se usa solo si
      es clara (t ≥ 2) y positiva: es la mejora tecnológica, que está
      bien documentada. Una baja «clara» en 10 a 15 campañas suele ser un
      grupo de años malos (sequía, chicharrita), y proyectarla bajaría el
      esperado sin fundamento: se muestra, pero no se aplica. Sin
      tendencia, el esperado es la media.
   2) Rango del rinde: esperado ± 1 desvío (68%: 2 de cada 3 campañas)
      y ± 2 desvíos (95%: 19 de cada 20), con el desvío de los
      residuos. Supone que la próxima campaña varía como la historia.
   3) Rinde a proteger: el piso del rango elegido. En pantalla los
      botones dicen «Protege +» y «Protege −» (antes «68%» y «95%»,
      que se leían al revés: el 95% parecía proteger más).
        Protege + → esperado − 1 desvío (68%);
        Protege − → esperado − 2 desvíos (95%).
      Protege − protege MENOS: pone el piso más abajo y pagaría menos veces.
      cobertura = rinde a proteger ÷ esperado.
   4) Tasa pura: la pérdida esperada debajo de ese piso, en % del rinde
      esperado, con las campañas históricas llevadas al nivel de la
      próxima (esperado + residuo). Es lo que costaría la cobertura sin
      recargos, gastos ni reaseguro: no es una prima comercial.
   5) Banda: la tasa recalculada remuestreando las campañas (1.000
      veces, con semilla fija para que el número no salte entre
      repintados). Muestra cuánto se puede mover con esta historia.
   Aforo: las columnas precargadas del departamento son promedios de
   muchos campos y varían menos que un campo. Sus desvíos se multiplican
   por RP_AFORO_DEFECTO (provisorio: sale de comparar las series de un
   productor con las de sus departamentos; hay que calibrarlo con más
   datos). El rinde esperado no se afora.
   ============================================================ */
var RP_AFORO_DEFECTO = 1.15;
var RP_ESP_MIN = 5;        // campañas mínimas para el rinde esperado
var RP_TEND_MIN = 10;      // campañas mínimas para estimar tendencia
var RP_TEND_T = 2;         // t mínimo para aplicarla (solo tendencias positivas)

// Campaña objetivo: la siguiente a la última cargada, y nunca antes de la
// campaña en curso (arranca en julio).
function rpCampaniaObjetivo(ultimoAnio){
  var hoy = new Date();
  var enCurso = hoy.getMonth() >= 6 ? hoy.getFullYear() : hoy.getFullYear() - 1;
  return Math.max((ultimoAnio || 0) + 1, enCurso);
}
function rpCampTxt(anio){ return String(anio).slice(2) + '/' + String(anio + 1).slice(2); }
function rpEsZonal(nombre){
  return !!(RP.zonal && Array.isArray(RP.zonal.cultivos) && RP.zonal.cultivos.indexOf(nombre) >= 0);
}
function rpAforo(){ return (RP.aforo != null && RP.aforo > 0) ? RP.aforo : RP_AFORO_DEFECTO; }

// Pares [año de siembra, rinde] de una columna.
function rpParesAnio(ci){
  var pares = [];
  RP.filas.forEach(function(f){
    var y = f.v[ci], a = rpAnioCamp(f.camp);
    if(y != null && isFinite(y) && a != null) pares.push([a, y]);
  });
  return pares;
}

// Ajuste sobre unos pares: con tendencia (recta) o sin ella (media).
function rpAjusteRinde(pares, conTend, anioObj){
  var n = pares.length;
  var ma = rpMedia(pares.map(function(p){ return p[0]; })), my = rpMedia(pares.map(function(p){ return p[1]; }));
  if(!conTend){
    var resid0 = pares.map(function(p){ return p[1] - my; });
    return { esperado: my, resid: resid0, sigma: rpDesvio(pares.map(function(p){ return p[1]; })), b: 0 };
  }
  var sxx = 0, sxy = 0;
  pares.forEach(function(p){ sxx += (p[0]-ma)*(p[0]-ma); sxy += (p[0]-ma)*(p[1]-my); });
  var b = sxx > 0 ? sxy/sxx : 0, a0 = my - b*ma;
  var resid = pares.map(function(p){ return p[1] - (a0 + b*p[0]); });
  var ssr = resid.reduce(function(s, r){ return s + r*r; }, 0);
  return { esperado: a0 + b*anioObj, resid: resid, sigma: n > 2 ? Math.sqrt(ssr/(n-2)) : NaN, b: b };
}

// Rinde esperado de una columna para la campaña objetivo.
function rpRindeEsperado(ci, anioObj){
  var pares = rpParesAnio(ci), n = pares.length;
  if(n < RP_ESP_MIN) return { n: n };
  // ¿Hay una tendencia clara?
  var t = 0, pendiente = 0;
  if(n >= RP_TEND_MIN){
    var aj = rpAjusteRinde(pares, true, anioObj);
    var ma = rpMedia(pares.map(function(p){ return p[0]; }));
    var sxx = pares.reduce(function(s, p){ return s + (p[0]-ma)*(p[0]-ma); }, 0);
    var se = (sxx > 0 && aj.sigma > 0) ? aj.sigma/Math.sqrt(sxx) : Infinity;
    t = isFinite(se) ? aj.b/se : 0;
    pendiente = aj.b;
  }
  var conTend = n >= RP_TEND_MIN && t >= RP_TEND_T;
  var r = rpAjusteRinde(pares, conTend, anioObj);
  r.n = n; r.t = t; r.conTend = conTend; r.pares = pares; r.anioObj = anioObj;
  r.pendiente = pendiente;
  r.bajando = n >= RP_TEND_MIN && t <= -RP_TEND_T;    // baja clara: se informa, no se proyecta
  return r;
}

// Rinde a proteger, campañas debajo y tasa pura, con nivel z (1 o 2) y aforo f.
function rpProteccion(esperado, resid, sigma, z, f){
  var prot = Math.max(0, esperado - z*f*sigma);
  var escen = resid.map(function(r){ return esperado + f*r; });   // campañas llevadas a la próxima
  var perd = escen.map(function(y){ return Math.max(0, prot - y); });
  return {
    prot: prot,
    cobertura: esperado > 0 ? prot/esperado : NaN,
    debajo: escen.filter(function(y){ return y < prot; }).length,
    tasa: esperado > 0 ? rpMedia(perd)/esperado : NaN
  };
}

// Banda de la tasa pura remuestreando las campañas. Es la misma cuenta que
// rpAjusteRinde + rpProteccion, escrita con lazos simples porque se repite
// 1.000 veces por cultivo; y se guarda por columna, así que al tipear en la
// grilla solo se recalcula la columna que cambió.
function rpBandaTasa(e, z, f){
  var clave = [z, f, e.conTend ? 1 : 0, e.anioObj, JSON.stringify(e.pares)].join('|');
  var cache = RP._bandas || (RP._bandas = {});
  if(Object.prototype.hasOwnProperty.call(cache, clave)) return cache[clave];
  var B = 1000, sem = 7919 + e.n*31 + z, n = e.n, P = e.pares, anioObj = e.anioObj;
  function azar(){ sem = (sem*16807) % 2147483647; return sem/2147483647; }
  var as = new Array(n), ys = new Array(n), res = new Array(n), tasas = [];
  for(var b=0; b<B; b++){
    var sa = 0, sy = 0, k, i;
    for(k=0; k<n; k++){ i = Math.floor(azar()*n); as[k] = P[i][0]; ys[k] = P[i][1]; sa += as[k]; sy += ys[k]; }
    var ma = sa/n, my = sy/n, esp, sig, ss = 0, r;
    if(e.conTend){
      var sxx = 0, sxy = 0;
      for(k=0; k<n; k++){ var da = as[k]-ma; sxx += da*da; sxy += da*(ys[k]-my); }
      var b1 = sxx > 0 ? sxy/sxx : 0, a0 = my - b1*ma;
      esp = a0 + b1*anioObj;
      for(k=0; k<n; k++){ r = ys[k] - (a0 + b1*as[k]); res[k] = r; ss += r*r; }
      sig = n > 2 ? Math.sqrt(ss/(n-2)) : NaN;
    } else {
      esp = my;
      for(k=0; k<n; k++){ r = ys[k] - my; res[k] = r; ss += r*r; }
      sig = n > 1 ? Math.sqrt(ss/(n-1)) : NaN;
    }
    if(!(esp > 0) || !isFinite(sig)) continue;
    var prot = Math.max(0, esp - z*f*sig), perd = 0;
    for(k=0; k<n; k++){ var y = esp + f*res[k]; if(y < prot) perd += prot - y; }
    tasas.push(perd/n/esp);
  }
  var out = (tasas.length < B/2) ? null
    : { d1: rpPercentil(tasas, 1/6), d2: rpPercentil(tasas, 5/6),
        v1: rpPercentil(tasas, 0.025), v2: rpPercentil(tasas, 0.975) };
  if(Object.keys(cache).length > 400) RP._bandas = cache = {};
  cache[clave] = out;
  return out;
}

function rpNivelProt(z){
  RP.nivelProt = (z === 2) ? 2 : 1;
  rpRenderEsperado();
}
function rpEditarAforo(val){
  var n = rpNumero(val);
  RP.aforo = (n != null && n >= 1 && n <= 3) ? n : null;
  rpRenderEsperado();
}

function rpRenderEsperado(){
  var cont = document.getElementById('rp_esperado');
  if(!cont) return;
  var ultimo = 0;
  RP.filas.forEach(function(f){
    var a = rpAnioCamp(f.camp);
    if(a != null && f.v.some(function(x){ return x != null; })) ultimo = Math.max(ultimo, a);
  });
  var obj = rpCampaniaObjetivo(ultimo);
  var z = RP.nivelProt === 2 ? 2 : 1;
  var fAforo = rpAforo();

  var filas = RP.cultivos.map(function(nom, ci){
    var e = rpRindeEsperado(ci, obj);
    e.nombre = nom; e.ci = ci; e.zonal = rpEsZonal(nom);
    return e;
  });
  var con = filas.filter(function(e){ return e.n >= RP_ESP_MIN && e.esperado > 0 && isFinite(e.sigma); });
  if(!con.length){
    RP._gauss = null;
    cont.innerHTML = '<div class="rp-sub">Rinde esperado y rinde a proteger</div>'
      + '<div class="rp-vacio">Con 5 o más campañas por cultivo se calcula el rinde esperado de la próxima campaña y el rinde a proteger.</div>';
    return;
  }
  var hayZonal = con.some(function(e){ return e.zonal; });

  var h = '<div class="rp-sub">Rinde esperado y rinde a proteger · campaña ' + rpCampTxt(obj) + '</div>';
  h += '<p class="rp-expl">Qué rinde esperar en la próxima campaña, entre qué valores suele quedar y qué rinde proteger. '
    +  'El <b>rinde a proteger</b> es el piso: con <b>Protege +</b>, la media menos un desvío (el piso del rango del 68%); con <b>Protege −</b>, la media menos dos (el del 95%). '
    +  '<b>Protege − cubre menos y cuesta menos</b>: pone el piso más abajo y pagaría menos veces.</p>';
  h += '<div class="rpe-controles"><span class="hm-vista" role="group" aria-label="Nivel de protección">'
    +  '<button type="button" class="' + (z===1 ? 'on' : '') + '" aria-pressed="' + (z===1) + '" onclick="rpNivelProt(1)"'
    +  ' title="Rinde a proteger = la media menos un desvío: cubre más campañas y cuesta más">Protege +</button>'
    +  '<button type="button" class="' + (z===2 ? 'on' : '') + '" aria-pressed="' + (z===2) + '" onclick="rpNivelProt(2)"'
    +  ' title="Rinde a proteger = la media menos dos desvíos: cubre solo las campañas muy malas y cuesta menos">Protege −</button>'
    +  '</span>';
  if(hayZonal){
    h += '<label class="rpe-aforo">Aforo de las series del departamento'
      +  '<input type="text" inputmode="decimal" value="' + rpFmt(fAforo, 2) + '" onchange="rpEditarAforo(this.value)" title="Entre 1 y 3. Multiplica la variabilidad de las columnas precargadas del departamento">'
      +  '</label>';
  }
  h += '</div>';

  h += '<div class="rp-tabla-wrap"><table class="rp-tabla rp-tabla-riesgo"><thead><tr>'
    +  '<th>Cultivo</th>'
    +  '<th>Rinde esperado<br><small>qq/ha · tendencia</small></th><th>Rango 68%<br><small>qq/ha</small></th><th>Rango 95%<br><small>qq/ha</small></th>'
    +  '<th>Rinde a proteger<br><small>qq/ha (cobertura)</small></th><th>Campañas debajo</th>'
    +  '<th>Tasa pura<br><small>% del valor esperado</small></th><th>Banda de la tasa<br><small>2 de cada 3 veces</small></th>'
    +  '<th>Prima pura<br><small>USD</small></th>'
    +  '</tr></thead><tbody>';
  var faltaUsd = false, gauss = [];
  filas.forEach(function(e){
    if(!(e.n >= RP_ESP_MIN && e.esperado > 0 && isFinite(e.sigma))){
      h += '<tr class="rp-sin"><td class="rp-nom">' + rpEsc(e.nombre) + '</td>'
        +  '<td colspan="8" class="rp-sin-txt">Necesita al menos ' + RP_ESP_MIN + ' campañas con dato (tiene ' + e.n + ')</td></tr>';
      return;
    }
    var f = e.zonal ? fAforo : 1;
    var s = f*e.sigma;
    var p = rpProteccion(e.esperado, e.resid, e.sigma, z, f);
    var banda = rpBandaTasa(e, z, f);
    var ha = (RP.has || {})[e.nombre];
    var precio = null;
    if(ha > 0){ var d = rpPrecioCultivo(e.nombre, e.ci); precio = d && d.precioFut; }
    var usd = (ha > 0 && precio > 0 && isFinite(p.tasa)) ? ha * p.tasa*e.esperado/10 * precio : null;
    if(ha > 0 && usd == null) faltaUsd = true;
    var tend = e.conTend
      ? '<small>tendencia +' + rpFmt(e.b, 2) + '/año</small>'
      : e.bajando
        ? '<small title="Los rindes vienen bajando, pero no se proyecta la baja: se usa la media">baja ' + rpFmt(e.pendiente, 2) + '/año, no se usa</small>'
        : '<small title="' + (e.n < RP_TEND_MIN ? 'Con menos de ' + RP_TEND_MIN + ' campañas no se estima tendencia' : 'La pendiente no es clara: se usa la media') + '">sin tendencia</small>';
    h += '<tr>'
      + '<td class="rp-nom">' + rpEsc(e.nombre) + (e.zonal ? ' <span class="rpe-tag" title="Promedio del departamento, aforado ×' + rpFmt(f,2) + '">depto</span>' : '') + '</td>'
      + '<td><b>' + rpFmt(e.esperado, 1) + '</b>' + tend + '</td>'
      + '<td>' + rpFmt(Math.max(0, e.esperado - s), 1) + '–' + rpFmt(e.esperado + s, 1) + '</td>'
      + '<td>' + rpFmt(Math.max(0, e.esperado - 2*s), 1) + '–' + rpFmt(e.esperado + 2*s, 1) + '</td>'
      + '<td>' + rpFmt(p.prot, 1) + ' <small>(' + rpFmt(p.cobertura*100, 0) + '%)</small></td>'
      + '<td>' + p.debajo + ' de ' + e.n + '</td>'
      + '<td>' + rpFmt(p.tasa*100, 1) + '%</td>'
      + '<td>' + (banda ? rpFmt(banda.d1*100, 1) + '–' + rpFmt(banda.d2*100, 1) + '%'
                 + '<small>19 de 20: ' + rpFmt(banda.v1*100, 1) + '–' + rpFmt(banda.v2*100, 1) + '%</small>' : '—') + '</td>'
      + '<td>' + (usd != null ? rpFmt(usd, 0) : '—') + '</td>'
      + '</tr>';
    gauss.push({
      nombre: e.nombre, zonal: e.zonal, esperado: e.esperado, s: s, prot: p.prot, cobertura: p.cobertura,
      tend: e.conTend ? 'tendencia +' + rpFmt(e.b, 2) + '/año' : (e.bajando ? 'baja, no se usa' : 'sin tendencia')
    });
  });
  h += '</tbody></table></div>';

  h += '<p class="rp-expl rpe-gauss-txt"><b>La campana</b> muestra cómo se repartiría el rinde de la próxima campaña si varía como la historia, con una variación normal. '
    +  'Es la misma para todos los cultivos: debajo de cada línea están sus qq/ha. '
    +  'Lo sombreado queda por debajo del rinde a proteger: con Protege +, el 16% de las campañas (1 de cada 6); con Protege −, el 2,3% (1 de cada 44). '
    +  'Lo que pasó en tu historia está en «Campañas debajo». Pasá el mouse por la campana para ver el rinde de cada cultivo en cada punto.</p>';
  h += '<div class="rp-graf-caja"><div class="rp-graf-scroll" onmousemove="rpGaussMover(event)" onmouseleave="rpGaussSalir()">'
    +  rpGaussSvg(gauss, z) + '</div><div class="rp-tip" style="display:none"></div></div>';

  var avisos = [];
  if(faltaUsd) avisos.push('Para ver la prima en dólares de un cultivo con hectáreas, elegí su futuro en «Costos y precio necesario».');
  if(con.some(function(e){ return e.n < 10; })){
    avisos.push('Con menos de 10 campañas la tasa y su banda son muy inestables: tomalas como orden de magnitud.');
  }
  if(avisos.length) h += '<div class="rp-avisos">' + avisos.map(function(a){ return '<div class="rp-aviso">⚠ ' + a + '</div>'; }).join('') + '</div>';

  h += '<div class="rp-glosario"><b>Cómo leerlo.</b> '
    +  '<b>Rinde esperado</b>: la media, o la tendencia si con 10 o más campañas es clara y positiva (una baja se muestra pero no se proyecta). '
    +  '<b>Rango</b>: entre qué valores quedaría el rinde 2 de cada 3 campañas (68%) o 19 de cada 20 (95%), si la próxima varía como la historia. '
    +  '<b>Cobertura</b>: el rinde a proteger como % del esperado; cambia por cultivo porque cada uno varía distinto. '
    +  '<b>Campañas debajo</b>: cuántas de las cargadas, llevadas al nivel de la próxima, habrían quedado por debajo del piso. '
    +  '<b>Tasa pura</b>: la pérdida esperada debajo del piso, en % del valor esperado. Es lo que costaría la cobertura <b>sin recargos, gastos ni reaseguro</b>: no es una prima comercial. '
    +  '<b>Banda</b>: cuánto se mueve la tasa con otras combinaciones de las mismas campañas. '
    +  (hayZonal ? '<b>Aforo</b>: las columnas marcadas «depto» son promedios del departamento; un campo varía más, así que su variabilidad se multiplica por el factor (×' + rpFmt(RP_AFORO_DEFECTO, 2) + ' por defecto, provisorio). ' : '')
    +  'Es una simulación informativa, no una recomendación ni una cotización.'
    +  '</div>';
  cont.innerHTML = h;
}

/* ---------- Campana del rinde a proteger ----------
   Una sola normal para todos los cultivos, en desvíos respecto del
   rinde esperado; debajo, alineados con cada línea, los qq/ha de cada
   cultivo (rinde a proteger con su cobertura, y rinde esperado con su
   tendencia). La línea dorada es el nivel elegido y la punteada el
   otro. Lo sombreado es la parte de la campana debajo del rinde a
   proteger: 15,9% con Protege + y 2,3% con Protege −. Es la
   referencia normal, no lo observado (eso es «Campañas debajo»).
   Al pasar el mouse, una línea vertical da el rinde de cada cultivo
   en ese punto (esperado + k desvíos, con el aforo de la tabla) y qué
   parte de las campañas quedaría por debajo. */
var RP_GAUSS = { W: 960, L: 36, R: 36, K: 3.6, top: 46, alto: 176 };

function rpPdfNormal(k){ return Math.exp(-k*k/2) / Math.sqrt(2*Math.PI); }
// Acumulada de la normal estándar (Abramowitz y Stegun 7.1.26; error < 1,5e-7).
function rpCdfNormal(k){
  var t = 1 / (1 + 0.3275911 * Math.abs(k) / Math.SQRT2);
  var e = 1 - ((((1.061405429*t - 1.453152027)*t + 1.421413741)*t - 0.284496736)*t + 0.254829592)*t*Math.exp(-k*k/2);
  return k >= 0 ? (1 + e)/2 : (1 - e)/2;
}

function rpGaussSvg(filas, z){
  var C = RP_GAUSS, kx = (C.W - C.L - C.R) / (2*C.K), eje = C.top + C.alto, pmax = rpPdfNormal(0);
  function X(k){ return C.L + (k + C.K) * kx; }
  function Y(k){ return eje - rpPdfNormal(k) / pmax * C.alto; }
  function n(v){ return v.toFixed(1); }
  var otro = z === 1 ? 2 : 1;
  // El nombre del cultivo va a la izquierda, alineado a la derecha contra la
  // columna del rinde a proteger (se mueve con ella al cambiar de nivel).
  var xp = X(-z), xe = X(0), xo = X(-otro), xc = xp - 62;
  var hy = eje + 56, fy = eje + 96, paso = 38, H = fy + filas.length * paso - 10;
  var curva = '', cola = 'M' + n(X(-C.K)) + ',' + eje, k;
  for(k = -C.K; k <= C.K + 1e-9; k += 0.05) curva += (curva ? 'L' : 'M') + n(X(k)) + ',' + n(Y(k));
  for(k = -C.K; k < -z - 1e-9; k += 0.05) cola += 'L' + n(X(k)) + ',' + n(Y(k));
  cola += 'L' + n(xp) + ',' + n(Y(-z)) + 'L' + n(xp) + ',' + eje + 'Z';

  var s = '';
  // Guías que bajan de las líneas a sus columnas.
  s += '<line x1="' + n(xp) + '" x2="' + n(xp) + '" y1="' + eje + '" y2="' + (hy - 15) + '" class="rp-gauss-guia rp-gauss-guia-p"/>'
    +  '<line x1="' + n(xe) + '" x2="' + n(xe) + '" y1="' + eje + '" y2="' + (hy - 15) + '" class="rp-gauss-guia"/>';
  // Lo que queda debajo del rinde a proteger, la curva y el eje en desvíos.
  s += '<path d="' + cola + '" class="rp-gauss-cola"/>'
    +  '<path d="' + curva + '" class="rp-gauss-curva"/>'
    +  '<line x1="' + C.L + '" x2="' + (C.W - C.R) + '" y1="' + eje + '" y2="' + eje + '" class="rp-g-eje"/>';
  for(k = -3; k <= 3; k++){
    s += '<line x1="' + n(X(k)) + '" x2="' + n(X(k)) + '" y1="' + eje + '" y2="' + (eje + 4) + '" class="rp-g-eje"/>'
      +  '<text x="' + n(X(k)) + '" y="' + (eje + 16) + '" class="rp-g-tick" text-anchor="middle">' + (k > 0 ? '+' + k : k < 0 ? '−' + (-k) : '0') + '</text>';
  }
  s += '<text x="' + (C.W - C.R) + '" y="' + (eje + 32) + '" class="rp-g-tick" text-anchor="end">desvíos respecto del rinde esperado</text>';
  // El otro nivel (referencia punteada), el esperado y el rinde a proteger elegido.
  s += '<line x1="' + n(xo) + '" x2="' + n(xo) + '" y1="' + (C.top + 6) + '" y2="' + eje + '" class="rp-gauss-ref"/>'
    +  '<text x="' + n(xo) + '" y="' + C.top + '" class="rp-gauss-lbl-s" text-anchor="middle">' + (otro === 1 ? 'Protege +' : 'Protege −') + '</text>';
  s += '<line x1="' + n(xe) + '" x2="' + n(xe) + '" y1="' + (C.top - 14) + '" y2="' + eje + '" class="rp-gauss-esp"/>'
    +  '<text x="' + n(xe) + '" y="' + (C.top - 21) + '" class="rp-gauss-lbl" text-anchor="middle">Rinde esperado</text>';
  s += '<line x1="' + n(xp) + '" x2="' + n(xp) + '" y1="' + (C.top - 14) + '" y2="' + eje + '" class="rp-gauss-prot"/>'
    +  '<text x="' + n(xp) + '" y="' + (C.top - 21) + '" class="rp-gauss-lbl" text-anchor="middle">Rinde a proteger</text>';
  if(z === 1){
    s += '<text x="' + n(xp - 8) + '" y="' + (eje - 10) + '" class="rp-gauss-lbl-a" text-anchor="end">Cubre el seguro</text>';
  } else {
    var xl = X(-2.95);
    s += '<line x1="' + n(xl) + '" y1="' + (eje - 45) + '" x2="' + n(X(-2.3)) + '" y2="' + (eje - 5) + '" class="rp-gauss-lider"/>'
      +  '<text x="' + n(xl) + '" y="' + (eje - 50) + '" class="rp-gauss-lbl-a" text-anchor="middle">Cubre el seguro</text>';
  }
  // La tabla, alineada con las líneas.
  s += '<text x="' + n(xp) + '" y="' + hy + '" class="rp-gauss-th" text-anchor="middle">Rinde a proteger</text>'
    +  '<text x="' + n(xp) + '" y="' + (hy + 13) + '" class="rp-gauss-th-s" text-anchor="middle">qq/ha (cobertura)</text>'
    +  '<text x="' + n(xe) + '" y="' + hy + '" class="rp-gauss-th" text-anchor="middle">Rinde esperado</text>'
    +  '<text x="' + n(xe) + '" y="' + (hy + 13) + '" class="rp-gauss-th-s" text-anchor="middle">qq/ha · tendencia</text>'
    +  '<text x="' + n(xc) + '" y="' + hy + '" class="rp-gauss-th" text-anchor="end">Cultivo</text>';
  filas.forEach(function(f, i){
    var y = fy + i * paso;
    // Con Protege − la columna queda cerca del borde: un nombre muy largo se corta (completo al pasar el mouse).
    var nom = f.nombre + (f.zonal ? ' · depto' : ''), corto = nom.length > 26 ? nom.slice(0, 25) + '…' : nom;
    s += '<text x="' + n(xp) + '" y="' + y + '" class="rp-gauss-v" text-anchor="middle">' + rpFmt(f.prot, 1) + '</text>'
      +  '<text x="' + n(xp) + '" y="' + (y + 14) + '" class="rp-gauss-n" text-anchor="middle">(' + rpFmt(f.cobertura * 100, 0) + '%)</text>'
      +  '<text x="' + n(xe) + '" y="' + y + '" class="rp-gauss-v" text-anchor="middle">' + rpFmt(f.esperado, 1) + '</text>'
      +  '<text x="' + n(xe) + '" y="' + (y + 14) + '" class="rp-gauss-n" text-anchor="middle">' + rpEsc(f.tend) + '</text>'
      +  '<text x="' + n(xc) + '" y="' + (y + 6) + '" class="rp-gauss-c" text-anchor="end">'
      +  (corto !== nom ? '<title>' + rpEsc(nom) + '</title>' : '') + rpEsc(corto) + '</text>';
  });
  RP._gauss = { eje: eje, kx: kx, filas: filas.map(function(f){ return { nombre: f.nombre, esperado: f.esperado, s: f.s }; }) };
  return '<svg class="rp-gauss-svg" viewBox="0 0 ' + C.W + ' ' + H + '" role="img" aria-label="'
    + 'Campana de los rindes: el rinde esperado al centro y el rinde a proteger a ' + (z === 1 ? 'un desvío' : 'dos desvíos') + ' por debajo">'
    + s + '<line class="rp-gauss-cruz" x1="0" x2="0" y1="' + (C.top - 14) + '" y2="' + eje + '" style="display:none"/></svg>';
}

// Línea vertical que sigue al puntero sobre la campana: rinde de cada cultivo en ese punto.
function rpGaussMover(ev){
  var D = RP._gauss, C = RP_GAUSS;
  if(!D || !D.filas.length) return;
  var svg = ev.currentTarget.querySelector('svg'), caja = ev.currentTarget.parentNode;
  var r = svg.getBoundingClientRect();
  if(!r.width) return;
  var esc = C.W / r.width, x = (ev.clientX - r.left) * esc, y = (ev.clientY - r.top) * esc;
  if(y > D.eje + 22 || x < C.L || x > C.W - C.R){ rpGaussSalir(); return; }
  var k = Math.max(-C.K, Math.min(C.K, (x - C.L) / D.kx - C.K));
  var cruz = svg.querySelector('.rp-gauss-cruz');
  cruz.setAttribute('x1', x.toFixed(1));
  cruz.setAttribute('x2', x.toFixed(1));
  cruz.style.display = '';
  var tip = caja.querySelector('.rp-tip');
  tip.textContent = '';
  var t = document.createElement('b');
  t.textContent = Math.abs(k) < 0.05 ? 'En el rinde esperado'
    : rpFmt(Math.abs(k), 1) + (Math.abs(k) < 1.05 && Math.abs(k) > 0.95 ? ' desvío ' : ' desvíos ') + (k < 0 ? 'por debajo' : 'por encima');
  tip.appendChild(t);
  var sub = document.createElement('div');
  sub.className = 'rp-tip-sub';
  sub.textContent = 'Debajo de este punto: ' + rpFmt(rpCdfNormal(k) * 100, 1) + '% de las campañas';
  tip.appendChild(sub);
  D.filas.forEach(function(f){
    var fila = document.createElement('div');
    fila.className = 'rp-tip-fila';
    var nom = document.createElement('span');
    nom.textContent = f.nombre;
    var val = document.createElement('b');
    val.textContent = rpFmt(Math.max(0, f.esperado + k * f.s), 1) + ' qq/ha';
    fila.appendChild(nom);
    fila.appendChild(val);
    tip.appendChild(fila);
  });
  rpTipUbicar(tip, caja, ev);
}
function rpGaussSalir(){
  var cont = document.getElementById('rp_esperado');
  if(!cont) return;
  var cruz = cont.querySelector('.rp-gauss-cruz');
  if(cruz) cruz.style.display = 'none';
  rpTipOcultar(cont.querySelector('.rp-graf-caja'));
}

function rpRenderTodo(){
  rpRenderCeros();
  rpRenderHistorico();
  rpRenderRiesgo();
  rpRenderEsperado();
  rpRenderCorrelaciones();
  rpSugerirDoble();     // antes del óptimo: el doble cultivo lo restringe
  rpRenderOptimo();
  rpRenderPlanteoInputs();
  rpRenderPlanteoResultado();
  rpRenderCostos();
  rpRenderEnso();
  rpCargarOni();        // trae la serie viva y, si cambia algo, repinta
}


/* ============================================================
   COSTOS POR CULTIVO Y PRECIO DE INDIFERENCIA
   - costo (USD/ha) ÷ P10 (tn/ha) = precio que hay que obtener
     para cubrir el costo en una campaña mala.
   - Se compara contra el futuro elegido y contra ese futuro
     castigado por su volatilidad escalada al plazo (√t).
   ============================================================ */

function rpProductoFuturo(nombreCultivo){
  var n = String(nombreCultivo||'').toLowerCase();
  if(n.indexOf('soja')>=0)  return 'Soja';
  if(n.indexOf('maiz')>=0 || n.indexOf('maíz')>=0) return 'Maiz';
  if(n.indexOf('trigo')>=0) return 'Trigo';
  return null;   // el resto no tiene futuro en A3
}

function rpEditarCosto(nombre, val){
  if(!RP.costo) RP.costo = {};
  var n = rpNumero(val);                 // «1.080» USD/ha = 1080 (antes quedaba 1,08)
  RP.costo[nombre] = (n!=null && isFinite(n) && n>=0) ? n : null;
  rpActualizarSalidaCosto(nombre);   // no reconstruye los inputs → no se pierde el foco
  rpActualizarResultado();
}
function rpEditarFuturo(nombre, vto){
  if(!RP.fut) RP.fut = {};
  if(vto) RP.fut[nombre] = vto; else delete RP.fut[nombre];
  rpActualizarSalidaCosto(nombre);
  rpActualizarResultado();
  rpRenderEsperado();                                       // la prima en dólares usa el futuro
}

// Datos del cuadro de precios para un cultivo.
function rpPrecioCultivo(nombre, ci){
  var costo = (RP.costo||{})[nombre];
  var serie = rpSerie(ci);
  if(rpCount(serie) < 2) return null;
  var r = rpRiesgoIndividual(serie);
  var p10tn = r.p10/10;                       // qq/ha → tn/ha
  var mediaTn = r.mediaTn;
  if(!(p10tn>0)) return null;
  var out = { nombre:nombre, p10tn:p10tn, mediaTn:mediaTn, costo:costo };
  // Precio de indiferencia: el costo dividido por el rinde da los USD/tn que
  // hay que conseguir para cubrirlo. Con el P10 es el precio que hace falta en
  // una campaña mala; con la media, el de una campaña normal. La diferencia
  // entre los dos es, en la práctica, el colchón que da un buen año.
  out.precioCosto      = (costo>0) ? costo/p10tn  : null;   // campaña mala
  out.precioCostoMedia = (costo>0 && mediaTn>0) ? costo/mediaTn : null;

  var prod = rpProductoFuturo(nombre);
  out.producto = prod;
  if(prod && typeof ctxFuturosVigentes==='function'){
    out.futuros = ctxFuturosVigentes(prod);
    var elegido = (RP.fut||{})[nombre];
    out.fut = out.futuros.find(function(f){ return f.vto===elegido; }) || null;
    if(out.fut){
      out.precioFut = out.fut.precio;
      // volatilidad escalada al plazo: σ·√t (10% anual a 6 meses ≈ 7,07%)
      if(out.fut.volAnual!=null && out.fut.anios>0){
        out.volEscalada = out.fut.volAnual*Math.sqrt(out.fut.anios);
        out.precioFutVol = out.precioFut*(1-out.volEscalada);
      }
    }
  }
  return out;
}

/* ---------- Resultado del planteo en el escenario adverso ----------
   Junta las tres piezas que ya se calculan por cultivo y las lleva al nivel
   de la campaña entera:

     margen por tonelada = futuro castigado por su volatilidad − costo ÷ P10
     toneladas           = P10 (tn/ha) × hectáreas sembradas del cultivo
     aporte del cultivo  = margen por tonelada × toneladas
     resultado           = suma de los aportes

   Es lo que queda arriba (o abajo) del costo si la campaña sale mala por los
   dos lados a la vez: rinde de P10 y precio castigado por la volatilidad del
   futuro al plazo que falta. Equivale a  Σ ha × (precio castigado × P10 − costo),
   porque el precio de indiferencia por el P10 devuelve el costo por hectárea.

   Solo entran los cultivos que tienen las tres cosas: hectáreas, costo y un
   futuro elegido. Los que faltan se informan, no se asumen en cero.           */
function rpResultadoPlanteo(){
  var has = RP.has || {};
  var vs = rpCultivosValidos();
  var filas = [], faltan = [];
  vs.forEach(function(v){
    var ha = has[v.nombre] || 0;
    if(!(ha > 0)) return;                       // no sembrado: no participa
    var d = rpPrecioCultivo(v.nombre, v.i);
    if(!d){ faltan.push({ nombre:v.nombre, motivo:'sin serie suficiente' }); return; }
    if(d.precioCosto == null){ faltan.push({ nombre:v.nombre, motivo:'falta el costo' }); return; }
    if(d.precioFutVol == null){
      faltan.push({ nombre:v.nombre, motivo: d.producto ? 'falta elegir el futuro' : 'sin futuro de referencia' });
      return;
    }
    var tn = d.p10tn * ha;
    var margenTn = d.precioFutVol - d.precioCosto;
    filas.push({
      nombre: v.nombre, ha: ha, p10tn: d.p10tn, tn: tn,
      precioCosto: d.precioCosto, precioFutVol: d.precioFutVol,
      margenTn: margenTn, aporte: margenTn * tn,
      vto: d.fut ? d.fut.label : ''
    });
  });
  if(!filas.length) return { filas:filas, faltan:faltan, total:null, tnTotal:0, haTotal:0, sup:null };
  // El RESULTADO suma bien las hectáreas repetidas: si sobre el mismo lote va
  // trigo y después soja de segunda, se cobran los dos rindes y se pagan los dos
  // costos. Lo que no se puede decir es que el campo tenga esas hectáreas. Por eso
  // el dinero se calcula sobre lo sembrado y la superficie se informa física.
  return {
    filas: filas, faltan: faltan,
    total:   filas.reduce(function(s,f){ return s + f.aporte; }, 0),
    tnTotal: filas.reduce(function(s,f){ return s + f.tn; }, 0),
    haTotal: filas.reduce(function(s,f){ return s + f.ha; }, 0),
    sup:     rpSuperficie(filas.map(function(f){ return f.nombre; }))
  };
}

function rpRenderResultadoPlanteo(){
  var r = rpResultadoPlanteo();
  var h = '<div class="rp-res">';
  if(r.total == null){
    h += '<div class="rp-res-k">Resultado del planteo en una campaña mala</div>'
      +  '<div class="rp-res-vacio">Para calcularlo hace falta, en al menos un cultivo: '
      +  '<b>hectáreas</b> en «Simulá tu planteo», <b>costo por hectárea</b> y un <b>futuro de referencia</b> elegido.</div>';
    if(r.faltan.length){
      h += '<div class="rp-res-faltan">Falta: '
        + r.faltan.map(function(f){ return f.nombre+' ('+f.motivo+')'; }).join(' · ') + '</div>';
    }
    return h + '</div>';
  }
  var neg = r.total < 0;
  h += '<div class="rp-res-k">Resultado del planteo en una campaña mala</div>'
    +  '<div class="rp-res-v '+(neg?'neg':'pos')+'">'
    +  (neg ? '−' : '+') + ' US$ ' + rpFmt(Math.abs(r.total), 0) + '</div>'
    +  '<div class="rp-res-d">'
    +  (neg ? 'Es lo que te falta para cubrir el costo' : 'Es lo que queda por encima del costo')
    +  ' si el rinde sale en el P10 y el precio se castiga por la volatilidad del futuro.</div>';

  var hayDoble = r.sup && r.sup.solape > 0;
  h += '<div class="rp-res-sub">'
    +  (hayDoble
         ? rpFmt(r.sup.fisica,0) + ' ha de campo · ' + rpFmt(r.haTotal,0) + ' ha sembradas'
         : rpFmt(r.haTotal,0) + ' ha')
    +  ' · ' + rpFmt(r.tnTotal,0)
    +  ' tn con rinde de campaña mala · ' + rpFmt(r.total/r.tnTotal,1) + ' USD/tn promedio</div>';
  if(hayDoble){
    h += '<div class="rp-doble-info"><b>Doble cultivo:</b> '
      +  r.sup.pares.map(function(p){ return p.segunda+' sobre las mismas '+rpFmt(p.ha,0)+' ha de '+p.invierno; }).join(' · ')
      +  '. El resultado en dólares <b>sí</b> suma las dos cosechas, porque sobre ese lote se levantan los dos cultivos y se pagan los dos costos; '
      +  'lo que no se duplica es el campo, y por eso la superficie física ('+rpFmt(r.sup.fisica,0)+' ha) va separada de la sembrada ('+rpFmt(r.sup.sembrado,0)+' ha).</div>';
  }

  h += '<div class="rp-tabla-wrap"><table class="rp-tabla rp-tabla-riesgo"><thead><tr>'
    +  '<th style="text-align:left">Cultivo</th><th>ha</th>'
    +  '<th>P10<small>tn/ha</small></th><th>Toneladas<small>P10 × ha</small></th>'
    +  '<th>Costo ÷ P10<small>USD/tn</small></th><th>Futuro castigado<small>USD/tn</small></th>'
    +  '<th>Margen<small>USD/tn</small></th><th>Aporte<small>USD</small></th></tr></thead><tbody>';
  r.filas.forEach(function(f){
    var cls = f.margenTn >= 0 ? 'rp-ok' : 'rp-bad';
    h += '<tr><td class="rp-nom">'+f.nombre+'</td>'
      +  '<td>'+rpFmt(f.ha,0)+'</td>'
      +  '<td>'+rpFmt(f.p10tn,2)+'</td>'
      +  '<td>'+rpFmt(f.tn,0)+'</td>'
      +  '<td>'+rpFmt(f.precioCosto,0)+'</td>'
      +  '<td>'+rpFmt(f.precioFutVol,0)+'</td>'
      +  '<td class="'+cls+'" style="font-weight:700">'+(f.margenTn>=0?'+':'−')+rpFmt(Math.abs(f.margenTn),0)+'</td>'
      +  '<td class="'+cls+'" style="font-weight:700">'+(f.aporte>=0?'+':'−')+rpFmt(Math.abs(f.aporte),0)+'</td></tr>';
  });
  h += '</tbody></table></div>';
  if(r.faltan.length){
    h += '<div class="rp-res-faltan">Quedaron afuera: '
      + r.faltan.map(function(f){ return f.nombre+' ('+f.motivo+')'; }).join(' · ')
      + '. El total de arriba no los incluye.</div>';
  }
  return h + '</div>';
}

/* ---------- Gráfico simple (SVG, barras horizontales) ---------- */
function rpGraficoPrecios(d){
  var barras = [];
  if(d.precioCosto!=null)      barras.push({ lbl:'Costo ÷ P10', val:d.precioCosto, cls:'rp-b-costo' });
  if(d.precioCostoMedia!=null) barras.push({ lbl:'Costo ÷ rinde medio', val:d.precioCostoMedia, cls:'rp-b-costo-med' });
  if(d.precioFut!=null)     barras.push({ lbl:'Futuro '+d.fut.label, val:d.precioFut, cls:'rp-b-fut' });
  if(d.precioFutVol!=null)  barras.push({ lbl:'Futuro − volatilidad', val:d.precioFutVol, cls:'rp-b-vol' });
  if(barras.length<2) return '';

  var max = Math.max.apply(null, barras.map(function(b){ return b.val; }))*1.12;
  var W=440, alto=26, gap=12, H=barras.length*(alto+gap)+10, xLbl=142, x0=xLbl+8, x1=W-58;
  var esc = function(v){ return x0 + (v/max)*(x1-x0); };

  var svg = '<svg viewBox="0 0 '+W+' '+H+'" class="rp-graf">';
  barras.forEach(function(b,i){
    var y = i*(alto+gap)+6;
    svg += '<text x="'+xLbl+'" y="'+(y+alto*0.68)+'" class="rp-g-lbl">'+b.lbl+'</text>';
    svg += '<rect x="'+x0+'" y="'+y+'" width="'+Math.max(2,esc(b.val)-x0)+'" height="'+alto+'" rx="4" class="'+b.cls+'"/>';
    svg += '<text x="'+(esc(b.val)+6)+'" y="'+(y+alto*0.68)+'" class="rp-g-val">'+rpFmt(b.val,0)+'</text>';
  });
  // línea del costo como referencia vertical
  if(d.precioCosto!=null && barras.length>1){
    var xc = esc(d.precioCosto);
    svg += '<line x1="'+xc+'" y1="0" x2="'+xc+'" y2="'+H+'" class="rp-g-ref"/>';
  }
  svg += '</svg>';
  return svg;
}

// Parte calculada de la tarjeta de costo (precio, gráfico y lectura).
// Separada del render completo para poder actualizarla sin tocar los inputs.
function rpCostoSalida(d){
  if(!d || d.precioCosto==null) return '';
  var h = '<div class="rp-precio-linea">Necesitás <b>'+rpFmt(d.precioCosto,0)+' USD/tn</b> para cubrir el costo con un rinde de campaña mala (P10).</div>';
  if(d.precioCostoMedia!=null){
    h += '<div class="rp-precio-linea media">Con un rinde medio de '+rpFmt(d.mediaTn,2)+' tn/ha te alcanza con '
      +  '<b>'+rpFmt(d.precioCostoMedia,0)+' USD/tn</b>.</div>';
  }
  var g = rpGraficoPrecios(d);
  if(g){
    h += g;
    if(d.precioFutVol!=null){
      var margen = d.precioFutVol - d.precioCosto;
      var cls = margen>=0 ? 'rp-ok' : 'rp-bad';
      h += '<div class="rp-precio-lectura">Con el futuro castigado por su volatilidad ('
        +  rpFmt(d.volEscalada*100,1)+'% a '+rpFmt(d.fut.anios*12,0)+' meses) quedarías '
        +  '<b class="'+cls+'">'+(margen>=0?'+':'')+rpFmt(margen,0)+' USD/tn</b> '
        +  (margen>=0 ? 'por encima del costo.' : 'por debajo del costo.')+'</div>';
    }
  }
  return h;
}

// Repinta solo el número grande. Va aparte para poder llamarlo desde los
// tres lugares que lo afectan (costo, futuro y hectáreas) sin reconstruir
// ningún input: reconstruirlos haría perder el foco mientras se tipea.
function rpActualizarResultado(){
  var el = document.getElementById('rp_resultado');
  if(el) el.innerHTML = rpRenderResultadoPlanteo();
}

// Actualiza solo el resultado de un cultivo, sin redibujar sus inputs.
function rpActualizarSalidaCosto(nombre){
  var vs = rpCultivosValidos();
  var v = vs.find(function(x){ return x.nombre===nombre; });
  if(!v) return;
  var cont = document.querySelector('.rp-costo-out[data-cultivo="'+String(nombre).replace(/"/g,'\\"')+'"]');
  if(!cont) return;
  cont.innerHTML = rpCostoSalida(rpPrecioCultivo(nombre, v.i));
}

function rpRenderCostos(){
  var cont = document.getElementById('rp_costos');
  if(!cont) return;
  var vs = rpCultivosValidos();
  if(!vs.length){ cont.innerHTML=''; return; }

  var h = '<div class="rp-sub">Costos y precio necesario</div>';
  h += '<p class="rp-expl">Cargá el costo de producción por hectárea de cada cultivo. '
    +  'Dividido por el <b>P10</b> (el rinde de una campaña mala) da el <b>precio que necesitás obtener</b> para cubrirlo aun en un año flojo. '
    +  'En soja, maíz y trigo podés compararlo contra un futuro vigente.</p>';
  h += '<div class="rp-aviso-costo">El costo debería incluir lo necesario para desarrollar cada cultivo, '
    +  'pero no necesariamente los costos asociados a la comercialización.</div>';
  // El resultado de la campaña entera va primero: es la conclusión de todo lo
  // que viene abajo, y es lo que el productor mira.
  h += '<div id="rp_resultado">'+rpRenderResultadoPlanteo()+'</div>';

  vs.forEach(function(v){
    var d = rpPrecioCultivo(v.nombre, v.i);
    if(!d) return;
    var costoVal = (d.costo!=null) ? d.costo : '';
    h += '<div class="rp-costo-card">';
    h += '<div class="rp-costo-head">'
      +  '<span class="rp-costo-nom">'+v.nombre+'</span>'
      +  '<span class="rp-costo-p10">P10: '+rpFmt(d.p10tn,2)+' tn/ha</span>'
      +  '</div>';
    h += '<div class="rp-costo-inputs">';
    h += '<div class="estr-field"><label>Costo <small>(USD/ha)</small></label>'
      +  '<input type="text" inputmode="decimal" value="'+costoVal+'" placeholder="0" '
      +  'oninput="rpEditarCosto('+JSON.stringify(v.nombre).replace(/"/g,'&quot;')+',this.value)"></div>';
    if(d.producto && d.futuros && d.futuros.length){
      var sel = (RP.fut||{})[v.nombre] || '';
      var opts = '<option value="">— Elegí un futuro —</option>' + d.futuros.map(function(f){
        return '<option value="'+f.vto+'"'+(f.vto===sel?' selected':'')+'>'+f.label+' · '+rpFmt(f.precio,0)+' USD/tn</option>';
      }).join('');
      h += '<div class="estr-field"><label>Futuro de referencia <small>('+d.producto+')</small></label>'
        +  '<select onchange="rpEditarFuturo('+JSON.stringify(v.nombre).replace(/"/g,'&quot;')+',this.value)">'+opts+'</select></div>';
    } else if(d.producto){
      h += '<div class="estr-field"><label>Futuro de referencia</label>'
        +  '<div class="rp-sin-fut">Sin futuros vigentes cargados</div></div>';
    }
    h += '</div>';

    // La parte calculada va en su propio contenedor: así se actualiza sola
    // sin reconstruir los inputs (si no, se pierde el foco al escribir).
    h += '<div class="rp-costo-out" data-cultivo="'+String(v.nombre).replace(/"/g,'&quot;')+'">'
      +  rpCostoSalida(d) + '</div>';
    h += '</div>';
  });
  cont.innerHTML = h;
}

/* ============================================================
   DESCARGAR PNG — todo el panel como imagen
   ------------------------------------------------------------
   Igual que «Descargar PNG» del Panel BCRA (dashboard_bcra.html), con la
   misma copia local de html-to-image, que se baja recién al primer clic.
   La imagen es el panel tal como se ve, también lo que queda fuera de la
   pantalla, al ancho de la ventana. Mientras se arma:
   - el botón se vuelve la marca («Context · CTX Asesores») y al lado
     aparece el título con el nombre del análisis;
   - al pie aparece la fecha de la imagen y la aclaración de que es una
     simulación informativa;
   - quedan afuera los controles que en una imagen no dicen nada: la barra
     de «+ Campaña / + Cultivo / Pegar», el cuadro de pegado, los × de la
     grilla, los tooltips y la parte de guardar y cargar (clase rp-no-png).
   Tope de píxeles: Safari en iPhone no dibuja canvas de más de ~16,7
   millones de píxeles ni de más de 16.384 de lado, así que la resolución
   baja sola en un panel muy largo. DM Sans se incrusta a mano, como en el
   Panel BCRA; si no se puede bajar, la imagen sale con la letra del sistema.
   En el celular se ofrece «Compartir»; si no se puede, se descarga.
   ============================================================ */
var RP_PNG_LIB = 'js/html-to-image.min.js?v=9c4e426a07';
var RP_PNG_MAX_PX = 16e6;
var RP_PNG = { lib: null, fuentes: null };

function rpPngLib(){
  if(window.htmlToImage) return Promise.resolve(window.htmlToImage);
  if(!RP_PNG.lib) RP_PNG.lib = new Promise(function(ok, mal){
    var s = document.createElement('script');
    s.src = RP_PNG_LIB;
    s.onload = function(){ if(window.htmlToImage) ok(window.htmlToImage); else mal(new Error('la librería de imágenes no se cargó bien')); };
    s.onerror = function(){ RP_PNG.lib = null; s.remove(); mal(new Error('no se pudo bajar la librería de imágenes')); };
    document.head.appendChild(s);
  });
  return RP_PNG.lib;
}

// DM Sans como datos dentro de la imagen: solo latin y latin-ext, sin itálica.
async function rpPngFuentes(){
  var link = document.querySelector('link[rel="stylesheet"][href*="fonts.googleapis.com"]');
  if(!link) return '';
  var res = await fetch(link.href);
  if(!res.ok) throw new Error('Google Fonts ' + res.status);
  var bloques = ((await res.text()).match(/(\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*\{[^}]*\}/g) || []).filter(function(b){
    var sub = (b.match(/^\/\*\s*([\w-]+)/) || [])[1];
    return (!sub || sub === 'latin' || sub === 'latin-ext') && !/font-style:\s*italic/.test(b);
  });
  var archivos = {};
  function comoDato(url){
    if(!archivos[url]) archivos[url] = fetch(url).then(function(r){
      if(!r.ok) throw new Error('fuente ' + r.status);
      return r.blob();
    }).then(function(blob){
      return new Promise(function(ok, mal){
        var fr = new FileReader();
        fr.onload = function(){ ok(fr.result); };
        fr.onerror = function(){ mal(fr.error); };
        fr.readAsDataURL(blob);
      });
    });
    return archivos[url];
  }
  var salida = await Promise.all(bloques.map(async function(b){
    var m = b.match(/url\(\s*['"]?([^'")]+)['"]?\s*\)/);
    return m ? b.replace(/^\/\*[^*]*\*\/\s*/, '').replace(m[0], 'url(' + (await comoDato(m[1])) + ')') : '';
  }));
  return salida.filter(Boolean).join('\n');
}
// html-to-image copia cada SVG tal cual, sin la hoja de estilos: los gráficos
// que se pintan con clases (rindes por campaña, campana, costos) saldrían
// negros, sin grilla y con las líneas ocultas a la vista. Antes de capturar,
// cada elemento de un SVG lleva sus estilos calculados en su atributo style;
// después se vuelve al atributo que tenía.
var RP_PNG_PROPS_SVG = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray',
  'stroke-linejoin', 'stroke-linecap', 'paint-order', 'opacity', 'display', 'visibility', 'font-family',
  'font-size', 'font-weight', 'font-style', 'letter-spacing', 'text-anchor', 'dominant-baseline', 'font-variant-numeric'];
function rpPngFijarSvg(nodo){
  var antes = [];
  Array.prototype.forEach.call(nodo.querySelectorAll('svg *'), function(el){
    var cs = window.getComputedStyle(el), dec = [];
    RP_PNG_PROPS_SVG.forEach(function(p){ var v = cs.getPropertyValue(p); if(v) dec.push(p + ':' + v); });
    var previo = el.getAttribute('style');
    antes.push([el, previo]);
    el.setAttribute('style', (previo ? previo.replace(/;?\s*$/, ';') : '') + dec.join(';'));
  });
  return function(){
    antes.forEach(function(a){ if(a[1] == null) a[0].removeAttribute('style'); else a[0].setAttribute('style', a[1]); });
  };
}
function rpPngConTope(promesa, ms){
  return Promise.race([promesa, new Promise(function(_, mal){ setTimeout(function(){ mal(new Error('tardó demasiado')); }, ms); })]);
}

function rpPngDosDig(n){ return String(n).padStart(2, '0'); }
function rpPngNombreAnalisis(){
  var el = document.getElementById('rp_nombre');
  return ((el && el.value) || RP.localNombre || '').trim();
}
// Context_Riesgo_productivo_<análisis>_<aaaa-mm-dd>.png, sin tildes ni signos.
function rpPngArchivo(nombre, fecha){
  var limpio = String(nombre || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40).replace(/_+$/, '');
  var dia = fecha.getFullYear() + '-' + rpPngDosDig(fecha.getMonth() + 1) + '-' + rpPngDosDig(fecha.getDate());
  return 'Context_Riesgo_productivo_' + (limpio ? limpio + '_' : '') + dia + '.png';
}

function rpPngBajar(blob, nombre){
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(url); }, 60000);
}
// En el celular se ofrece «Compartir» (WhatsApp, guardar en fotos…). Si el
// navegador no lo permite, o venció el permiso del clic, se descarga.
async function rpPngEntregar(blob, nombre){
  var tactil = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  if(tactil && navigator.canShare && typeof File === 'function'){
    var archivo = new File([blob], nombre, { type: 'image/png' });
    if(navigator.canShare({ files: [archivo] })){
      try { await navigator.share({ files: [archivo], title: 'Análisis estadístico de riesgo productivo' }); return 'compartido'; }
      catch(e){ if(e && e.name === 'AbortError') return 'cancelado'; }
    }
  }
  rpPngBajar(blob, nombre);
  return 'descargado';
}

async function rpDescargarPNG(){
  var nodo = document.getElementById('rp-contenido');
  var btn = document.getElementById('rp_btn_png'), estado = document.getElementById('rp_png_estado');
  if(!nodo || !btn || btn.disabled) return;
  btn.disabled = true;
  estado.textContent = 'Armando la imagen…';
  estado.title = '';
  var h = new Date(), nom = rpPngNombreAnalisis();
  document.getElementById('rp_png_titulo').textContent = '— Análisis estadístico de riesgo productivo' + (nom ? ' · ' + nom : '');
  document.getElementById('rp_png_sello').textContent = 'Imagen del ' + rpPngDosDig(h.getDate()) + '/' + rpPngDosDig(h.getMonth() + 1) + '/' + h.getFullYear()
    + ' a las ' + rpPngDosDig(h.getHours()) + ':' + rpPngDosDig(h.getMinutes()) + '. Es una simulación informativa, no una recomendación ni una cotización.';
  nodo.classList.add('rp-capturando');
  var restaurarSvg = null;
  try {
    var lib = await rpPngLib();
    if(document.fonts && document.fonts.ready) await document.fonts.ready;
    await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(r); }); });   // que se pinten la marca y el pie
    restaurarSvg = rpPngFijarSvg(nodo);
    var caja = nodo.getBoundingClientRect();
    var ancho = Math.ceil(caja.width), alto = Math.ceil(Math.max(caja.height, nodo.scrollHeight));
    var opciones = {
      width: ancho, height: alto, skipAutoScale: true,
      pixelRatio: Math.min(2, 16384 / ancho, 16384 / alto, Math.sqrt(RP_PNG_MAX_PX / (ancho * alto))),
      backgroundColor: RP_FONDO,
      style: { margin: '0', borderRadius: '0', boxShadow: 'none' },
      filter: function(n){
        return !(n.classList && (n.classList.contains('rp-no-png') || n.classList.contains('rp-x') || n.classList.contains('rp-tip')));
      }
    };
    // Las fuentes se arman una sola vez; si fallan, la imagen sale con la letra del sistema.
    if(RP_PNG.fuentes === null){
      RP_PNG.fuentes = await rpPngConTope(rpPngFuentes(), 8000).catch(function(e){ console.warn('PNG sin DM Sans:', e.message); return ''; });
    }
    opciones.fontEmbedCSS = RP_PNG.fuentes;
    // Safari a veces dibuja la primera pasada sin las fuentes: se hace una de calentamiento.
    if(/^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent)) await lib.toCanvas(nodo, opciones).catch(function(){ return null; });
    var blob = await lib.toBlob(nodo, opciones);
    if(!blob) throw new Error('el navegador no devolvió la imagen');
    var archivo = rpPngArchivo(nom, h), r = await rpPngEntregar(blob, archivo);
    estado.textContent = r === 'cancelado' ? '' : r === 'compartido' ? 'Imagen compartida.' : 'Imagen descargada.';
    estado.title = r === 'descargado' ? archivo : '';
  } catch(e){
    console.error(e);
    estado.textContent = 'No se pudo armar la imagen: ' + (e && e.message ? e.message : e);
  } finally {
    if(restaurarSvg) restaurarSvg();
    nodo.classList.remove('rp-capturando');
    btn.disabled = false;
  }
}

// Muestra la sección solo si el cliente tiene Agricultura PRO.
function rpAplicarGatePro(){
  var sec = document.getElementById('sec-riesgo-prod');
  if(!sec) return false;
  // Si el perfil del cliente todavía no cargó, NO decidimos: devolvemos false
  // para reintentar. Antes se evaluaba una sola vez a los 1,2 s y, si la carga
  // demoraba, el módulo quedaba oculto aunque el cliente fuera PRO.
  if (typeof currentCliente === 'undefined' || !currentCliente) return false;
  var pro = (typeof isAgriculturaPro === 'function') ? isAgriculturaPro() : false;
  sec.style.display = pro ? '' : 'none';
  return true;
}
window.rpAplicarGatePro = rpAplicarGatePro;

// Reintenta hasta que el perfil esté disponible (máximo ~30 s).
function rpVigilarGatePro(){
  var intentos = 0;
  var iv = setInterval(function(){
    intentos++;
    if (rpAplicarGatePro() || intentos > 60) clearInterval(iv);
  }, 500);
}
// Este archivo se carga a demanda (ver ctxCargarRiesgoProductivo en js/app.js),
// así que puede llegar con la página ya armada: en ese caso no hay
// DOMContentLoaded que esperar y se evalúa en el acto.
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', rpVigilarGatePro);
} else if (!rpAplicarGatePro()) {
  rpVigilarGatePro();
}
document.addEventListener('visibilitychange', function(){
  if (document.visibilityState === 'visible') rpAplicarGatePro();
});
