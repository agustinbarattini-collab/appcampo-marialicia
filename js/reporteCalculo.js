// Reporte de rindes por lote (solo cálculo, sin pantalla ni base de datos).
//
// - Kg campo: lo cargado en la app desde el lote (a camión o a silo bolsa).
// - Kg recibo (brutos y netos): lo que dice "Camiones y descargas" de cada camión.
// - Silo bolsa: solo el saldo que queda. A medida que salen camiones de la bolsa,
//   esos kg pasan a recibidos, repartidos entre los lotes que la llenaron.
// - Rinde bruto = (recibo bruto + saldo en silo) / ha
//   Rinde neto  = (recibo neto  + saldo en silo) / ha
import { claveGrano, nombreGrano, nombresFinalizados } from "./stockUtils.js";

const clave = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

// Los (hasta 3) orígenes de una carga con los kg de cada uno.
function origenes(c) {
  const kg2 = c.kgOrigen2 || 0;
  const kg3 = c.kgOrigen3 || 0;
  return [
    { tipo: c.origenTipo, id: c.origenId, nombre: c.origenNombre, kg: (c.kgNeto || 0) - kg2 - kg3 },
    { tipo: c.origen2Tipo, id: c.origen2Id, nombre: c.origen2Nombre, kg: kg2 },
    { tipo: c.origen3Tipo, id: c.origen3Id, nombre: c.origen3Nombre, kg: kg3 },
  ].filter((o) => o.nombre && o.kg);
}

// Combinaciones campaña + grano que tienen cargas, la de la carga más nueva primero.
function opcionesReporte(cargas) {
  const mapa = new Map();
  for (const c of cargas) {
    if (!c.cultivo) continue;
    const k = (c.campaniaId || "") + "|" + claveGrano(c.cultivo);
    const previa = mapa.get(k);
    const fecha = String(c.fecha || "");
    if (!previa) {
      mapa.set(k, {
        clave: k,
        campaniaId: c.campaniaId || null,
        campaniaNombre: c.campaniaNombre || "",
        grano: claveGrano(c.cultivo),
        cultivo: nombreGrano(c.cultivo),
        ultima: fecha,
      });
    } else if (fecha > previa.ultima) previa.ultima = fecha;
  }
  return [...mapa.values()].sort((a, b) => b.ultima.localeCompare(a.ultima));
}

