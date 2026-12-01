// ESCÁNER QR
// Modos: "docente" (QR institucional + geolocalización) y "estudiantes" (lista del horario con estados en vivo)
(() => {
  'use strict';

  const CONFIG = {
    cooldownMs: 3000,
    jsqrIntervalMs: 220,
    zona: 'America/La_Paz'
  };

  const $ = (sel) => document.querySelector(sel);
  const viewport = $('#viewport'), video = $('#video'), canvas = $('#canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const btnActivar = $('#btnActivar'), btnReintentar = $('#btnReintentar');
  const btnApagar = $('#btnApagar'), btnGirar = $('#btnGirar'), btnSonido = $('#btnSonido');
  const camIdle = $('#camIdle'), camError = $('#camError'), errTitulo = $('#errTitulo'), errTexto = $('#errTexto');
  const chipTexto = $('#chipTexto'), chipModo = $('#chipModo'), flash = $('#flash');
  const resultado = $('#resultado'), resIcono = $('#resIcono'), resTitulo = $('#resTitulo'), resMensaje = $('#resMensaje'), resEstudiante = $('#resEstudiante');
  const formManual = $('#formManual'), manualCodigo = $('#manualCodigo');
  const logLista = $('#logLista'), logVacio = $('#logVacio'), logResumen = $('#logResumen');
  const reloj = $('#reloj'), fechaHoy = $('#fechaHoy'), scanSub = $('#scanSub');
  const selectHorario = $('#selectHorario'), claseInfo = $('#claseInfo');
  const modoDocente = $('#modoDocente'), modoEstudiantes = $('#modoEstudiantes'), modoCount = $('#modoCount');
  const panelDocente = $('#panelDocente'), panelEstudiantes = $('#panelEstudiantes');
  const docEstado = $('#docEstado'), docIcono = $('#docIcono'), docTitulo = $('#docTitulo'), docMensaje = $('#docMensaje');
  const rosterSub = $('#rosterSub'), rosterLista = $('#rosterLista'), rosterVacio = $('#rosterVacio'), rosterBuscar = $('#rosterBuscar'), rosterFiltros = $('#rosterFiltros');
  const stOk = $('#stOk'), stLate = $('#stLate'), stMiss = $('#stMiss'), stMissLbl = $('#stMissLbl'), progBar = $('#progBar');
  const cTodos = $('#cTodos'), cOk = $('#cOk'), cLate = $('#cLate'), cMiss = $('#cMiss'), chipFalta = $('#chipFalta');
  const state = {
    stream: null, detector: null, track: null, facingMode: 'environment',
    scanning: false, jsqrTimer: null, rafId: null, sonido: true,
    ultimoCodigo: null, ultimoTs: 0,
    registros: [], horarios: [], horarioSeleccionado: null,
    procesando: false,
    inscritos: {},
    modo: 'estudiantes',
    roster: [],
    rosterCargando: false,
    filtro: 'todos',
    docente: { estado: null, hora: null, motivo: '' },
    terminada: false,
    estadoClase: ''
  };

  // UTILIDADES
  const fmtHora = (d = new Date()) => d.toLocaleTimeString('es-ES', { hour12: false });
  const fmtFechaLarga = (d = new Date()) => {
    const t = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  const hhmm = (t) => String(t).slice(0, 5);
  const aSQL = (t) => (String(t).length === 5 ? `${t}:00` : String(t));
  const horaLaPaz = () => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: CONFIG.zona }).format(new Date());
  const hoyISO = () => new Date().toLocaleDateString('en-CA', { timeZone: CONFIG.zona });
  const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const tokens = (s) => normalizar(s).split(/[\s,]+/).filter(Boolean).sort().join(' ');
  const inicialesDe = (nombre) => String(nombre || '?').replace(',', ' ').trim().split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase() || '?';
  const escaparHTML = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICONOS = { idle: '⌛', scanning: '🔍', ok: '✓', tarde: '⏱', error: '✕' };
  const ETIQUETA_DIA = { LUNES: 'Lunes', MARTES: 'Martes', MIERCOLES: 'Miércoles', JUEVES: 'Jueves', VIERNES: 'Viernes', SABADO: 'Sábado', DOMINGO: 'Domingo' };
  const diaHoyBolivia = () => {
    const nombre = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: CONFIG.zona }).format(new Date());
    return { Sunday: 'DOMINGO', Monday: 'LUNES', Tuesday: 'MARTES', Wednesday: 'MIERCOLES', Thursday: 'JUEVES', Friday: 'VIERNES', Saturday: 'SABADO' }[nombre];
  };
  const horarioActual = () => state.horarios.find(h => Number(h.idhorario) === Number(state.horarioSeleccionado)) || null;

  function toast(msg, tipo = 'info', ms) {
    if (typeof mostrarToast === 'function') {
      mostrarToast(msg, tipo === 'ok' ? 'success' : tipo === 'err' ? 'error' : 'info', ms);
    } else {
      console.log(`[Toast ${tipo}] ${msg}`);
    }
  }

  let audioCtx = null;
  function beep(ok = true) {
    if (!state.sonido) return;
    try {
      audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
      osc.type = 'sine'; osc.frequency.value = ok ? 880 : 220;
      gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.18, audioCtx.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.18);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(); osc.stop(audioCtx.currentTime + 0.2);
    } catch { }
  }

  // ESTADO DE LA CLASE (por iniciar / en curso / finalizada)
  function calcularEstadoClase() {
    const h = horarioActual();
    if (!h) return { clave: '', texto: '', terminada: false };
    if (h.dia !== diaHoyBolivia()) return { clave: 'otro', texto: 'Otro día', terminada: false };
    const ahora = horaLaPaz();
    if (ahora < aSQL(h.hora_inicio)) return { clave: 'pronto', texto: 'Por iniciar', terminada: false };
    if (ahora >= aSQL(h.hora_fin)) return { clave: 'fin', texto: 'Finalizada', terminada: true };
    return { clave: 'curso', texto: 'En curso', terminada: false };
  }

  function pintarClaseInfo() {
    const h = horarioActual();
    if (!h) { claseInfo.hidden = true; claseInfo.innerHTML = ''; return; }
    const e = calcularEstadoClase();
    state.terminada = e.terminada;
    state.estadoClase = e.clave;
    const cls = e.clave === 'curso' ? 'badge--ok' : e.clave === 'fin' ? 'badge--out' : 'badge--info';
    claseInfo.innerHTML =
      `<strong>${escaparHTML(h.nombre_materia)}</strong>` +
      `<span class="dot-sep">${escaparHTML(h.aula_nombre || 'Sin aula')}</span>` +
      `<span class="dot-sep">${escaparHTML(hhmm(h.hora_inicio))}–${escaparHTML(hhmm(h.hora_fin))}</span>` +
      `<span class="badge ${cls}">${escaparHTML(e.texto)}</span>`;
    claseInfo.hidden = false;
  }

  function tickReloj() {
    reloj.textContent = fmtHora();
    fechaHoy.textContent = fmtFechaLarga();
    // Si la clase cambia de estado (ej. termina), se repinta
    const e = calcularEstadoClase();
    if (e.clave !== state.estadoClase) { pintarClaseInfo(); pintarRoster(); }
  }
  setInterval(tickReloj, 1000);

  // RESULTADO DEL ÚLTIMO ESCANEO
  function pintarResultado(estado, titulo, mensaje, estudiante = null) {
    resultado.dataset.estado = estado;
    resIcono.textContent = ICONOS[estado] || '•';
    resTitulo.textContent = titulo;
    resMensaje.textContent = mensaje;

    if (estudiante) {
      const badgeCls = estado === 'ok' ? 'badge--ok' : estado === 'tarde' ? 'badge--late' : 'badge--out';
      const badgeTxt = estado === 'ok' ? 'Presente' : estado === 'tarde' ? 'Retraso' : 'Rechazado';
      resEstudiante.innerHTML = `<strong>${escaparHTML(estudiante.nombre)}</strong><span>${escaparHTML(estudiante.curso || '—')}</span><span class="badge ${badgeCls}">${badgeTxt}</span>`;
      resEstudiante.hidden = false;
    } else {
      resEstudiante.hidden = true; resEstudiante.innerHTML = '';
    }
  }

  function mensajeEspera() {
    return state.modo === 'docente'
      ? ['Esperando QR institucional', 'Escanea el código fijo del aula.']
      : (state.horarioSeleccionado
        ? ['Esperando escaneo', 'Acerca la tarjeta del estudiante al marco.']
        : ['Esperando escaneo', 'Primero selecciona una materia.']);
  }

  // ACTIVIDAD DEL DÍA
  function pintarRegistros() {
    logLista.innerHTML = '';
    const total = state.registros.length;
    const rech = state.registros.filter(r => r.estado === 'error').length;
    logResumen.textContent = total ? `${total} registro${total === 1 ? '' : 's'} · ${rech} rechazado${rech === 1 ? '' : 's'}` : 'Aún no hay registros.';
    logVacio.hidden = total > 0;
    [...state.registros].reverse().slice(0, 40).forEach(r => {
      const avatarCls = r.estado === 'ok' ? 'log__avatar--ok' : r.estado === 'tarde' ? 'log__avatar--late' : 'log__avatar--out';
      const badgeCls = r.estado === 'ok' ? 'badge--ok' : r.estado === 'tarde' ? 'badge--late' : 'badge--out';
      const badgeTxt = r.estado === 'ok' ? 'Presente' : r.estado === 'tarde' ? 'Retraso' : 'Rechazado';
      const detalle = r.origen === 'docente' ? (r.curso || '—') : `${r.curso || '—'} · ${r.origen === 'manual' ? 'Manual' : 'QR'}`;
      const li = document.createElement('li');
      li.innerHTML = `<div class="log__avatar ${avatarCls}">${escaparHTML(inicialesDe(r.nombre || r.codigo))}</div><div class="log__info"><strong>${escaparHTML(r.nombre || 'Desconocido')}</strong><span>${escaparHTML(detalle)}</span></div><span class="badge ${badgeCls}">${badgeTxt}</span><span class="log__hora">${escaparHTML(r.hora)}</span>`;
      logLista.appendChild(li);
    });
  }

  // MODOS
  function setModo(modo) {
    state.modo = modo;
    const esDoc = modo === 'docente';
    modoDocente.setAttribute('aria-selected', String(esDoc));
    modoEstudiantes.setAttribute('aria-selected', String(!esDoc));
    panelDocente.hidden = !esDoc;
    panelEstudiantes.hidden = esDoc;
    chipModo.textContent = esDoc ? 'Docente' : 'Estudiantes';
    scanSub.textContent = esDoc
      ? 'Escanea el QR institucional para marcar tu asistencia como docente.'
      : 'Escanea la tarjeta de cada estudiante y mira su estado en la lista.';
    if (!state.procesando) { const [t, m] = mensajeEspera(); pintarResultado(state.stream ? 'scanning' : 'idle', t, m); }
  }

  modoDocente.addEventListener('click', () => setModo('docente'));
  modoEstudiantes.addEventListener('click', () => setModo('estudiantes'));

  // PANEL DOCENTE
  function pintarDocente() {
    const d = state.docente;
    docEstado.dataset.estado = d.estado || 'idle';
    if (d.estado === 'ok') {
      docIcono.textContent = '✓';
      docTitulo.textContent = 'Asistencia docente registrada';
      docMensaje.textContent = `Marcada a las ${d.hora}. Estás dentro de la geocerca de la institución.`;
    } else if (d.estado === 'error') {
      docIcono.textContent = '✕';
      docTitulo.textContent = 'Asistencia rechazada';
      docMensaje.textContent = `${d.motivo} Puedes volver a intentarlo.`;
    } else {
      docIcono.textContent = '⌛';
      docTitulo.textContent = 'Aún no marcaste tu asistencia';
      docMensaje.textContent = 'Activa la cámara y escanea el QR institucional del aula.';
    }
  }

  // LISTA DE ESTUDIANTES
  const estadoFila = (r) => r.estado ? r.estado : (state.terminada ? 'falta' : 'pend');

  function conteos() {
    const total = state.roster.length;
    const ok = state.roster.filter(r => r.estado === 'ok').length;
    const tarde = state.roster.filter(r => r.estado === 'tarde').length;
    return { total, ok, tarde, resto: total - ok - tarde };
  }

  function pintarRoster() {
    const c = conteos();
    const etiqueta = state.terminada ? 'Faltas' : 'Pendientes';

    stOk.textContent = c.ok;
    stLate.textContent = c.tarde;
    stMiss.textContent = c.resto;
    stMissLbl.textContent = etiqueta;
    stMiss.closest('.stat').classList.toggle('is-wait', !state.terminada);
    cTodos.textContent = c.total; cOk.textContent = c.ok; cLate.textContent = c.tarde; cMiss.textContent = c.resto;
    chipFalta.firstChild.textContent = etiqueta + ' ';
    modoCount.textContent = `${c.ok + c.tarde}/${c.total}`;
    progBar.style.width = c.total ? `${Math.round(((c.ok + c.tarde) / c.total) * 100)}%` : '0%';

    const h = horarioActual();
    rosterSub.textContent = !h ? 'Selecciona una materia para ver a los inscritos.'
      : state.rosterCargando ? 'Cargando estudiantes…'
      : `${c.total} inscrito${c.total === 1 ? '' : 's'} en ${h.nombre_materia}`;

    const q = normalizar(rosterBuscar.value);
    const lista = state.roster.filter(r => {
      if (q && !normalizar(`${r.nombre} ${r.ci}`).includes(q)) return false;
      if (state.filtro === 'ok') return r.estado === 'ok';
      if (state.filtro === 'tarde') return r.estado === 'tarde';
      if (state.filtro === 'falta') return !r.estado;
      return true;
    });

    rosterVacio.hidden = lista.length > 0 || state.rosterCargando;
    rosterVacio.textContent = !h ? 'Selecciona una materia para cargar la lista.'
      : !state.roster.length ? 'Este horario aún no tiene estudiantes inscritos.'
      : 'Ningún estudiante coincide con el filtro.';

    const scroll = rosterLista.scrollTop;
    rosterLista.innerHTML = lista.map(r => {
      const e = estadoFila(r);
      const clsFila = e === 'ok' ? 'stu--ok' : e === 'tarde' ? 'stu--late' : e === 'falta' ? 'stu--miss' : '';
      const badge = e === 'ok' ? '<span class="badge badge--ok">Presente</span>'
        : e === 'tarde' ? '<span class="badge badge--late">Retraso</span>'
        : e === 'falta' ? '<span class="badge badge--out">Falta</span>'
        : '<span class="badge badge--pend">Pendiente</span>';
      const sub = r.estado ? `CI ${escaparHTML(r.ci)} · ${escaparHTML(r.hora || '')}` : `CI ${escaparHTML(r.ci)}`;
      const boton = r.estado ? '' : `<button class="stu__btn" type="button" data-marcar="${escaparHTML(r.id)}">Marcar</button>`;
      return `<li class="stu ${clsFila}" data-id="${escaparHTML(r.id)}">
        <span class="stu__avatar">${escaparHTML(inicialesDe(`${r.nombres} ${r.apellidos}`))}</span>
        <div class="stu__info"><strong>${escaparHTML(r.nombre)}</strong><span>${sub}</span></div>
        <div class="stu__side">${badge}${boton}</div>
      </li>`;
    }).join('');
    rosterLista.scrollTop = scroll;
  }

  function resaltarFila(id) {
    const li = rosterLista.querySelector(`[data-id="${CSS.escape(String(id))}"]`);
    if (!li) return;
    li.classList.add('is-new');
    // Desplaza solo la lista (no la página) para no perder la cámara de vista
    rosterLista.scrollTo({ top: Math.max(0, li.offsetTop - rosterLista.clientHeight / 2 + li.offsetHeight / 2), behavior: 'smooth' });
    setTimeout(() => li.classList.remove('is-new'), 1000);
  }

  rosterBuscar.addEventListener('input', pintarRoster);
  rosterFiltros.addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    state.filtro = b.dataset.f;
    rosterFiltros.querySelectorAll('.chip-f').forEach(x => x.classList.toggle('is-on', x === b));
    pintarRoster();
  });

  async function inscritosDelHorario(idHorario, forzar = false) {
    if (forzar || !state.inscritos[idHorario]) {
      state.inscritos[idHorario] = await apiGet(`/horarios/${idHorario}/estudiantes`);
    }
    return state.inscritos[idHorario];
  }

  // Si el backend permite consultar las asistencias del día, se refleja el estado ya guardado.
  // Si no responde o el formato es otro, la lista sigue funcionando con lo que se escanea en esta sesión.
  async function aplicarAsistenciaGuardada(idHorario) {
    try {
      const filas = await apiGet('/asistencia-estudiantes');
      if (!Array.isArray(filas) || idHorario !== state.horarioSeleccionado) return;
      const hoy = hoyISO();
      filas.forEach(f => {
        if (String(f.horario_idhorario) !== String(idHorario)) return;
        const fecha = String(f.fecha ?? f.fecha_asistencia ?? f.fecha_hora ?? '').slice(0, 10);
        if (!fecha || fecha !== hoy) return;
        const r = state.roster.find(x => String(x.id) === String(f.estudiante_idestudiante));
        if (!r || r.estado) return;
        const est = normalizar(f.estado);
        if (est === 'presente') { r.estado = 'ok'; r.hora = String(f.hora ?? f.hora_registro ?? '').slice(0, 8) || '—'; }
        else if (est === 'tardanza' || est === 'retraso') { r.estado = 'tarde'; r.hora = String(f.hora ?? f.hora_registro ?? '').slice(0, 8) || '—'; }
      });
    } catch { /* opcional */ }
  }

  async function cargarRoster() {
    const id = state.horarioSeleccionado;
    state.roster = [];
    state.filtro = 'todos';
    rosterFiltros.querySelectorAll('.chip-f').forEach(x => x.classList.toggle('is-on', x.dataset.f === 'todos'));
    pintarClaseInfo();
    if (!id) { state.rosterCargando = false; pintarRoster(); return; }

    state.rosterCargando = true;
    pintarRoster();
    try {
      const ins = await inscritosDelHorario(id, true);
      if (id !== state.horarioSeleccionado) return;
      state.roster = (ins || []).map(i => ({
        id: i.estudiante_idestudiante,
        ci: i.ci ?? '',
        nombres: i.nombres ?? '',
        apellidos: i.apellidos ?? '',
        nombre: `${i.apellidos ?? ''}, ${i.nombres ?? ''}`.trim(),
        estado: null, hora: null, raw: i
      })).sort((a, b) => a.apellidos.localeCompare(b.apellidos, 'es') || a.nombres.localeCompare(b.nombres, 'es'));
      await aplicarAsistenciaGuardada(id);
    } catch (err) {
      toast('No se pudo cargar la lista de estudiantes.', 'err');
    } finally {
      if (id === state.horarioSeleccionado) { state.rosterCargando = false; pintarRoster(); }
    }
  }

  function buscarEnRoster({ id, nombre, ci }) {
    if (id != null) { const r = state.roster.find(x => String(x.id) === String(id)); if (r) return r; }
    if (ci) { const r = state.roster.find(x => String(x.ci).toUpperCase() === String(ci).toUpperCase()); if (r) return r; }
    if (nombre) {
      const t = tokens(nombre);
      let r = state.roster.find(x => tokens(`${x.nombres} ${x.apellidos}`) === t);
      if (r) return r;
      const partes = t.split(' ');
      const cand = state.roster.filter(x => { const s = tokens(`${x.nombres} ${x.apellidos}`).split(' '); return partes.every(p => s.includes(p)); });
      if (cand.length === 1) return cand[0];
    }
    return null;
  }

  function marcarEnRoster(entrada, estadoUi, hora) {
    const r = buscarEnRoster(entrada);
    if (!r) return null;
    r.estado = estadoUi; r.hora = hora;
    pintarRoster();
    resaltarFila(r.id);
    return r;
  }

  // REGISTRO DE ASISTENCIA
  async function registrar(codigo) {
    const esInstitucional = codigo.startsWith('QRI:');

    if (state.modo === 'docente') {
      if (!esInstitucional) {
        beep(false); flashRojo();
        pintarResultado('error', 'No es el QR institucional', 'Estás en modo Docente. Para registrar estudiantes cambia a "Lista de estudiantes".');
        toast('Cambia a "Lista de estudiantes" para escanear alumnos', 'err');
        return;
      }
      return registrarAsistenciaDocente(codigo);
    }

    if (esInstitucional) {
      beep(false); flashRojo();
      pintarResultado('error', 'QR institucional detectado', 'Para marcar tu asistencia cambia a "Asistencia docente".');
      toast('Cambia a "Asistencia docente" para usar este QR', 'err');
      return;
    }
    if (!state.horarioSeleccionado) {
      toast('Selecciona una materia primero', 'err');
      pintarResultado('error', 'Sin materia seleccionada', 'Elige el horario antes de escanear a un estudiante.');
      selectHorario.focus();
      return;
    }
    return registrarAsistenciaEstudiante(codigo);
  }

  async function registrarAsistenciaEstudiante(codigoQr) {
    if (state.procesando) return;
    state.procesando = true;
    const hora = fmtHora();
    try {
      const response = await apiPost('/asistencia-estudiantes', {
        codigo_qr: codigoQr,
        horario_idhorario: state.horarioSeleccionado
      });
      const estadoBackend = response.estado || 'Presente';
      const estadoUi = /tard|retras/i.test(estadoBackend) ? 'tarde' : 'ok';
      const etiquetaEstado = estadoUi === 'tarde' ? 'Retraso' : 'Presente';
      const nombre = response.estudiante_nombre || 'Estudiante';
      pintarResultado(estadoUi, `Asistencia: ${etiquetaEstado}`, `Registrado a las ${hora}`, {
        nombre, curso: response.materia_nombre || '—'
      });
      beep(true); flashBlanco();
      toast(`${etiquetaEstado} · ${nombre}`, 'ok');

      const enLista = marcarEnRoster({ id: response.estudiante_idestudiante, nombre, ci: response.ci }, estadoUi, hora);
      if (!enLista) { await aplicarAsistenciaGuardada(state.horarioSeleccionado); pintarRoster(); }

      state.registros.push({ codigo: codigoQr, nombre, curso: response.materia_nombre || '—', hora, estado: estadoUi, origen: 'qr' });
      pintarRegistros();
    } catch (err) {
      beep(false); flashRojo();
      const msg = typeof mensajeDeError === 'function' ? mensajeDeError(err, 'No se pudo registrar la asistencia.') : 'Error de conexión.';
      pintarResultado('error', 'No se registró la asistencia', msg);
      if (typeof mostrarError === 'function') mostrarError(err, 'No se pudo registrar la asistencia.');
      state.registros.push({ codigo: codigoQr, nombre: 'No identificado', curso: msg, hora, estado: 'error', origen: 'qr' });
      pintarRegistros();
    } finally {
      state.procesando = false;
    }
  }

  function obtenerUbicacion() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Tu navegador no permite obtener la ubicación.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, (e) => {
        const msg = e.code === 1 ? 'Debes permitir el acceso a tu ubicación para marcar tu asistencia.'
          : e.code === 3 ? 'Se agotó el tiempo para obtener tu ubicación. Sal a un lugar abierto e intenta de nuevo.'
          : 'No se pudo obtener tu ubicación. Activa el GPS e intenta de nuevo.';
        reject(new Error(msg));
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    });
  }

  async function registrarAsistenciaDocente(codigoCompleto) {
    if (state.procesando) return;

    const partes = codigoCompleto.split(':');
    if (partes.length !== 3 || !partes[1] || !partes[2]) {
      beep(false); flashRojo();
      pintarResultado('error', 'QR institucional inválido', 'El código no tiene el formato esperado.');
      toast('QR institucional inválido', 'err');
      return;
    }
    const [, codigo, firma] = partes;

    state.procesando = true;
    if (typeof mostrarLoader === 'function') mostrarLoader('Obteniendo tu ubicación…');
    let pos;
    try {
      pos = await obtenerUbicacion();
    } catch (e) {
      if (typeof ocultarLoader === 'function') ocultarLoader();
      state.procesando = false;
      beep(false); flashRojo();
      pintarResultado('error', 'No se pudo marcar tu asistencia', e.message);
      state.docente = { estado: 'error', hora: fmtHora(), motivo: e.message };
      pintarDocente();
      if (typeof mostrarError === 'function') mostrarError(e);
      return;
    }

    try {
      const response = await apiPost('/asistencia-docentes', {
        codigo_qr: codigo, firma_qr: firma,
        latitud: pos.coords.latitude, longitud: pos.coords.longitude
      });
      registrarResultadoDocente(response);
    } catch (err) {
      if (err.datos && err.datos.resultado === 'Rechazado') {
        registrarResultadoDocente(err.datos);
      } else {
        beep(false); flashRojo();
        const msg = typeof mensajeDeError === 'function' ? mensajeDeError(err) : 'Error de conexión.';
        pintarResultado('error', 'No se pudo marcar tu asistencia', msg);
        state.docente = { estado: 'error', hora: fmtHora(), motivo: msg };
        pintarDocente();
        if (typeof mostrarError === 'function') mostrarError(err, 'No se pudo marcar tu asistencia.');
      }
    } finally {
      if (typeof ocultarLoader === 'function') ocultarLoader();
      state.procesando = false;
    }
  }

  function registrarResultadoDocente(response) {
    const aceptado = response.resultado === 'Aceptado';
    const motivo = response.motivo_rechazo || 'Asistencia rechazada.';
    const hora = fmtHora();
    pintarResultado(aceptado ? 'ok' : 'error',
      aceptado ? 'Asistencia docente registrada' : 'Asistencia rechazada',
      aceptado ? `Marcada a las ${hora}` : motivo,
      { nombre: 'Asistencia institucional', curso: aceptado ? 'Dentro de la geocerca' : motivo }
    );
    beep(aceptado); aceptado ? flashBlanco() : flashRojo();
    toast(aceptado ? 'Asistencia docente registrada' : motivo, aceptado ? 'ok' : 'err');

    state.docente = { estado: aceptado ? 'ok' : 'error', hora, motivo };
    pintarDocente();

    state.registros.push({
      codigo: 'DOCENTE', nombre: 'Asistencia docente', curso: aceptado ? 'Aceptada' : motivo, hora,
      estado: aceptado ? 'ok' : 'error', origen: 'docente'
    });
    pintarRegistros();
  }

  function flashBlanco() { flash.style.background = '#fff'; flash.classList.add('is-active'); setTimeout(() => flash.classList.remove('is-active'), 180); }
  function flashRojo() { flash.style.background = '#ef4444'; flash.classList.add('is-active'); setTimeout(() => flash.classList.remove('is-active'), 220); }

  function onCodigoDetectado(codigo) {
    if (!codigo) return;
    codigo = String(codigo).trim();
    const ahora = Date.now();
    if (codigo === state.ultimoCodigo && (ahora - state.ultimoTs) < CONFIG.cooldownMs) return;
    state.ultimoCodigo = codigo; state.ultimoTs = ahora;
    registrar(codigo);
  }

  // CÁMARA
  function mostrarEstadoChip(txt, activo = false) { chipTexto.textContent = txt; viewport.dataset.state = activo ? 'scanning' : 'idle'; }
  function mostrarErrorCamara(titulo, texto) { errTitulo.textContent = titulo; errTexto.textContent = texto; camError.hidden = false; camIdle.hidden = true; mostrarEstadoChip('Cámara apagada', false); }
  function ocultarMensajes() { camIdle.hidden = true; camError.hidden = true; }
  async function iniciarCamara() {
    ocultarMensajes(); mostrarEstadoChip('Iniciando cámara…', false); viewport.dataset.state = 'starting';

    if (!window.isSecureContext) {
      mostrarErrorCamara('Se requiere conexión segura (HTTPS)', 'La cámara solo funciona en "localhost" o en sitios con "https://". Si estás accediendo desde una IP de red local (ej. 192.168...), el navegador bloqueará la cámara por seguridad.');
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      mostrarErrorCamara('Cámara no soportada', 'Tu navegador no permite usar la cámara. Prueba actualizando a la última versión de Chrome o Edge.');
      return;
    }

    try {
      state.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: state.facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false
      });

      video.srcObject = state.stream;
      await video.play();

      state.track = state.stream.getVideoTracks()[0];
      btnApagar.hidden = false;
      btnGirar.hidden = false;
      mostrarEstadoChip('Cámara activa · Buscando QR…', true);
      viewport.dataset.state = 'scanning';
      await prepararDetector();
      arrancarEscaneo();
      const [t, m] = mensajeEspera();
      pintarResultado('scanning', t, m);
      toast('Cámara activada', 'ok');
    } catch (err) {
      console.error('[escáner]', err);
      detenerCamara();

      const mensajes = {
        NotAllowedError: 'Permiso denegado. Haz clic en el candado (🔒) en la barra de direcciones y permite el acceso a la cámara.',
        SecurityError: 'Permiso denegado. Habilita la cámara para este sitio.',
        NotFoundError: 'No se encontró ninguna cámara. Si estás en una laptop, verifica que la tapa esté abierta. Si estás en PC, conecta una webcam.',
        NotReadableError: 'La cámara está siendo usada por otra aplicación (Zoom, Teams, etc.). Ciérrala e intenta de nuevo.',
        OverconstrainedError: 'La cámara no soporta la resolución solicitada. Intenta con otra cámara.'
      };

      mostrarErrorCamara('No se pudo usar la cámara', mensajes[err.name] || err.message || 'Error desconocido.');
    }
  }

  async function prepararDetector() {
    if ('BarcodeDetector' in window) {
      try {
        const formatos = await BarcodeDetector.getSupportedFormats();
        if (formatos.includes('qr_code')) { state.detector = new BarcodeDetector({ formats: ['qr_code'] }); return; }
      } catch { }
    }
    state.detector = null;
  }

  function arrancarEscaneo() {
    if (!state.stream) return;
    state.scanning = true;
    state.detector ? bucleBarcodeDetector() : bucleJsQR();
  }

  async function bucleBarcodeDetector() {
    if (!state.scanning || !state.detector) return;
    try {
      if (video.readyState >= 2 && video.videoWidth) {
        const codes = await state.detector.detect(video);
        if (codes && codes.length) onCodigoDetectado(codes[0].rawValue);
      }
    } catch { }
    state.rafId = requestAnimationFrame(bucleBarcodeDetector);
  }

  function bucleJsQR() {
    if (!state.scanning) return;
    const paso = () => {
      if (!state.scanning) return;
      if (video.readyState >= 2 && video.videoWidth) {
        const w = video.videoWidth, h = video.videoHeight;
        const escala = Math.min(1, 640 / w);
        canvas.width = Math.round(w * escala); canvas.height = Math.round(h * escala);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        if (typeof window.jsQR === 'function') {
          const res = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          if (res && res.data) onCodigoDetectado(res.data);
        }
      }
      state.jsqrTimer = setTimeout(paso, CONFIG.jsqrIntervalMs);
    };
    paso();
  }

  function detenerCamara() {
    state.scanning = false;
    clearTimeout(state.jsqrTimer); cancelAnimationFrame(state.rafId);
    if (state.stream) { state.stream.getTracks().forEach(t => t.stop()); state.stream = null; }
    if (video.srcObject) video.srcObject = null;
    state.track = null;
    btnApagar.hidden = true; btnGirar.hidden = true;
    camIdle.hidden = false; camError.hidden = true;
    mostrarEstadoChip('Cámara apagada', false);
    const [t, m] = mensajeEspera();
    pintarResultado('idle', t, m);
  }

  async function girarCamara() {
    if (!state.stream) return;
    state.facingMode = state.facingMode === 'environment' ? 'user' : 'environment';
    detenerCamara(); await iniciarCamara();
  }

  // CARGA DE HORARIOS
  const opcionHorario = (h, deshabilitada = false) =>
    `<option value="${h.idhorario}"${deshabilitada ? ' disabled' : ''}>${escaparHTML(ETIQUETA_DIA[h.dia] ?? h.dia)} ${escaparHTML(hhmm(h.hora_inicio))}-${escaparHTML(hhmm(h.hora_fin))} · ${escaparHTML(h.nombre_materia)} (${escaparHTML(h.aula_nombre)})</option>`;

  async function cargarHorarios() {
    selectHorario.disabled = true;
    selectHorario.innerHTML = '<option value="">Cargando horarios…</option>';
    try {
      const lista = await apiGet('/mis-horarios');
      state.horarios = lista || [];

      if (!state.horarios.length) {
        selectHorario.innerHTML = '<option value="">No tienes horarios asignados</option>';
        toast('Todavía no tienes horarios asignados. Consulta con Dirección.', 'info');
        return;
      }

      const hoy = diaHoyBolivia();
      const deHoy = state.horarios.filter(h => h.dia === hoy).sort((a, b) => aSQL(a.hora_inicio).localeCompare(aSQL(b.hora_inicio)));
      const otras = state.horarios.filter(h => h.dia !== hoy);
      selectHorario.innerHTML = '<option value="">-- Selecciona una materia --</option>' +
        (deHoy.length ? `<optgroup label="Hoy (${ETIQUETA_DIA[hoy]})">${deHoy.map(h => opcionHorario(h)).join('')}</optgroup>` : '') +
        (otras.length ? `<optgroup label="Otros días (no disponibles hoy)">${otras.map(h => opcionHorario(h, true)).join('')}</optgroup>` : '');

      // Selección automática: la única clase de hoy, o la que está en curso
      let auto = deHoy.length === 1 ? deHoy[0] : null;
      if (!auto && deHoy.length) {
        const ahora = horaLaPaz();
        auto = deHoy.find(h => aSQL(h.hora_inicio) <= ahora && ahora < aSQL(h.hora_fin)) || null;
      }
      if (auto) {
        selectHorario.value = String(auto.idhorario);
        state.horarioSeleccionado = Number(auto.idhorario);
        const [t, m] = mensajeEspera();
        pintarResultado('idle', t, m);
        await cargarRoster();
      }
    } catch (err) {
      selectHorario.innerHTML = '<option value="">No se pudieron cargar los horarios</option>';
      toast('No se pudieron cargar tus horarios. Recarga la página.', 'err');
    } finally {
      selectHorario.disabled = false;
    }
  }

  selectHorario.addEventListener('change', async (e) => {
    state.horarioSeleccionado = e.target.value ? Number(e.target.value) : null;
    if (state.horarioSeleccionado) toast('Materia seleccionada', 'ok', 1500);
    const [t, m] = mensajeEspera();
    pintarResultado(state.stream ? 'scanning' : 'idle', t, m);
    await cargarRoster();
  });

  // EVENTOS
  btnActivar.addEventListener('click', iniciarCamara);
  btnReintentar.addEventListener('click', iniciarCamara);
  btnApagar.addEventListener('click', detenerCamara);
  btnGirar.addEventListener('click', girarCamara);
  btnSonido.addEventListener('click', () => {
    state.sonido = !state.sonido;
    btnSonido.setAttribute('aria-pressed', String(state.sonido));
    btnSonido.textContent = state.sonido ? '🔊' : '🔇';
    toast(state.sonido ? 'Sonido activado' : 'Sonido silenciado', 'info', 1500);
  });

  // REGISTRO MANUAL (por botón de la fila o por CI)
  async function registrarManual(est, boton) {
    if (state.procesando) return false;
    if (!state.horarioSeleccionado) { toast('Selecciona una materia primero', 'err'); selectHorario.focus(); return false; }

    state.procesando = true;
    if (boton && typeof setCargando === 'function') setCargando(boton, true, 'Registrando…');
    const hora = fmtHora();
    try {
      const response = await apiPost('/asistencia-estudiantes/manual', {
        estudiante_idestudiante: est.estudiante_idestudiante ?? est.id,
        horario_idhorario: state.horarioSeleccionado,
        motivo: 'Registro manual desde escáner'
      });
      const estadoBackend = response.estado || 'Presente';
      const estadoUi = /tard|retras/i.test(estadoBackend) ? 'tarde' : 'ok';
      const etiquetaEstado = estadoUi === 'tarde' ? 'Retraso' : 'Presente';
      const nombre = response.estudiante_nombre || `${est.nombres} ${est.apellidos}`;

      beep(true); flashBlanco();
      toast(`${etiquetaEstado} · ${nombre}`, 'ok');
      pintarResultado(estadoUi, `Asistencia: ${etiquetaEstado}`, 'Registro manual exitoso', { nombre, curso: response.materia_nombre || '—' });
      marcarEnRoster({ id: est.estudiante_idestudiante ?? est.id }, estadoUi, hora);
      state.registros.push({ codigo: est.ci, nombre, curso: response.materia_nombre || '—', hora, estado: estadoUi, origen: 'manual' });
      pintarRegistros();
      return true;
    } catch (err) {
      beep(false); flashRojo();
      const msg = typeof mensajeDeError === 'function' ? mensajeDeError(err) : 'Error de conexión.';
      pintarResultado('error', 'No se registró la asistencia', msg);
      toast(msg, 'err');
      return false;
    } finally {
      if (boton && typeof setCargando === 'function') setCargando(boton, false);
      state.procesando = false;
    }
  }

  // Botón "Marcar" de cada fila
  rosterLista.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-marcar]');
    if (!b) return;
    const r = state.roster.find(x => String(x.id) === String(b.dataset.marcar));
    if (!r || r.estado) return;
    const msg = `Se registrará la asistencia de ${r.nombre} de forma manual.`;
    let ok = true;
    if (typeof confirmarAccion === 'function') ok = await confirmarAccion(msg, null, { titulo: 'Registro manual', aceptar: 'Registrar' });
    else ok = window.confirm(msg);
    if (!ok) return;
    await registrarManual(r, b);
  });

  // Formulario por CI
  formManual.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ci = manualCodigo.value.trim().toUpperCase();
    if (!ci) { toast('Escribe el CI del estudiante', 'err'); manualCodigo.focus(); return; }
    if (!state.horarioSeleccionado) { toast('Selecciona una materia primero', 'err'); selectHorario.focus(); return; }

    const boton = formManual.querySelector('button[type="submit"]');
    let r = state.roster.find(x => String(x.ci).toUpperCase() === ci);
    if (!r) {
      await cargarRoster();
      r = state.roster.find(x => String(x.ci).toUpperCase() === ci);
    }
    if (!r) {
      beep(false); flashRojo();
      const msg = `No hay ningún estudiante con CI ${ci} inscrito en esta materia.`;
      pintarResultado('error', 'No se registró la asistencia', msg);
      toast(msg, 'err');
      return;
    }
    if (r.estado) { toast(`${r.nombre} ya tiene asistencia registrada`, 'info'); resaltarFila(r.id); return; }

    const ok = await registrarManual(r, boton);
    if (ok) { manualCodigo.value = ''; manualCodigo.blur(); }
  });

  window.addEventListener('pagehide', detenerCamara);
  window.addEventListener('beforeunload', detenerCamara);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.stream) { state.scanning = false; clearTimeout(state.jsqrTimer); cancelAnimationFrame(state.rafId); }
    else if (!document.hidden && state.stream && !state.scanning) { arrancarEscaneo(); }
  });

  (async function iniciar() {
    tickReloj();
    setModo('estudiantes');
    pintarDocente();
    pintarRoster();
    pintarRegistros();
    await cargarHorarios();
  })();
})();