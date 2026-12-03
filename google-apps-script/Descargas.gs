/**
 * Descargas de camiones (Marialicia).
 * Va en un archivo APARTE ("Descargas") del mismo proyecto de Apps Script que
 * Code.gs. No toca Code.gs ni necesita una versión nueva de la implementación.
 * Instalar: elegir instalarDescargas arriba y tocar ▶ una sola vez.
 *
 * - Pestaña "UNUS": se pega la descarga tal cual (columnas A a Q). De la R en
 *   adelante se completa solo.
 * - Pestaña "Camiones y descargas": un renglón por camión cargado en la app. El
 *   CTG se pega en la columna amarilla; queda guardado en "Carga de Granos" (y de
 *   ahí llega a los celulares).
 * Se actualiza al pegar o editar, cada 10 minutos y desde el menú "Descargas".
 */

const DESCARGAS_PESTANA_CARGAS = "Carga de Granos";
const DESCARGAS_PESTANA_UNUS = "UNUS";
const DESCARGAS_PESTANA_VISTA = "Camiones y descargas";

// Columnas que se pegan desde UNUS (A a Q), en el orden de siempre.
const DESCARGAS_UNUS_PEGADO = [
  "Especie", "Cosecha", "Campo", "Fecha", "Comprobante", "Kilos Brutos", "% Humedad",
  "Kg Merma Humedad", "% Zarandeo", "Kg Merma Zarandeo", "% Volátil", "Kg Merma Volátil",
  "Factor", "Grado", "Kilos Netos", "CTG", "Empresa Transporte",
];
// Columnas que completa el script (R en adelante).
const DESCARGAS_UNUS_CALCULADO = [
  "Campo (kg cargados)", "dif kg Brutos", "CHOFER", "humedad campo", "dif H", "Origen", "Estado",
];

const DESCARGAS_VISTA = [
  "Fecha carga", "Origen", "Cultivo", "Chofer", "Patente", "Destino", "Kg campo",
  "CTG (pegar acá)", "Estado", "CTG sugerido", "Por qué se sugiere",
  "Fecha descarga", "Comprobante", "Kg brutos UNUS", "dif kg (campo − brutos)",
  "Humedad campo", "Humedad UNUS", "dif H", "Kg netos UNUS", "Transporte UNUS",
  "id", "ctg guardado",
];
const DESCARGAS_COL_CTG = 8;   // H
const DESCARGAS_COL_ID = 21;   // U (oculta)
const DESCARGAS_COL_BASE = 22; // V (oculta): el CTG que había al armar la pestaña

// Sugerencia: la descarga tiene que ser del mismo grano, entre 1 día antes y
// 5 días después de la carga, y con los kilos brutos a no más de 20% de los de campo.
const DESCARGAS_DIAS_ANTES = 1;
const DESCARGAS_DIAS_DESPUES = 5;
const DESCARGAS_TOLERANCIA_KG = 0.2;

// ---------------------------------------------------------------- cálculo

