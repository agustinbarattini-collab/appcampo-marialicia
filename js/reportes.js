// Pestaña "Reporte": rindes por lote. Solo lectura, no guarda ni cambia nada.
import { dbGetAll } from "./db.js";
import { APP_CONFIG } from "./config.js";
import { getSilosBolsaConStock } from "./stockUtils.js";
import { calcularReporte, opcionesReporte } from "./reporteCalculo.js";
import { traerDescargas } from "./sync.js";

// Los kg de recibo viven solo en la planilla: se traen al abrir la pestaña y se
// guarda la última copia para verla sin señal.
const CACHE_KEY = "appcampo_descargas_" + APP_CONFIG.empresaId;
const MENSAJE_SCRIPT = "Falta actualizar el script de la planilla para ver los kg de recibo.";

let seleccion = "";

const miles = (n) => Math.round(n).toLocaleString("es-AR");
const kgOGuion = (n) => (Math.round(n) ? miles(n) : "–");
const unDecimal = (n) => (n === null ? "–" : n.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%");
const escapar = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function leerCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY)) || null;
  } catch {
    return null;
  }
}

// Devuelve "" si quedó actualizado, o el motivo por el que no.
async function actualizarDescargas() {
  if (!APP_CONFIG.sheetsWebAppUrl) return "Esta app no tiene planilla conectada.";
  if (!navigator.onLine) return "Sin conexión.";
  try {
    const data = await traerDescargas();
    if (!data.ok) return String(data.error).includes("tipo desconocido") ? MENSAJE_SCRIPT : "La planilla respondió: " + data.error;
    localStorage.setItem(CACHE_KEY, JSON.stringify({ fecha: new Date().toISOString(), filas: data.descargas }));
    return "";
  } catch {
    return "No se pudo conectar con la planilla.";
  }
}

function tarjeta(titulo, valor, unidad = "kg") {
  return `<div class="rep-total"><span>${titulo}</span><strong>${valor}</strong><em>${unidad}</em></div>`;
}

const rinde = (v) => (v === null ? "–" : miles(v));

function filaLote(f) {
  const marcas = [
    f.finalizado ? "" : '<span class="rep-pendiente" title="El lote todavía no se marcó como finalizado">rinde parcial</span>',
    f.sinDescarga ? `<span class="rep-pendiente" title="Camiones sin descarga">${f.sinDescarga} sin descarga</span>` : "",
  ].join("");
  return `<tr>
    <th scope="row">${escapar(f.nombre)}${marcas}</th>
    <td>${f.ha ? f.ha.toLocaleString("es-AR") : "–"}</td>
    <td>${f.haCosechada ? f.haCosechada.toLocaleString("es-AR") : "–"}</td>
    <td>${miles(f.campo)}</td>
    <td>${kgOGuion(f.brutos)}</td>
    <td>${kgOGuion(f.mermas)}</td>
    <td>${unDecimal(f.pctMerma)}</td>
    <td>${kgOGuion(f.netos)}</td>
    <td>${kgOGuion(f.silo)}</td>
    <td class="rep-rinde">${rinde(f.rindeBruto)}</td>
    <td class="rep-rinde">${rinde(f.rindeNeto)}</td>
    <td class="rep-rinde rep-cos">${rinde(f.rindeBrutoCos)}</td>
    <td class="rep-rinde rep-cos">${rinde(f.rindeNetoCos)}</td>
  </tr>`;
}

