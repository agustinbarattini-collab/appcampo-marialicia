import { APP_CONFIG } from "./config.js";
import { toast } from "./ui.js";
import { NOMBRE_CONTRATISTA } from "./rol.js";

// Modo edición de las órdenes (Órdenes → ✏️): muestra los botones para reasignar una orden a
// otro contratista y para editar sus productos y dosis. Se prende y se apaga en cada celular
// y NUNCA en el link o app de un contratista.
const CLAVE_EDITOR = `appcampo_editor_zonas_${APP_CONFIG.empresaId}`;
const ES_CONTRATISTA = !!NOMBRE_CONTRATISTA;

function puedeEditarZonas() {
  if (ES_CONTRATISTA) return false;
  try {
    return localStorage.getItem(CLAVE_EDITOR) === "1";
  } catch (_) {
    return false;
  }
}

// Prende o apaga el modo edición en este celular. Devuelve cómo quedó: true = activado.
function alternarModoEditor() {
  if (ES_CONTRATISTA) return false;
  try {
    if (puedeEditarZonas()) localStorage.removeItem(CLAVE_EDITOR);
    else localStorage.setItem(CLAVE_EDITOR, "1");
  } catch (_) {
    toast("No se pudo cambiar el modo en este celular.");
  }
  return puedeEditarZonas();
}

export { puedeEditarZonas, alternarModoEditor };
