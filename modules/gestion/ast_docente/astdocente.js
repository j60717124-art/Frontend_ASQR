// MÓDULO ASISTENCIA DOCENTE

const OK = "Aceptado";
const NO = "Rechazado";

const diaISO = (hace = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - hace);
  return d.toLocaleDateString("en-CA");
};

const estado = { lista: [], docentes: [], pagina: 1 };
const POR_PAGINA = 10;

// UTILIDADES
const $ = (id) => document.getElementById(id);
const escapar = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const normalizar = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const nombreDeRegistro = (r) => r.docente_nombre || "Docente no encontrado";
const inicialesDeRegistro = (r) => {
  const partes = String(r.docente_nombre || "?").trim().split(/\s+/);
  return ((partes[0]?.[0] ?? "?") + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
};
const nombreDocente = (id) => {
  const d = estado.docentes.find(x => String(x.iddocente) === String(id));
  return d ? `${d.apellidos}, ${d.nombres}` : "Docente no encontrado";
};

const COLORES = [
  "linear-gradient(135deg, var(--secondary-500), var(--secondary-700))",
  "linear-gradient(135deg, var(--tertiary-500), var(--tertiary-600))",
  "linear-gradient(135deg, var(--cyan-500), var(--cyan-700))",
  "linear-gradient(135deg, var(--primary-500), var(--primary-700))"
];

const fmtFecha = formatearFecha;
const hhmm = (h) => String(h).slice(0, 5);

function distanciaM(lat1, lon1, lat2, lon2) {
  const R = 6371000, rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
            Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const ICO = {
  pin: '<path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  del: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5"/>'
};
const icono = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none" aria-hidden="true">${ICO[n]}</svg>`;

// LISTADO
function filtrados() {
  const q = normalizar($("fBuscar").value.trim());
  const res = $("fResultado").value;
  const desde = $("fDesde").value;
  const hasta = $("fHasta").value;
  return estado.lista
    .filter(r =>
      (!q || normalizar(nombreDeRegistro(r)).includes(q)) &&
      (!res || r.resultado === res) &&
      (!desde || r.fecha >= desde) &&
      (!hasta || r.fecha <= hasta))
    .sort((a, b) => (b.fecha + b.hora).localeCompare(a.fecha + a.hora));
}

function pintar() {
  const lista = filtrados();
  const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  estado.pagina = Math.min(estado.pagina, paginas);
  const inicio = (estado.pagina - 1) * POR_PAGINA;
  const visibles = lista.slice(inicio, inicio + POR_PAGINA);

  $("vacio").hidden = lista.length > 0;

  $("tbody").innerHTML = visibles.map(r => {
    const tieneUbic = r.latitud != null && r.longitud != null;
    const coords = tieneUbic
      ? `<a class="coords" href="https://www.google.com/maps/search/?api=1&query=${r.latitud},${r.longitud}" target="_blank" rel="noopener" title="Ver en el mapa">${icono("pin")}${Number(r.latitud).toFixed(5)}, ${Number(r.longitud).toFixed(5)}</a>`
      : '<span class="muted">—</span>';
    return `
    <tr>
      <td data-label="Fecha">${fmtFecha(r.fecha)}</td>
      <td data-label="Hora" class="time">${hhmm(r.hora)}</td>
      <td data-label="Docente">
        <div class="user">
          <span class="user__avatar" style="background:${COLORES[r.docente_iddocente % COLORES.length]}">${escapar(inicialesDeRegistro(r))}</span>
          <strong>${escapar(nombreDeRegistro(r))}</strong>
        </div>
      </td>
      <td data-label="Resultado"><span class="badge badge--${r.resultado === OK ? "ok" : "out"}">${escapar(r.resultado)}</span></td>
      <td data-label="Motivo" class="muted reason">${r.motivo_rechazo ? escapar(r.motivo_rechazo) : "—"}</td>
      <td data-label="Ubicación">${coords}</td>
      <td>
        <div class="row-actions">
          <button class="icon-btn" data-accion="editar" data-id="${r.idasistencia_docente}" title="Editar" aria-label="Editar asistencia de ${escapar(nombreDeRegistro(r))}">${icono("edit")}</button>
          <button class="icon-btn icon-btn--danger" data-accion="eliminar" data-id="${r.idasistencia_docente}" title="Eliminar" aria-label="Eliminar asistencia de ${escapar(nombreDeRegistro(r))}">${icono("del")}</button>
        </div>
      </td>
    </tr>`;
  }).join("");

  $("pager").hidden = lista.length <= POR_PAGINA;
  $("pagerInfo").textContent = `${inicio + 1}–${inicio + visibles.length} de ${lista.length}`;
  $("btnPrev").disabled = estado.pagina <= 1;
  $("btnNext").disabled = estado.pagina >= paginas;
  const ok = lista.filter(r => r.resultado === OK).length;
  const no = lista.length - ok;
  const pct = (n) => (lista.length ? `${Math.round((n / lista.length) * 100)} %` : "0 %");
  $("stTotal").textContent = lista.length;
  $("stOk").textContent = ok;
  $("stNo").textContent = no;
  $("stOkPct").textContent = `${pct(ok)} del total`;
  $("stNoPct").textContent = `${pct(no)} del total`;
  const desde = $("fDesde").value, hasta = $("fHasta").value;
  $("stRango").textContent = desde || hasta
    ? `${desde ? fmtFecha(desde) : "Inicio"} → ${hasta ? fmtFecha(hasta) : "hoy"}`
    : "Todos los días";
  $("btnLimpiar").hidden = !($("fBuscar").value || $("fResultado").value || desde || hasta);
  const total = estado.lista.length;
  $("resumen").textContent = `${total} ${total === 1 ? "registro" : "registros"} de asistencia`;
}

// COMBOS
function llenarDocentes(actualId) {
  const lista = estado.docentes.slice().sort((a, b) => a.apellidos.localeCompare(b.apellidos, "es"));
  $("docente_iddocente").innerHTML = '<option value="">Selecciona un docente</option>' +
    lista.map(d => `<option value="${d.iddocente}">${escapar(d.apellidos)}, ${escapar(d.nombres)}</option>`).join("");
}

// FORMULARIO
const dlg = $("dlgAsis");
const form = $("formAsis");

const REGLAS_ERROR = [
  [/docente/i, "docente_iddocente"],
  [/fecha/i, "fecha"],
  [/hora/i, "hora"],
  [/motivo/i, "motivo_rechazo"],
  [/latitud/i, "latitud"],
  [/longitud/i, "longitud"]
];

function limpiarErrores() {
  limpiarErroresFormulario(form);
}

function abrirFormulario(r = null) {
  limpiarErrores();
  form.reset();
  const editando = !!r;

  $("dlgTitulo").textContent = editando ? "Editar asistencia" : "Registrar asistencia";
  $("btnGuardar").textContent = editando ? "Guardar cambios" : "Guardar registro";
  $("idasistencia_docente").value = r?.idasistencia_docente ?? "";
  $("docente_iddocente").value = r?.docente_iddocente ?? "";
  $("fecha").value = r?.fecha ?? diaISO(0);
  $("hora").value = r ? String(r.hora).slice(0, 8) : new Date().toLocaleTimeString("en-CA", { hour12: false });
  $("resultado").value = r?.resultado ?? OK;
  $("motivo_rechazo").value = r?.motivo_rechazo ?? "";
  $("latitud").value = r?.latitud ?? "";
  $("longitud").value = r?.longitud ?? "";
  $("dist").textContent = "";
  if (editando) $("docente_iddocente").disabled = true; else $("docente_iddocente").disabled = false;
  dlg.showModal();
  $("docente_iddocente").focus();
}

function marcarError(campo, msg) {
  marcarErrorCampo(form, campo, msg);
}

function validar() {
  limpiarErrores();
  let ok = true;
  const res = $("resultado").value;
  const motivo = $("motivo_rechazo").value.trim();

  if (!$("docente_iddocente").value) { marcarError("docente_iddocente", "Selecciona un docente."); ok = false; }
  if (!$("fecha").value) { marcarError("fecha", "Indica la fecha."); ok = false; }
  if (!$("hora").value) { marcarError("hora", "Indica la hora."); ok = false; }
  if (res === NO && !motivo) {
    marcarError("motivo_rechazo", "Escribe el motivo del rechazo."); ok = false;
  }
  const lat = $("latitud").value, lon = $("longitud").value;
  if (lat && isNaN(Number(lat))) { marcarError("latitud", "La latitud no es válida."); ok = false; }
  if (lon && isNaN(Number(lon))) { marcarError("longitud", "La longitud no es válida."); ok = false; }

  return ok;
}

// Guardar
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!validar()) { form.querySelector(".is-invalid")?.focus(); return; }

  const id = $("idasistencia_docente").value;
  const editando = !!id;
  const payload = {
    docente_iddocente: Number($("docente_iddocente").value),
    fecha: $("fecha").value,
    hora: $("hora").value,
    resultado: $("resultado").value,
    motivo_rechazo: $("resultado").value === NO ? $("motivo_rechazo").value.trim() : null,
    latitud: $("latitud").value ? Number($("latitud").value) : null,
    longitud: $("longitud").value ? Number($("longitud").value) : null
  };

  setCargando($("btnGuardar"), true, "Guardando…");
  try {
    if (editando) {
      await apiPut(`/asistencia-docentes/${id}`, payload);
      mostrarExito("Registro actualizado correctamente");
    } else {
      await apiPost(`/asistencia-docentes`, payload);
      mostrarExito("Asistencia registrada correctamente");
    }
    await cargarAsistencias();
    dlg.close();
  } catch (err) {
    errorFormulario(form, err, REGLAS_ERROR, "No se pudo guardar el registro.");
  } finally {
    setCargando($("btnGuardar"), false);
  }
});