function cuerpoReporte(r) {
  const avisos = [];
  if (r.total.sinDescarga) {
    avisos.push(
      `${r.total.sinDescarga} camión(es) todavía sin descarga (${miles(r.total.kgSinDescarga)} kg de campo): los rindes marcados están incompletos.`
    );
  }
  if (r.sinFinalizar.length) {
    avisos.push(`Lotes sin finalizar: ${r.sinFinalizar.map(escapar).join(", ")}. Su rinde es parcial hasta que se marque la última carga del lote.`);
  }
  if (r.sinHa.length) avisos.push(`Sin hectáreas en Plan de Siembra: ${r.sinHa.map(escapar).join(", ")}. No entran en el rinde total.`);
  if (Math.round(r.sinLoteBrutos)) {
    avisos.push(`${miles(r.sinLoteBrutos)} kg brutos recibidos salieron de stock cargado a mano en silo bolsa: no son de ningún lote.`);
  }
  return `
    <div class="rep-totales">
      ${tarjeta("Kg brutos recibo", miles(r.total.brutos))}
      ${tarjeta("Mermas", miles(r.total.mermas))}
      ${tarjeta("Kg netos a liquidar", miles(r.total.netos))}
      ${tarjeta("En silo bolsa", miles(r.saldoSilos))}
    </div>
    ${avisos.map((a) => `<div class="rep-aviso">${a}</div>`).join("")}
    <div class="card">
      <h2 style="margin-top:0;">Kilos por lote</h2>
      <div class="rep-scroll">
        <table class="rep-tabla">
          <thead><tr>
            <th>Lote</th><th>Ha sembradas</th><th>Ha cosechadas</th><th>Kg campo</th><th>Kg brutos recibo</th><th>Mermas (kg)</th><th>% merma</th>
            <th>Kg netos</th><th>Kg en silo bolsa</th>
            <th>Rinde bruto s/ sembrada kg/ha</th><th>Rinde neto s/ sembrada kg/ha</th>
            <th class="rep-cos">Rinde bruto s/ cosechada kg/ha</th><th class="rep-cos">Rinde neto s/ cosechada kg/ha</th>
          </tr></thead>
          <tbody>${r.filas.map(filaLote).join("")}</tbody>
          <tfoot>${filaLote({ ...r.total, sinDescarga: 0 })}</tfoot>
        </table>
      </div>
      <p class="muted">Rinde = (kg recibidos + saldo en silo bolsa) / hectáreas, sobre la superficie sembrada y sobre la cosechada. Las hectáreas cosechadas se cargan en la columna superficieCosechada de Maestros - Plan Siembra.</p>
    </div>
    <div class="card">
      <h2 style="margin-top:0;">Silo bolsa</h2>
      ${
        r.bolsas.length === 0
          ? '<div class="empty-state">No queda stock en silos bolsa.</div>'
          : `<table class="rep-tabla rep-bolsas">
              <thead><tr><th>Bolsa</th><th>Lote</th><th>Saldo (kg)</th></tr></thead>
              <tbody>${r.bolsas
                .map((b) => `<tr><th scope="row">${escapar(b.nombre)}</th><td>${b.lotes.map(escapar).join(", ") || "–"}</td><td>${miles(b.saldo)}</td></tr>`)
                .join("")}</tbody>
              <tfoot><tr><th scope="row">TOTAL</th><td></td><td>${miles(r.saldoSilos)}</td></tr></tfoot>
            </table>`
      }
    </div>`;
}

async function dibujar(container, estado) {
  const [cargas, planes, silos] = await Promise.all([dbGetAll("cargasGranos"), dbGetAll("planSiembra"), getSilosBolsaConStock()]);
  const el = container.querySelector("#reporte");
  if (!el) return; // el usuario ya cambió de pestaña
  const opciones = opcionesReporte(cargas);
  if (opciones.length === 0) {
    el.innerHTML = '<div class="card"><div class="empty-state">Todavía no hay cargas de granos.</div></div>';
    return;
  }
  const elegida = opciones.find((o) => o.clave === seleccion) || opciones[0];
  const cache = leerCache();
  const reporte = calcularReporte({
    cargas,
    silos,
    planes,
    descargas: cache ? cache.filas : [],
    campaniaId: elegida.campaniaId,
    grano: elegida.grano,
  });
  const actualizado = cache ? "Recibo actualizado el " + new Date(cache.fecha).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : "Sin datos de recibo";
  el.innerHTML = `
    <div class="card">
      <div class="field" style="margin-bottom:6px;">
        <label for="repCampania">Campaña y cultivo</label>
        <select id="repCampania">${opciones
          .map((o) => `<option value="${o.clave}"${o === elegida ? " selected" : ""}>${escapar(o.cultivo)}${o.campaniaNombre ? " · " + escapar(o.campaniaNombre) : ""}</option>`)
          .join("")}</select>
      </div>
      <div class="muted">${actualizado}${estado ? " · " + escapar(estado) : ""}</div>
    </div>
    ${cuerpoReporte(reporte)}`;
  el.querySelector("#repCampania").addEventListener("change", (e) => {
    seleccion = e.target.value;
    dibujar(container, estado);
  });
}

const reportesView = {
  async render(container) {
    container.innerHTML = '<div id="reporte"></div>';
    await dibujar(container, "actualizando…");
    // Sin esperar: la pestaña se ve al instante con la última copia.
    actualizarDescargas().then((error) => dibujar(container, error));
  },
};

export { reportesView };