function descargasNormalizar_(t) {
  return String(t === undefined || t === null ? "" : t)
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function descargasNumero_(v) {
  if (typeof v === "number") return v;
  let t = String(v === undefined || v === null ? "" : v).replace(/\s/g, "");
  if (t === "") return null;
  if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return isNaN(n) ? null : n;
}

function descargasCtg_(v) {
  if (typeof v === "number") return v ? String(Math.round(v)) : "";
  return String(v === undefined || v === null ? "" : v).replace(/\D/g, "").replace(/^0+/, "");
}

// Fecha como {a, m, d} desde una celda (Date, "2026-12-03" o "03/12/2026").
function descargasFecha_(v) {
  if (v && typeof v.getFullYear === "function") return { a: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() };
  const t = String(v || "").trim();
  let r = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (r) return { a: +r[1], m: +r[2], d: +r[3] };
  r = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (r) return { a: +r[3] < 100 ? 2000 + +r[3] : +r[3], m: +r[2], d: +r[1] };
  return null;
}

function descargasDia_(f) {
  return f ? Math.round(Date.UTC(f.a, f.m - 1, f.d) / 86400000) : null;
}

const descargasDosDigitos_ = (n) => (n < 10 ? "0" : "") + n;
const descargasDiaMes_ = (f) => (f ? descargasDosDigitos_(f.d) + "/" + descargasDosDigitos_(f.m) : "");
const descargasMiles_ = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

// "Soja 2da" y "Soja", "Maiz Tardio" y "Maíz": el mismo grano.
const descargasGrano_ = (t) => descargasNormalizar_(t).split(" ")[0];

// Filas de la pestaña UNUS (valores desde la fila 1). Solo cuenta las que tienen CTG.
function descargasLeerUnus_(valores) {
  const encabezado = (valores[0] || []).slice(0, DESCARGAS_UNUS_PEGADO.length).map(descargasNormalizar_);
  const col = (nombre) => {
    const i = encabezado.indexOf(descargasNormalizar_(nombre));
    return i >= 0 ? i : DESCARGAS_UNUS_PEGADO.indexOf(nombre);
  };
  const lista = [];
  valores.forEach(function (f, i) {
    const ctg = descargasCtg_(f[col("CTG")]);
    if (ctg.length < 8) return; // vacía o encabezado repetido al pegar
    lista.push({
      fila: i + 1,
      ctg: ctg,
      especie: f[col("Especie")],
      fecha: descargasFecha_(f[col("Fecha")]),
      comprobante: f[col("Comprobante")],
      brutos: descargasNumero_(f[col("Kilos Brutos")]),
      humedad: descargasNumero_(f[col("% Humedad")]),
      netos: descargasNumero_(f[col("Kilos Netos")]),
      transporte: f[col("Empresa Transporte")],
    });
  });
  return lista;
}

// Camiones cargados en la app (las entradas a silo bolsa no son camiones).
function descargasCamiones_(cargas) {
  return cargas
    .filter((c) => String(c.id || "").trim() !== "" && descargasNormalizar_(c.destinoTipo) !== "silo")
    .map(function (c) {
      const origen = [["origenTipo", "origenNombre"], ["origen2Tipo", "origen2Nombre"], ["origen3Tipo", "origen3Nombre"]]
        .filter((p) => c[p[1]])
        .map((p) => c[p[1]] + (c[p[0]] === "silo" ? " (silo)" : ""))
        .join(" + ");
      return {
        id: String(c.id),
        fecha: descargasFecha_(c.fecha),
        orden: String(c.fechaCreacionRegistro && c.fechaCreacionRegistro.toISOString ? c.fechaCreacionRegistro.toISOString() : c.fechaCreacionRegistro || ""),
        origen: origen,
        cultivo: c.cultivo || "",
        chofer: c.chofer || "",
        patente: c.patente || "",
        destino: c.corredorNombre || "",
        kg: descargasNumero_(c.kgNeto) || 0,
        humedad: descargasNumero_(c.humedad),
        ctg: descargasCtg_(c.ctg),
      };
    })
    .sort((a, b) => (descargasDia_(a.fecha) || 0) - (descargasDia_(b.fecha) || 0) || a.orden.localeCompare(b.orden));
}

function descargasMismoChofer_(chofer, transporte) {
  const palabras = descargasNormalizar_(transporte).split(" ");
  return descargasNormalizar_(chofer).split(" ").some((p) => p.length >= 4 && palabras.indexOf(p) >= 0);
}

// Para los camiones sin CTG: la descarga sin vincular que mejor coincide (cada
// descarga se sugiere a un solo camión). Es una ayuda: nunca se vincula sola.
function descargasSugerir_(camiones, descargas, usados) {
  const pares = [];
  camiones.forEach(function (c) {
    if (c.ctg || !c.kg) return;
    descargas.forEach(function (d) {
      if (usados[d.ctg] || !d.brutos || descargasGrano_(c.cultivo) !== descargasGrano_(d.especie)) return;
      const dias = descargasDia_(d.fecha) - descargasDia_(c.fecha);
      if (descargasDia_(d.fecha) === null || descargasDia_(c.fecha) === null) return;
      if (dias < -DESCARGAS_DIAS_ANTES || dias > DESCARGAS_DIAS_DESPUES) return;
      const dif = Math.abs(d.brutos - c.kg) / c.kg;
      const nombre = descargasMismoChofer_(c.chofer, d.transporte);
      if (dif > DESCARGAS_TOLERANCIA_KG && !nombre) return;
      pares.push({ camion: c, d: d, nombre: nombre, puntaje: dif + Math.abs(dias) * 0.02 - (nombre ? 1 : 0) });
    });
  });
  pares.sort((a, b) => a.puntaje - b.puntaje);
  const sugerencias = {};
  const tomados = {};
  pares.forEach(function (p) {
    if (sugerencias[p.camion.id] || tomados[p.d.ctg]) return;
    tomados[p.d.ctg] = true;
    sugerencias[p.camion.id] = {
      ctg: p.d.ctg,
      detalle: [descargasDiaMes_(p.d.fecha), descargasMiles_(p.d.brutos) + " kg", p.d.transporte, p.nombre ? "coincide el chofer" : ""]
        .filter(Boolean).join(" · "),
    };
  });
  return sugerencias;
}

function calcularDescargas(cargas, valoresUnus) {
  const camiones = descargasCamiones_(cargas);
  const descargas = descargasLeerUnus_(valoresUnus);

  const porCtg = {};
  descargas.forEach(function (d) { (porCtg[d.ctg] = porCtg[d.ctg] || []).push(d); });
  const camionesPorCtg = {};
  camiones.forEach(function (c) { if (c.ctg) (camionesPorCtg[c.ctg] = camionesPorCtg[c.ctg] || []).push(c); });
  const sugerencias = descargasSugerir_(camiones, descargas, camionesPorCtg);

  const vista = camiones.map(function (c) {
    const d = c.ctg && porCtg[c.ctg] ? porCtg[c.ctg][0] : null;
    const compartidos = c.ctg ? camionesPorCtg[c.ctg].length : 0;
    let estado = "Sin CTG", tipo = "";
    if (compartidos > 1) { estado = "CTG repetido en " + compartidos + " camiones: revisar"; tipo = "error"; }
    else if (d && porCtg[c.ctg].length > 1) { estado = "CTG repetido en UNUS: revisar"; tipo = "error"; }
    else if (d) { estado = "Descargado"; tipo = "ok"; }
    else if (c.ctg) { estado = "El CTG no está en UNUS"; tipo = "falta"; }
    const s = sugerencias[c.id];
    // Con el CTG repetido la diferencia se calcula contra la suma de lo cargado.
    const kgCampo = c.ctg ? camionesPorCtg[c.ctg].reduce((t, x) => t + x.kg, 0) : c.kg;
    return {
      tipo: tipo,
      fecha: c.fecha,
      fechaDescarga: d ? d.fecha : null,
      id: c.id,
      ctg: c.ctg,
      fila: [
        "", c.origen, c.cultivo, c.chofer, c.patente, c.destino, c.kg,
        c.ctg, estado, s ? s.ctg : "", s ? s.detalle : "",
        "", d ? d.comprobante : "", d && d.brutos !== null ? d.brutos : "", d && d.brutos !== null ? Math.round(kgCampo - d.brutos) : "",
        c.humedad === null ? "" : c.humedad, d && d.humedad !== null ? d.humedad : "",
        d && d.humedad !== null && c.humedad !== null ? Math.round((c.humedad - d.humedad) * 100) / 100 : "",
        d && d.netos !== null ? d.netos : "", d ? d.transporte : "",
        c.id, c.ctg,
      ],
    };
  });

  const unus = descargas.map(function (d) {
    const lista = camionesPorCtg[d.ctg] || [];
    if (!lista.length) return { fila: d.fila, valores: ["", "", "", "", "", "", "Falta vincular"] };
    const kg = lista.reduce((t, c) => t + c.kg, 0);
    const humedad = lista[0].humedad;
    let estado = "Vinculado";
    if (porCtg[d.ctg].length > 1) estado = "Descarga repetida: revisar";
    else if (lista.length > 1) estado = "CTG en " + lista.length + " camiones: revisar";
    return {
      fila: d.fila,
      valores: [
        kg,
        d.brutos === null ? "" : Math.round(kg - d.brutos),
        lista.map((c) => c.chofer).filter(Boolean).join(" / "),
        humedad === null ? "" : humedad,
        humedad === null || d.humedad === null ? "" : Math.round((humedad - d.humedad) * 100) / 100,
        lista.map((c) => c.origen).join(" / "),
        estado,
      ],
    };
  });

  return { vista: vista, unus: unus };
}

// ---------------------------------------------------------------- planilla

function descargasPestana_(ss, nombre, encabezados) {
  let hoja = ss.getSheetByName(nombre);
  if (!hoja) hoja = ss.insertSheet(nombre);
  if (hoja.getMaxColumns() < encabezados.length) {
    hoja.insertColumnsAfter(hoja.getMaxColumns(), encabezados.length - hoja.getMaxColumns());
  }
  const actual = hoja.getRange(1, 1, 1, encabezados.length).getValues()[0];
  if (actual.every((v) => String(v).trim() === "")) {
    hoja.getRange(1, 1, 1, encabezados.length).setValues([encabezados]).setFontWeight("bold").setBackground("#d9e2d0");
    hoja.setFrozenRows(1);
  }
  return hoja;
}

function descargasLeerCargas_(hoja) {
  // Sin cargas (solo encabezados) las columnas igual se tienen que leer.
  if (hoja.getLastColumn() < 1) return { columnas: [], filas: [] };
  const valores = hoja.getRange(1, 1, Math.max(hoja.getLastRow(), 1), hoja.getLastColumn()).getValues();
  const columnas = valores[0].map((v) => String(v).trim());
  const filas = valores.slice(1).map(function (f) {
    const o = {};
    columnas.forEach(function (h, i) { if (h) o[h] = f[i]; });
    return o;
  });
  return { columnas: columnas, filas: filas };
}

// Lo que se pegó o borró en la columna amarilla pasa a "Carga de Granos".
function descargasGuardarCtg_(vista, hojaCargas, cargas) {
  if (!vista || vista.getLastRow() < 2) return 0;
  const colCtg = cargas.columnas.indexOf("ctg") + 1;
  if (!colCtg) throw new Error('No encuentro la columna "ctg" en "' + DESCARGAS_PESTANA_CARGAS + '".');
  const filas = vista.getRange(2, 1, vista.getLastRow() - 1, DESCARGAS_VISTA.length).getValues();
  let cambios = 0;
  filas.forEach(function (f) {
    const id = String(f[DESCARGAS_COL_ID - 1]).trim();
    if (!id) return;
    const nuevo = descargasCtg_(f[DESCARGAS_COL_CTG - 1]);
    if (nuevo === descargasCtg_(f[DESCARGAS_COL_BASE - 1])) return;
    cargas.filas.forEach(function (c, i) {
      if (String(c.id) !== id) return;
      hojaCargas.getRange(i + 2, colCtg).setValue(nuevo === "" ? "" : Number(nuevo));
      c.ctg = nuevo;
      cambios++;
    });
  });
  return cambios;
}

function descargasEscribirVista_(hoja, resultado) {
  const n = DESCARGAS_VISTA.length;
  if (hoja.getMaxRows() < resultado.length + 1) hoja.insertRowsAfter(hoja.getMaxRows(), resultado.length + 1 - hoja.getMaxRows() + 50);
  const todo = hoja.getRange(2, 1, hoja.getMaxRows() - 1, n);
  todo.clearContent();
  todo.setBackground(null);
  hoja.getRange(2, DESCARGAS_COL_CTG, hoja.getMaxRows() - 1, 1).setNumberFormat("0");
  hoja.getRange(2, 10, hoja.getMaxRows() - 1, 1).setNumberFormat("0");
  if (!resultado.length) return;
  const fecha = (f) => (f ? new Date(f.a, f.m - 1, f.d) : "");
  const numero = (t) => (t === "" ? "" : Number(t));
  const valores = resultado.map(function (r) {
    const f = r.fila.slice();
    f[0] = fecha(r.fecha);
    f[11] = fecha(r.fechaDescarga);
    f[DESCARGAS_COL_CTG - 1] = numero(f[DESCARGAS_COL_CTG - 1]);
    f[9] = numero(f[9]);
    f[DESCARGAS_COL_BASE - 1] = numero(f[DESCARGAS_COL_BASE - 1]);
    return f;
  });
  hoja.getRange(2, 1, valores.length, n).setValues(valores);
  hoja.getRange(2, 1, valores.length, 1).setNumberFormat("dd/mm/yyyy");
  hoja.getRange(2, 12, valores.length, 1).setNumberFormat("dd/mm/yyyy");
  hoja.getRange(2, DESCARGAS_COL_CTG, valores.length, 1).setBackground("#fff2a8");
  const color = { ok: "#d9ead3", falta: "#fce5cd", error: "#f4cccc" };
  hoja.getRange(2, 9, valores.length, 1).setBackgrounds(resultado.map((r) => [color[r.tipo] || null]));
}

function descargasEscribirUnus_(hoja, resultado) {
  const desde = DESCARGAS_UNUS_PEGADO.length + 1;
  const n = DESCARGAS_UNUS_CALCULADO.length;
  hoja.getRange(1, desde, 1, n).setValues([DESCARGAS_UNUS_CALCULADO]).setFontWeight("bold").setBackground("#cfe2f3");
  const filas = hoja.getMaxRows() - 1;
  if (filas < 1) return;
  const valores = [];
  for (let i = 0; i < filas; i++) valores.push(new Array(n).fill(""));
  resultado.forEach(function (r) { if (r.fila >= 2) valores[r.fila - 2] = r.valores; });
  hoja.getRange(2, desde, filas, n).setValues(valores);
}

function actualizarDescargas() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  // El mismo candado que usa la app al guardar: no se pisan entre sí.
  const candado = LockService.getScriptLock();
  candado.waitLock(30000);
  try {
    const hojaCargas = ss.getSheetByName(DESCARGAS_PESTANA_CARGAS);
    if (!hojaCargas) throw new Error('No existe la pestaña "' + DESCARGAS_PESTANA_CARGAS + '".');
    const unus = descargasPestana_(ss, DESCARGAS_PESTANA_UNUS, DESCARGAS_UNUS_PEGADO.concat(DESCARGAS_UNUS_CALCULADO));
    const vista = descargasPestana_(ss, DESCARGAS_PESTANA_VISTA, DESCARGAS_VISTA);
    const cargas = descargasLeerCargas_(hojaCargas);
    const guardados = descargasGuardarCtg_(vista, hojaCargas, cargas);
    const valoresUnus = unus.getRange(1, 1, Math.max(unus.getLastRow(), 1), DESCARGAS_UNUS_PEGADO.length).getValues();
    const res = calcularDescargas(cargas.filas, valoresUnus);
    descargasEscribirVista_(vista, res.vista);
    descargasEscribirUnus_(unus, res.unus);
    SpreadsheetApp.flush();
    return { camiones: res.vista.length, descargas: res.unus.length, ctgGuardados: guardados };
  } finally {
    candado.releaseLock();
  }
}