// Ubicación
$("btnUbicacion").addEventListener("click", () => {
  if (!navigator.geolocation) return mostrarAviso("Tu navegador no soporta geolocalización.");
  const btn = $("btnUbicacion");
  setCargando(btn, true, "Buscando…");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      $("latitud").value = pos.coords.latitude.toFixed(7);
      $("longitud").value = pos.coords.longitude.toFixed(7);
      $("dist").textContent = `Precisión: ${Math.round(pos.coords.accuracy)} m`;
      $("dist").className = "dist";
      setCargando(btn, false);
    },
    (err) => {
      mostrarError(err, "No se pudo obtener la ubicación.");
      setCargando(btn, false);
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

// ACCIONES DE FILA
let idEliminar = null;

$("tbody").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-accion]");
  if (!btn) return;

  const id = String(btn.dataset.id);
  const reg = estado.lista.find(x => String(x.idasistencia_docente) === id);

  if (!reg) return;

  if (btn.dataset.accion === "editar") abrirFormulario(reg);

  if (btn.dataset.accion === "eliminar") {
    idEliminar = reg.idasistencia_docente;
    $("delTexto").textContent = `Se eliminará el registro de ${nombreDeRegistro(reg)} del ${fmtFecha(reg.fecha)}. Esta acción no se puede deshacer.`;
    $("dlgEliminar").showModal();
  }
});