// silos: lo que devuelve getSilosBolsaConStock(). descargas: [{ id, estado, brutos, netos }].
function calcularReporte({ cargas, silos, planes, descargas, campaniaId, grano }) {
  const delReporte = (x) => (x.campaniaId || null) === campaniaId && claveGrano(x.cultivo) === grano;
  const cargasGrano = cargas.filter(delReporte);
  const porId = new Map(descargas.map((d) => [String(d.id), d]));

  const lotes = new Map();
  const lote = (nombre) => {
    const k = clave(nombre);
    if (!lotes.has(k)) {
      lotes.set(k, { nombre: String(nombre).trim(), ha: 0, haCosechada: 0, finalizado: false, campo: 0, brutos: 0, netos: 0, silo: 0, sinDescarga: new Set(), kgSinDescarga: 0 });
    }
    return lotes.get(k);
  };

  // 1. Lo que salió de cada lote y lo que entró a cada silo bolsa.
  const siloDeId = new Map();
  for (const s of silos) for (const id of s.ids) siloDeId.set(id, s);
  const entradas = new Map(); // silo → Map(lote → kg)
  for (const c of cargasGrano) {
    const silo = c.destinoTipo === "silo" ? siloDeId.get(c.destinoId) : null;
    for (const o of origenes(c)) {
      if (o.tipo === "silo") continue;
      const l = lote(o.nombre);
      l.campo += o.kg;
      if (!silo) continue;
      if (!entradas.has(silo)) entradas.set(silo, new Map());
      const porLote = entradas.get(silo);
      porLote.set(l, (porLote.get(l) || 0) + o.kg);
    }
  }

  // Parte de cada bolsa que corresponde a cada lote (lo cargado a mano en
  // Maestros no es de ningún lote).
  const partes = (silo) => {
    const porLote = silo && entradas.get(silo);
    if (!porLote || !silo.kgTotalInicial) return [];
    return [...porLote].map(([l, kg]) => [l, kg / silo.kgTotalInicial]);
  };

  // 2. Camiones: lo recibido en destino, repartido según los kg de cada origen.
  let sinLoteBrutos = 0;
  let sinLoteNetos = 0;
  const sinDescarga = new Set();
  let kgSinDescarga = 0;
  for (const c of cargasGrano) {
    if (c.destinoTipo === "silo" || !c.kgNeto) continue;
    const d = porId.get(String(c.id));
    const recibido = !!d && d.estado === "Descargado" && d.brutos !== null && d.netos !== null;
    if (!recibido) {
      sinDescarga.add(c.id);
      kgSinDescarga += c.kgNeto;
    }
    for (const o of origenes(c)) {
      const fraccion = o.kg / c.kgNeto;
      const destinos = o.tipo === "silo" ? partes(siloDeId.get(o.id)) : [[lote(o.nombre), 1]];
      let asignado = 0;
      for (const [l, parte] of destinos) {
        asignado += parte;
        if (recibido) {
          l.brutos += d.brutos * fraccion * parte;
          l.netos += d.netos * fraccion * parte;
        } else {
          l.sinDescarga.add(c.id);
          l.kgSinDescarga += o.kg * parte;
        }
      }
      if (recibido && asignado < 0.999) {
        sinLoteBrutos += d.brutos * fraccion * (1 - asignado);
        sinLoteNetos += d.netos * fraccion * (1 - asignado);
      }
    }
  }

  // 3. Saldo que queda en las bolsas.
  const bolsas = [];
  for (const s of silos) {
    if (!delReporte(s) || !(s.kgResidual > 0)) continue;
    const porLote = partes(s);
    for (const [l, parte] of porLote) l.silo += s.kgResidual * parte;
    bolsas.push({ nombre: s.nombre, lotes: porLote.map(([l]) => l.nombre), saldo: s.kgResidual });
  }

  // 4. Hectáreas sembradas y cosechadas del Plan de Siembra.
  for (const p of planes) {
    if (!delReporte(p)) continue;
    const l = lotes.get(clave(p.loteNombre));
    if (!l) continue;
    l.ha += p.superficieTeorica || 0;
    l.haCosechada += p.superficieCosechada || 0;
  }

  // 5. Lote finalizado: alguna carga de este cultivo y campaña lo marcó como terminado.
  // Sin finalizar, el rinde es parcial (el lote se sigue cosechando).
  for (const c of cargasGrano) {
    for (const nombre of nombresFinalizados(c)) {
      const l = lotes.get(clave(nombre));
      if (l) l.finalizado = true;
    }
  }

  const completar = (f) => {
    f.mermas = f.brutos - f.netos;
    f.pctMerma = f.brutos ? (f.mermas / f.brutos) * 100 : null;
    f.rindeBruto = f.ha ? (f.brutos + f.silo) / f.ha : null;
    f.rindeNeto = f.ha ? (f.netos + f.silo) / f.ha : null;
    f.rindeBrutoCos = f.haCosechada ? (f.brutos + f.silo) / f.haCosechada : null;
    f.rindeNetoCos = f.haCosechada ? (f.netos + f.silo) / f.haCosechada : null;
    return f;
  };
  const filas = [...lotes.values()]
    .map((l) => completar({ ...l, sinDescarga: l.sinDescarga.size }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true }));

  const suma = (lista, campo) => lista.reduce((t, f) => t + f[campo], 0);
  const total = completar({
    nombre: "TOTAL",
    ha: suma(filas, "ha"),
    haCosechada: suma(filas, "haCosechada"),
    finalizado: filas.every((f) => f.finalizado),
    campo: suma(filas, "campo"),
    brutos: suma(filas, "brutos"),
    netos: suma(filas, "netos"),
    silo: suma(filas, "silo"),
    sinDescarga: sinDescarga.size,
    kgSinDescarga,
  });
  // El rinde total solo cuenta los lotes con hectáreas: sumar kg de un lote sin
  // hectáreas lo inflaría.
  const conHa = filas.filter((f) => f.ha);
  total.rindeBruto = total.ha ? (suma(conHa, "brutos") + suma(conHa, "silo")) / total.ha : null;
  total.rindeNeto = total.ha ? (suma(conHa, "netos") + suma(conHa, "silo")) / total.ha : null;
  const conCos = filas.filter((f) => f.haCosechada);
  total.rindeBrutoCos = total.haCosechada ? (suma(conCos, "brutos") + suma(conCos, "silo")) / total.haCosechada : null;
  total.rindeNetoCos = total.haCosechada ? (suma(conCos, "netos") + suma(conCos, "silo")) / total.haCosechada : null;

  return {
    filas,
    total,
    bolsas: bolsas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true })),
    saldoSilos: bolsas.reduce((t, b) => t + b.saldo, 0),
    sinHa: filas.filter((f) => !f.ha).map((f) => f.nombre),
    sinFinalizar: filas.filter((f) => !f.finalizado).map((f) => f.nombre),
    sinLoteBrutos,
    sinLoteNetos,
  };
}

export { calcularReporte, opcionesReporte };