function descargasAlEditar(e) {
  const nombre = e && e.range ? e.range.getSheet().getName() : "";
  if ([DESCARGAS_PESTANA_UNUS, DESCARGAS_PESTANA_VISTA, DESCARGAS_PESTANA_CARGAS].indexOf(nombre) === -1) return;
  actualizarDescargas();
}

function descargasMenu() {
  SpreadsheetApp.getUi().createMenu("Descargas").addItem("Actualizar ahora", "actualizarDescargas").addToUi();
}

/** Correr UNA vez (▶): crea las pestañas y los disparadores. Repetirlo no duplica nada. */
function instalarDescargas() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const propias = ["actualizarDescargas", "descargasAlEditar", "descargasMenu"];
  ScriptApp.getProjectTriggers()
    .filter((t) => propias.indexOf(t.getHandlerFunction()) >= 0)
    .forEach((t) => ScriptApp.deleteTrigger(t));
  const r = actualizarDescargas();
  ScriptApp.newTrigger("actualizarDescargas").timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger("descargasAlEditar").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("descargasMenu").forSpreadsheet(ss).onOpen().create();
  const vista = ss.getSheetByName(DESCARGAS_PESTANA_VISTA);
  vista.hideColumns(DESCARGAS_COL_ID, 2);
  vista.setColumnWidth(DESCARGAS_COL_CTG, 130);
  try {
    descargasMenu();
    ss.toast("Pestañas listas. Pegá la descarga en UNUS.", "Descargas", 8);
  } catch (err) {}
  return r;
}

if (typeof module !== "undefined") {
  module.exports = { calcularDescargas, actualizarDescargas, instalarDescargas, descargasAlEditar, DESCARGAS_UNUS_PEGADO, DESCARGAS_VISTA };
}