$("btnConfirmarEliminar").addEventListener("click", async () => {
  const btnDel = $("btnConfirmarEliminar");
  setCargando(btnDel, true, "Eliminando…");
  try {
    await apiDelete(`/asistencia-docentes/${idEliminar}`);
    await cargarAsistencias();
    $("dlgEliminar").close();
    mostrarExito("Registro eliminado correctamente");
  } catch (err) {
    $("dlgEliminar").close();
    mostrarError(err, "No se pudo eliminar el registro.");
  } finally {
    setCargando(btnDel, false);
  }
});

// EVENTOS GENERALES
$("btnNuevo").addEventListener("click", () => abrirFormulario(null));
["fBuscar", "fResultado", "fDesde", "fHasta"].forEach(id => $(id).addEventListener("input", () => { estado.pagina = 1; pintar(); }));
$("btnLimpiar").addEventListener("click", () => {
  ["fBuscar", "fResultado", "fDesde", "fHasta"].forEach(id => ($(id).value = ""));
  estado.pagina = 1;
  pintar();
});
$("btnPrev").addEventListener("click", () => { estado.pagina--; pintar(); });
$("btnNext").addEventListener("click", () => { estado.pagina++; pintar(); });

document.querySelectorAll("[data-cerrar]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
document.querySelectorAll("dialog").forEach(d => d.addEventListener("mousedown", (e) => { if (e.target === d) d.close(); }));

// CARGA DE DATOS
async function cargarAsistencias() {
  try {
    const desde = $("fDesde").value;
    const hasta = $("fHasta").value;
    if (desde && hasta && desde > hasta) {
      mostrarAviso("La fecha «Desde» no puede ser posterior a «Hasta».");
      return;
    }

    let url = '/asistencia-docentes';
    const params = new URLSearchParams();
    if (desde) params.append('fecha_inicio', desde);
    if (hasta) params.append('fecha_fin', hasta);
    if (params.toString()) url += `?${params.toString()}`;

    estado.lista = await apiGet(url);
    pintar();
  } catch (err) {
    $("resumen").textContent = "Error al cargar registros.";
    mostrarError(err, "No se pudieron cargar los registros de asistencia.");
    mostrarErrorTabla($("tbody"), err, cargarAsistencias);
  }
}

async function cargarDocentes() {
  try {
    estado.docentes = await apiGet('/docentes');
    llenarDocentes();
  } catch (err) {
    console.error("Error al cargar docentes", err);
  }
}

// INICIO
(async function iniciar() {
  mostrarSkeleton($("tbody"), 6);
  $("resumen").textContent = "Cargando datos...";
  await Promise.all([cargarDocentes(), cargarAsistencias()]);
})();

// PERMISOS
aplicarSoloLectura(esAdmin(), ["btnNuevo"]);