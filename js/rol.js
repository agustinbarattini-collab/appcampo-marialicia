import { APP_CONFIG } from "./config.js";

// Links por rol: cada uno oculta las pestañas que no le corresponden y abre
// directo en la primera. "Maestros" queda visible para todos los roles
// porque ahí se actualizan los datos base (lotes, insumos, etc.) desde Sheets.
// Ejemplos de link para compartir: "https://.../?rol=granos", "?rol=siembra",
// "?rol=fitoinsumos", "?rol=gauna". "?rol=todos" vuelve al acceso completo.
//
// Un rol con "contratista" es el link de ese contratista: ve solo SUS órdenes y
// sus aplicaciones, y el contratista queda fijo al cargar. El nombre tiene que
// ser igual al de Maestros - Contratistas. Para otro contratista, agregar otra
// línea como la de "gauna".
const ROLES = {
  granos: { rutas: ["carga", "maestros"] },
  siembra: { rutas: ["siembra", "maestros"] },
  fitoinsumos: { rutas: ["insumos", "fitosanitarios", "maestros"] },
  gauna: { rutas: ["ordenes", "fitosanitarios", "insumos", "maestros"], contratista: "Gauna" },
};

// El rol se guarda por empresa: todas las apps comparten el mismo dominio y con
// una sola clave, abrir la app de otra empresa cambiaba el rol de esta.
const ROL_STORAGE_KEY = "appcampo_rol_" + APP_CONFIG.empresaId;
const ROL_STORAGE_KEY_ANTERIOR = "appcampo_rol"; // teléfonos instalados antes

function resolverRol() {
  const rolUrl = new URLSearchParams(location.search).get("rol");
  if (rolUrl === "todos" || (rolUrl && ROLES[rolUrl])) {
    localStorage.setItem(ROL_STORAGE_KEY, rolUrl);
    return ROLES[rolUrl] ? rolUrl : null;
  }
  const guardado = localStorage.getItem(ROL_STORAGE_KEY) || localStorage.getItem(ROL_STORAGE_KEY_ANTERIOR);
  return ROLES[guardado] ? guardado : null;
}

const rolActivo = resolverRol();

// Si es null, no hay restricción (acceso completo, comportamiento de siempre).
const rutasPermitidas = rolActivo ? ROLES[rolActivo].rutas : null;

const normalizarNombre = (t) => String(t || "").trim().toLowerCase();

// Nombre para mostrar del contratista de este link ("" = la app es de todos).
const NOMBRE_CONTRATISTA = String(APP_CONFIG.contratistaFijo || (rolActivo && ROLES[rolActivo].contratista) || "").trim();

// ¿Esto (una orden o una aplicación) se muestra en este link?
function esDelContratista(registro) {
  return !NOMBRE_CONTRATISTA || normalizarNombre(registro.contratistaNombre) === normalizarNombre(NOMBRE_CONTRATISTA);
}

export { rutasPermitidas, NOMBRE_CONTRATISTA, esDelContratista, normalizarNombre };
