/*
 * Turbine, prototipo visual (solo frontend).
 *
 * Sin servidor y sin módulos: se abre con doble clic en index.html.
 * Las rutas van detrás de «#» y los cambios se guardan en localStorage.
 * Las reglas que se simulan citan su origen (CU, FR, RB) en comentarios.
 */
(function () {
  'use strict';

  var CLAVE = 'turbine-prototipo-v1';
  var S = null;          // estado completo (datos + sesión)
  var V = {};            // estado de la vista actual (pestaña, selección...)
  var rutaActual = '';
  var app = document.getElementById('app');

  /* ===================== Datos y utilidades ===================== */

  function clonar(o) { return JSON.parse(JSON.stringify(o)); }
  function cargar() {
    try { S = JSON.parse(localStorage.getItem(CLAVE)); } catch (e) { S = null; }
    if (!S || !S.clientes) S = clonar(window.DATOS_INICIALES);
  }
  function guardar() { try { localStorage.setItem(CLAVE, JSON.stringify(S)); } catch (e) { /* sin almacenamiento */ } }
  function restablecer() {
    var sesion = S.sesion;
    S = clonar(window.DATOS_INICIALES);
    S.sesion = sesion;
    guardar();
  }

  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var fmtEuro = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
  function euro(n) { return '<span class="cifra">' + fmtEuro.format(n || 0) + '</span>'; }
  function euroTexto(n) { return fmtEuro.format(n || 0); }
  function fecha(iso) {
    if (!iso) return '—';
    var p = iso.slice(0, 10).split('-');
    return p[2] + '/' + p[1] + '/' + p[0] + (iso.length > 10 ? ' ' + iso.slice(11) : '');
  }
  function hoy() { return S.config.hoy; }
  function sumarDias(iso, d) {
    var f = new Date(iso + 'T12:00:00');
    f.setDate(f.getDate() + d);
    return f.toISOString().slice(0, 10);
  }
  function dias(desde, hasta) {
    return Math.round((new Date(hasta + 'T12:00:00') - new Date(desde + 'T12:00:00')) / 86400000);
  }
  function ahora() {
    var d = new Date();
    return hoy() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function nuevoId(p) { return p + Date.now().toString(36) + Math.floor(Math.random() * 1000); }
  function redondear(n) { return Math.round(n * 100) / 100; }

  function yo() { return S.sesion ? S.usuarios.filter(function (u) { return u.id === S.sesion; })[0] : null; }
  function esAdmin() { var u = yo(); return u && u.rol === 'Administrador'; }
  function nombreUsuario(id) { var u = S.usuarios.filter(function (x) { return x.id === id; })[0]; return u ? u.nombre : id; }
  function cliente(id) { return S.clientes.filter(function (c) { return c.id === id; })[0]; }
  function factura(id) { return S.facturas.filter(function (f) { return f.id === id; })[0]; }
  function contacto(id) { return S.contactos.filter(function (c) { return c.id === id; })[0]; }
  function cobro(id) { return S.cobros.filter(function (c) { return c.id === id; })[0]; }

  // UR-02, FR-03, NFR-04: cada usuario solo ve los clientes de su cartera.
  function enCartera(idCliente) { var c = cliente(idCliente); return !!c && c.responsable === S.sesion; }
  function misClientes() { return S.clientes.filter(function (c) { return c.responsable === S.sesion; }); }
  function misFacturas() { return S.facturas.filter(function (f) { return enCartera(f.cliente); }); }

  function importes(f) {
    var base = 0, iva = 0;
    f.lineas.forEach(function (l) {
      var b = (Number(l.cantidad) || 0) * (Number(l.precio) || 0) * (1 - (Number(l.descuento) || 0) / 100);
      base += b;
      iva += b * (Number(l.iva) || 0) / 100;
    });
    base = redondear(base); iva = redondear(iva);
    return { base: base, iva: iva, total: redondear(base + iva) };
  }
  function pendiente(f) { return redondear(importes(f).total - (f.cobrado || 0)); }
  function contactosFacturacion(idCliente) {
    return S.contactos.filter(function (p) { return p.cliente === idCliente && p.activo && p.rol === 'Facturación'; });
  }
  function anadirHistorial(idCliente, texto) { S.historial.unshift({ cliente: idCliente, fecha: hoy(), texto: texto }); }

  /* ===================== Etiquetas de estado ===================== */

  var ESTADOS_FACTURA = {
    BORRADOR: ['Borrador', ''],
    PENDIENTE_APROBACION: ['Pendiente de aprobación', 'aviso'],
    LISTA_PARA_EMITIR: ['Lista para emitir', 'info'],
    EMITIDA: ['Emitida', 'info'],
    VENCIDA: ['Vencida', 'error'],
    PAGADA: ['Pagada', 'ok'],
    ANULADA: ['Anulada', ''],
    RECTIFICADA: ['Rectificada', ''],
    INCOBRABLE: ['Incobrable', 'error']
  };
  var ESTADOS_ENTREGA = {
    ENTREGADA: ['Entregada', 'ok'], PARCIAL: ['Entrega parcial', 'aviso'],
    FALLIDA: ['Entrega fallida', 'error'], PENDIENTE: ['Entrega pendiente', '']
  };
  var ESTADOS_CLIENTE = {
    ACTIVO: ['Activo', 'ok'], BAJA_SOLICITADA: ['Baja solicitada', 'aviso'], INACTIVO: ['Inactivo', '']
  };
  var RESULTADOS_ENVIO = {
    ENTREGADO: ['Entregado', 'ok'], ENVIADO: ['Aviso enviado', 'info'],
    FALLIDO: ['Fallido', 'error'], PENDIENTE: ['Enviando', '']
  };
  function chip(tabla, clave) {
    var e = tabla[clave];
    if (!e) return '';
    return '<span class="estado ' + e[1] + '">' + e[0] + '</span>';
  }

  /* ===================== Iconos ===================== */

  var ICONOS = {
    turbina: '<svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><g transform="translate(16 16)">' +
      [0, 120, 240].map(function (g) { return '<path transform="rotate(' + g + ')" d="M0-2.5C3.4-6 4.6-11.5 1.4-15.2-1.4-12-2.4-6.6 0-2.5Z"/>'; }).join('') +
      '<circle r="2.8"/></g></svg>',
    buscar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    campana: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/></svg>',
    hoy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 11 12 4l8 7v9H4z"/></svg>',
    clientes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/></svg>',
    cobros: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>'
  };

  /* ===================== Avisos y diálogos ===================== */

  function aviso(texto, tipo) {
    var el = document.createElement('div');
    el.className = 'aviso-flotante' + (tipo === 'error' ? ' error' : '');
    el.textContent = texto;
    document.getElementById('avisos').appendChild(el);
    setTimeout(function () { el.remove(); }, 4200);
  }

  var cerrarDialogoActual = null;
  function dialogo(html, alMontar) {
    cerrarDialogo();
    var velo = document.createElement('div');
    velo.className = 'velo';
    velo.innerHTML = '<div class="dialogo" role="dialog" aria-modal="true">' + html + '</div>';
    document.body.appendChild(velo);
    var foco = document.activeElement;
    cerrarDialogoActual = function () { velo.remove(); cerrarDialogoActual = null; if (foco && foco.focus) foco.focus(); };
    velo.addEventListener('click', function (e) {
      if (e.target === velo || e.target.closest('[data-cerrar]')) cerrarDialogo();
    });
    var primero = velo.querySelector('textarea, input, select, button:not([data-cerrar])') || velo.querySelector('button');
    if (primero) primero.focus();
    if (alMontar) alMontar(velo);
    return velo;
  }
  function cerrarDialogo() { if (cerrarDialogoActual) cerrarDialogoActual(); }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrarDialogo(); });

  /* ===================== Cálculo de pendientes (FR-66) ===================== */

  function pendientes() {
    var facs = misFacturas();
    var fallos = facs.filter(function (f) { return f.incidenciaAbierta && (f.estadoEntrega === 'PARCIAL' || f.estadoEntrega === 'FALLIDA'); });
    var cobrosRet = S.cobros.filter(function (m) {
      return m.estado === 'CON_DISCREPANCIA' && m.candidatas.some(function (id) { return enCartera(factura(id).cliente); });
    });
    var aprob = S.aprobaciones.filter(function (a) {
      if (a.estado !== 'PENDIENTE') return false;
      return esAdmin() ? a.solicitante !== S.sesion : a.solicitante === S.sesion;
    });
    var venc = facs.filter(function (f) {
      if (f.estado === 'VENCIDA') return true;
      return f.estado === 'EMITIDA' && dias(hoy(), f.vencimiento) <= 7;
    });
    return { fallos: fallos, cobros: cobrosRet, aprobaciones: aprob, vencimientos: venc };
  }
  function totalPendientes(p) { return p.fallos.length + p.cobros.length + p.aprobaciones.length + p.vencimientos.length; }
  function misNotificaciones(bandeja) {
    return S.notificaciones.filter(function (n) {
      return bandeja === 'ADMINISTRACION' ? n.para === 'ADMINISTRACION' : n.para === S.sesion;
    });
  }
  function notificacionesNuevas() {
    return S.notificaciones.filter(function (n) {
      return n.estado === 'NUEVA' && (n.para === S.sesion || (esAdmin() && n.para === 'ADMINISTRACION'));
    }).length;
  }

  /* ===================== Marco común ===================== */

  function marco(seccion, contenido) {
    var u = yo();
    var p = pendientes();
    var nNotif = notificacionesNuevas();
    var nCobros = p.cobros.length;
    var nAprob = p.aprobaciones.length;
    function opcion(id, href, texto, n) {
      return '<a class="opcion" href="' + href + '"' + (seccion === id ? ' aria-current="page"' : '') + '>' +
        '<span>' + texto + '</span>' + (n ? '<span class="contador">' + n + '</span>' : '') + '</a>';
    }
    function opcionMovil(id, href, texto, icono, n) {
      return '<a href="' + href + '"' + (seccion === id ? ' aria-current="page"' : '') + '>' + ICONOS[icono] +
        '<span>' + texto + (n ? ' (' + n + ')' : '') + '</span></a>';
    }
    return '' +
      '<div class="marco">' +
      '<nav class="menu" aria-label="Menú principal">' +
      '<a class="marca" href="#/hoy">' + ICONOS.turbina + '<b>Turbine</b></a>' +
      opcion('hoy', '#/hoy', 'Trabajo diario', totalPendientes(p)) +
      opcion('clientes', '#/clientes', 'Clientes') +
      opcion('facturas', '#/facturas', 'Facturas') +
      opcion('cobros', '#/cobros', 'Cobros', nCobros) +
      opcion('aprobaciones', '#/aprobaciones', 'Aprobaciones', nAprob) +
      opcion('avisos', '#/avisos', 'Avisos', nNotif) +
      '<div class="pie">' +
      '<div class="quien"><b>' + esc(u.nombre) + '</b><br><span class="tenue">' + esc(u.rol) + '</span></div>' +
      '<button class="boton texto" data-accion="cerrar-sesion">Cerrar sesión</button>' +
      '<button class="boton texto" data-accion="restablecer">Restablecer datos de ejemplo</button>' +
      '<p class="cinta">Prototipo visual con datos ficticios. No hay servidor: los cambios se guardan en este navegador.</p>' +
      '</div></nav>' +
      '<div class="principal">' +
      '<header class="barra">' +
      '<div class="buscador">' + ICONOS.buscar +
      '<label for="buscar" class="saltar">Buscar</label>' +
      '<input id="buscar" type="search" autocomplete="off" placeholder="Buscar clientes o facturas de tu cartera">' +
      '<div id="resultados"></div></div>' +
      '<span class="cartera">Solo ves los clientes de tu cartera</span>' +
      '<a class="boton campana" href="#/avisos" aria-label="Avisos, ' + nNotif + ' nuevos">' + ICONOS.campana +
      (nNotif ? '<span class="contador">' + nNotif + '</span>' : '') + '</a>' +
      '</header>' +
      '<main class="contenido" id="contenido" tabindex="-1">' +
      '<span class="cartera cartera-movil">Solo ves los clientes de tu cartera</span>' +
      contenido + '</main></div>' +
      '<nav class="barra-movil" aria-label="Accesos rápidos">' +
      opcionMovil('hoy', '#/hoy', 'Hoy', 'hoy', totalPendientes(p)) +
      opcionMovil('clientes', '#/clientes', 'Clientes', 'clientes') +
      opcionMovil('cobros', '#/cobros', 'Cobros', 'cobros', nCobros) +
      opcionMovil('avisos', '#/avisos', 'Avisos', 'campana', nNotif) +
      '</nav></div>';
  }

  function denegado(texto, volver) {
    // CU-12 FE-1, CU-29 FE-1: acceso denegado y registrado.
    return '<div class="nota error"><div><p><b>No tienes acceso a ' + texto + '.</b></p>' +
      '<p>Solo puedes abrir clientes y facturas de tu cartera. El intento ha quedado registrado.</p>' +
      '<a class="boton" href="' + volver + '">Volver</a></div></div>';
  }

  /* ===================== UI-01 Inicio de sesión ===================== */

  function vistaLogin() {
    var rec = V.recuperar;
    var lado = '<section class="acceso-lado">' +
      '<a class="marca" href="#/login">' + ICONOS.turbina + '<b>Turbine</b></a>' +
      '<div><h1>Facturas y cobros de TurbineH, al día.</h1>' +
      '<p>Cada mañana ves qué hay que atender: entregas que fallaron, cobros sin asociar, aprobaciones y vencimientos.</p></div>' +
      '<p class="peque">Herramienta interna del personal de TurbineH.</p>' +
      '<svg class="aspas" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><g transform="translate(16 16)">' +
      [0, 120, 240].map(function (g) { return '<path transform="rotate(' + g + ')" d="M0-2.5C3.4-6 4.6-11.5 1.4-15.2-1.4-12-2.4-6.6 0-2.5Z"/>'; }).join('') +
      '<circle r="2.8"/></g></svg></section>';

    var form;
    if (!rec) {
      form = '<form id="form-login" novalidate>' +
        '<h2>Iniciar sesión</h2>' +
        (V.caducada ? '<div class="nota info"><p>Tu sesión se ha cerrado por inactividad. Vuelve a entrar.</p></div>' : '') +
        '<div id="error-login"></div>' +
        '<div class="campo"><label for="email">Correo corporativo</label>' +
        '<input id="email" type="email" autocomplete="username" placeholder="nombre@turbineh.com"></div>' +
        '<div class="campo"><label for="clave">Contraseña</label>' +
        '<input id="clave" type="password" autocomplete="current-password"></div>' +
        '<button class="boton principal-b" type="submit" style="width:100%">Iniciar sesión</button>' +
        '<p style="margin-top:12px"><button class="boton texto" type="button" data-accion="ver-recuperar">¿Has olvidado tu contraseña?</button></p>' +
        '<div class="demo"><b>Entrar con un usuario de prueba</b>' +
        S.usuarios.map(function (u) {
          return '<button class="boton" type="button" data-accion="entrar-demo" data-id="' + u.id + '"><span>' + esc(u.nombre) + '</span><span class="tenue">' + u.rol + '</span></button>';
        }).join('') +
        '<p class="cinta">En el prototipo vale cualquier contraseña.</p></div>' +
        '</form>';
    } else {
      form = '<form id="form-recuperar" class="caja" novalidate>' +
        '<h2>Recuperar contraseña</h2>' +
        '<div id="estado-recuperar"></div>' +
        '<p class="suave">Escribe tu correo corporativo y te enviaremos un enlace temporal para crear una contraseña nueva.</p>' +
        '<div class="campo"><label for="email-rec">Correo corporativo</label>' +
        '<input id="email-rec" type="email" placeholder="nombre@turbineh.com"></div>' +
        '<button class="boton principal-b" type="submit" style="width:100%">Enviar enlace</button>' +
        '<p style="margin-top:12px"><button class="boton texto" type="button" data-accion="ver-login">Volver a iniciar sesión</button></p>' +
        '</form>';
    }
    app.innerHTML = '<div class="acceso">' + lado + '<section class="acceso-form">' + form + '</section></div>';
  }

  function intentarEntrar(email, clave) {
    var caja = document.getElementById('error-login');
    var campo = document.getElementById('email');
    email = (email || '').trim().toLowerCase();
    // CU-01 FE-1: solo cuentas del dominio corporativo (FR-01).
    if (!/@turbineh\.com$/.test(email)) {
      campo.setAttribute('aria-invalid', 'true');
      caja.innerHTML = '<div class="nota error"><p>Solo se admiten cuentas corporativas @turbineh.com.</p></div>';
      return;
    }
    var u = S.usuarios.filter(function (x) { return x.email === email; })[0];
    // CU-01 FE-2: mensaje genérico, sin decir qué dato falla.
    if (!u || !clave) {
      campo.removeAttribute('aria-invalid');
      caja.innerHTML = '<div class="nota error"><p>Correo o contraseña incorrectos.</p></div>';
      return;
    }
    S.sesion = u.id;
    guardar();
    location.hash = '#/hoy';
  }

  /* ===================== UI-02 Trabajo diario ===================== */

  function vistaHoy() {
    var p = pendientes();
    var n = totalPendientes(p);
    var fechaLarga = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      .format(new Date(hoy() + 'T12:00:00'));
    var titular = n === 0 ? 'No tienes nada pendiente hoy.'
      : (n === 1 ? 'Tienes una cosa que atender hoy.' : 'Tienes ' + n + ' cosas que atender hoy.');

    function grupo(titulo, lista, clase, fila, vacio) {
      return '<section class="grupo ' + (lista.length ? clase : '') + '">' +
        '<header><h2>' + titulo + '</h2><span class="num-grupo">' + lista.length + '</span></header>' +
        (lista.length ? '<ul>' + lista.map(fila).join('') + '</ul>' : '<p class="vacio">' + vacio + '</p>') +
        '</section>';
    }
    var html = '<div class="saludo"><div class="fecha">' + fechaLarga + '</div><h1>' + titular + '</h1></div>';
    if (n === 0) {
      // CU-38 FE-1
      html += '<div class="nota ok"><p>Todo lo de tu cartera está al día. Los avisos nuevos aparecerán aquí.</p></div>';
    }
    html += '<div class="grupos">' +
      grupo('Fallos de entrega', p.fallos, 'urgente', function (f) {
        var c = cliente(f.cliente);
        return '<li><div class="que"><b>' + esc(f.numero) + '</b>' + esc(c.nombre) + '<br>' + chip(ESTADOS_ENTREGA, f.estadoEntrega) + '</div>' +
          '<a class="boton chico" href="#/facturas/' + f.id + '">Resolver</a></li>';
      }, 'No tienes nada pendiente en este grupo.') +
      grupo('Cobros por conciliar', p.cobros, 'atento', function (m) {
        return '<li><div class="que"><b>' + euro(m.importe) + '</b>' + esc(m.ordenante) + '<br><span class="tenue">' + esc(m.motivo) + '</span></div>' +
          '<a class="boton chico" href="#/cobros/' + m.id + '">Conciliar</a></li>';
      }, 'No tienes nada pendiente en este grupo.') +
      grupo(esAdmin() ? 'Aprobaciones por resolver' : 'Tus solicitudes de aprobación', p.aprobaciones, 'atento', function (a) {
        var f = factura(a.factura);
        var c = cliente(f.cliente);
        var botones = esAdmin()
          // CU-38 FA-1 y CU-27: el administrador aprueba también desde aquí (y desde el móvil).
          ? '<div style="display:flex;gap:6px"><button class="boton chico principal-b" data-accion="aprobar" data-id="' + a.id + '">Aprobar</button>' +
            '<button class="boton chico" data-accion="rechazar" data-id="' + a.id + '">Rechazar</button></div>'
          : '<a class="boton chico" href="#/aprobaciones">Ver</a>';
        return '<li><div class="que"><b>' + esc(a.tipo) + '</b>' + esc(c.nombre) + ', ' + euro(importes(f).total) + '</div>' + botones + '</li>';
      }, 'No tienes nada pendiente en este grupo.') +
      grupo('Vencimientos e impagos', p.vencimientos, 'atento', function (f) {
        var c = cliente(f.cliente);
        var d = dias(hoy(), f.vencimiento);
        var cuando = f.estado === 'VENCIDA' ? 'Vencida hace ' + (-d) + ' días' : (d === 0 ? 'Vence hoy' : 'Vence en ' + d + ' días');
        return '<li><div class="que"><b>' + esc(f.numero) + '</b>' + esc(c.nombre) + ', ' + euro(pendiente(f)) + '<br><span class="tenue">' + cuando + '</span></div>' +
          '<a class="boton chico" href="#/facturas/' + f.id + '">Ver factura</a></li>';
      }, 'No tienes nada pendiente en este grupo.') +
      '</div>';
    return marco('hoy', html);
  }

  /* ===================== Bandeja de avisos (CU-39) ===================== */

  function vistaAvisos() {
    var pest = V.pestana || 'MIAS';
    if (pest === 'ADMINISTRACION' && !esAdmin()) pest = 'MIAS';
    var lista = misNotificaciones(pest === 'ADMINISTRACION' ? 'ADMINISTRACION' : 'MIAS');
    var html = '<div class="cabecera"><div><h1>Avisos</h1><p class="suave">Los avisos informativos se cierran al leerlos. Las alertas necesitan que las atiendas.</p></div></div>' +
      '<div class="pestanas" role="tablist">' +
      '<button role="tab" aria-selected="' + (pest === 'MIAS') + '" data-accion="pestana" data-valor="MIAS">Míos</button>' +
      (esAdmin() ? '<button role="tab" aria-selected="' + (pest === 'ADMINISTRACION') + '" data-accion="pestana" data-valor="ADMINISTRACION">Administración</button>' : '') +
      '<button role="tab" aria-selected="' + (pest === 'PREF') + '" data-accion="pestana" data-valor="PREF">Preferencias</button>' +
      '</div>';
    if (pest === 'PREF') {
      var modo = S.preferencias || 'TIEMPO_REAL';
      html += '<div class="panel"><h2>Cómo quieres recibir los avisos</h2>' +
        '<label class="casilla"><input type="radio" name="pref" value="TIEMPO_REAL"' + (modo === 'TIEMPO_REAL' ? ' checked' : '') + '> En el momento en que ocurren</label>' +
        '<label class="casilla"><input type="radio" name="pref" value="RESUMEN"' + (modo === 'RESUMEN' ? ' checked' : '') + '> En un resumen diario</label>' +
        '<p style="margin-top:14px"><button class="boton principal-b" data-accion="guardar-pref">Guardar preferencias</button></p></div>';
      return marco('avisos', html);
    }
    if (pest === 'ADMINISTRACION') {
      html += '<div class="nota info"><p>Aquí llegan las alertas que afectan a varias carteras o que no tienen un responsable único. Solo las ven los administradores.</p></div>';
    }
    if (!lista.length) {
      html += '<div class="panel"><p class="tenue">No hay avisos en esta bandeja.</p></div>';
      return marco('avisos', html);
    }
    html += '<div class="panel bandeja"><ul>' + lista.map(function (n) {
      var cerrada = n.estado !== 'NUEVA';
      var etiqueta = n.tipo === 'ALERTA' ? '<span class="estado aviso">Alerta</span>' : '<span class="estado">Informativo</span>';
      var estado = n.estado === 'LEIDA' ? 'Leída' : (n.estado === 'ATENDIDA' ? 'Atendida' : '');
      var botones = '<a class="boton chico" href="' + n.enlace + '">' + esc(n.textoEnlace) + '</a>';
      if (!cerrada) {
        botones += '<button class="boton chico" data-accion="leer" data-id="' + n.id + '">Marcar como leída</button>';
        if (n.tipo === 'ALERTA') botones += '<button class="boton chico principal-b" data-accion="atender" data-id="' + n.id + '">Atendida</button>';
      }
      return '<li class="' + (cerrada ? 'leida' : '') + '"><div>' + etiqueta + ' <span class="tenue peque">' + fecha(n.fecha) + (estado ? ', ' + estado.toLowerCase() : '') + '</span>' +
        '<h3 style="margin-top:6px">' + esc(n.titulo) + '</h3><p class="suave peque" style="margin:2px 0 0">' + esc(n.detalle) + '</p></div>' +
        '<div class="botones">' + botones + '</div></li>';
    }).join('') + '</ul></div>';
    return marco('avisos', html);
  }

  /* ===================== UI-03 Cartera de clientes ===================== */

  function vistaClientes() {
    var filtro = (V.filtro || '').toLowerCase();
    var lista = misClientes().filter(function (c) {
      return !filtro || c.nombre.toLowerCase().indexOf(filtro) >= 0 || c.cif.toLowerCase().indexOf(filtro) >= 0;
    });
    var html = '<div class="cabecera"><div><h1>Clientes</h1><p class="suave">' + misClientes().length + ' clientes en tu cartera.</p></div></div>' +
      '<div class="panel"><div class="campo" style="max-width:360px"><label for="filtro">Filtrar por nombre o CIF</label>' +
      '<input id="filtro" type="search" value="' + esc(V.filtro || '') + '" data-entrada="filtro"></div>' +
      '<div class="envuelve"><table class="tabla"><thead><tr><th>Cliente</th><th>CIF</th><th>Estado</th><th>Etiquetas</th><th class="num">Pendiente de cobro</th></tr></thead><tbody>' +
      (lista.length ? lista.map(function (c) {
        var saldo = S.facturas.filter(function (f) { return f.cliente === c.id && (f.estado === 'EMITIDA' || f.estado === 'VENCIDA'); })
          .reduce(function (a, f) { return a + pendiente(f); }, 0);
        return '<tr class="clic" data-ir="#/clientes/' + c.id + '"><td><a href="#/clientes/' + c.id + '"><b>' + esc(c.nombre) + '</b></a><br><span class="tenue peque">' + esc(c.sector) + '</span></td>' +
          '<td class="cifra">' + esc(c.cif) + '</td><td>' + chip(ESTADOS_CLIENTE, c.estado) + '</td>' +
          '<td>' + c.etiquetas.map(function (e) { return '<span class="etiqueta">' + esc(e) + '</span>'; }).join(' ') + '</td>' +
          '<td class="num">' + euro(saldo) + '</td></tr>';
      }).join('') : '<tr><td colspan="5" class="tenue">Ningún cliente de tu cartera coincide con «' + esc(V.filtro) + '».</td></tr>') +
      '</tbody></table></div></div>';
    return marco('clientes', html);
  }

  /* ===================== UI-04 Ficha del cliente ===================== */

  function vistaFicha(id) {
    var c = cliente(id);
    if (!c) return marco('clientes', '<div class="nota error"><p>Este cliente no existe.</p></div>');
    if (!enCartera(id)) return marco('clientes', denegado('este cliente', '#/clientes'));
    var pest = V.pestana || 'DATOS';
    var facs = S.facturas.filter(function (f) { return f.cliente === id; });
    var saldo = facs.filter(function (f) { return f.estado === 'EMITIDA' || f.estado === 'VENCIDA'; })
      .reduce(function (a, f) { return a + pendiente(f); }, 0);

    var acciones = '<a class="boton principal-b" href="#/facturas/nueva/' + id + '">Nueva factura puntual</a>' +
      (c.estado === 'ACTIVO' ? '<a class="boton" href="#/clientes/' + id + '/baja">Registrar baja</a>' : '') +
      (esAdmin() ? '<a class="boton" href="#/clientes/' + id + '/anonimizar">Anonimizar datos personales</a>' : '');

    var html = '<a class="miga" href="#/clientes">Clientes</a>' +
      '<div class="cabecera"><div><h1>' + esc(c.nombre) + '</h1>' +
      '<p style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">' + chip(ESTADOS_CLIENTE, c.estado) +
      c.etiquetas.map(function (e) { return '<span class="etiqueta">' + esc(e) + '</span>'; }).join('') +
      '<span class="suave peque">Pendiente de cobro: <b>' + euro(saldo) + '</b></span></p></div>' +
      '<div class="acciones">' + acciones + '</div></div>';

    if (c.estado === 'BAJA_SOLICITADA') {
      html += '<div class="nota aviso"><p>Baja solicitada. No se generan mensualidades nuevas, pero las facturas pendientes siguen en recobro (RB-18).</p></div>';
    }

    var tabs = [['DATOS', 'Datos'], ['CONTACTOS', 'Contactos'], ['SUSCRIPCION', 'Suscripción'], ['FACTURAS', 'Facturas'], ['HISTORIAL', 'Historial']];
    var cuerpo = '<div class="pestanas" role="tablist">' + tabs.map(function (t) {
      return '<button role="tab" aria-selected="' + (pest === t[0]) + '" data-accion="pestana" data-valor="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div>';

    if (pest === 'DATOS') {
      if (V.editando) {
        cuerpo += '<form id="form-ficha" novalidate>' +
          campoTexto('f-sector', 'Sector', c.sector) +
          campoTexto('f-razon', 'Razón social', c.fiscal.razonSocial) +
          campoTexto('f-direccion', 'Dirección fiscal', c.fiscal.direccion, 'Necesaria para emitir facturas.') +
          '<div style="display:flex;gap:8px"><button class="boton principal-b" type="submit">Guardar cambios</button>' +
          '<button class="boton" type="button" data-accion="cancelar-edicion">Cancelar</button></div></form>';
      } else {
        cuerpo += '<dl class="datos">' +
          '<dt>CIF</dt><dd class="cifra">' + esc(c.cif) + '</dd>' +
          '<dt>Sector</dt><dd>' + esc(c.sector) + '</dd>' +
          '<dt>Razón social</dt><dd>' + esc(c.fiscal.razonSocial) + '</dd>' +
          '<dt>Dirección fiscal</dt><dd>' + (c.fiscal.direccion ? esc(c.fiscal.direccion) : '<span class="estado error">Falta</span>') + '</dd>' +
          '<dt>País y divisa</dt><dd>' + esc(c.fiscal.pais) + ', ' + esc(c.fiscal.divisa) + '</dd>' +
          '<dt>Responsable</dt><dd>' + esc(nombreUsuario(c.responsable)) + '</dd></dl>' +
          '<p style="margin-top:16px"><button class="boton" data-accion="editar-ficha">Editar ficha</button></p>';
      }
    } else if (pest === 'CONTACTOS') {
      var cs = S.contactos.filter(function (p) { return p.cliente === id; });
      cuerpo += '<div class="envuelve"><table class="tabla"><thead><tr><th>Nombre</th><th>Rol</th><th>Correo y teléfono</th><th>Aviso por WhatsApp</th><th>Estado</th><th></th></tr></thead><tbody>' +
        cs.map(function (p) {
          return '<tr><td><b>' + esc(p.nombre) + '</b></td><td>' + esc(p.rol) + '</td>' +
            '<td>' + esc(p.email) + '<br><span class="tenue">' + esc(p.telefono) + '</span></td>' +
            '<td>' + (p.anonimizado ? '—' : (p.consentimientoWhatsapp ? 'Consentido' : 'Sin consentimiento')) + '</td>' +
            '<td>' + (p.anonimizado ? '<span class="estado">Anonimizado</span>' : (p.activo ? '<span class="estado ok">Activo</span>' : '<span class="estado">Inactivo</span>')) + '</td>' +
            '<td class="num">' + (p.activo ? '<button class="boton chico" data-accion="editar-contacto" data-id="' + p.id + '">Editar</button> ' +
              '<button class="boton chico" data-accion="desactivar-contacto" data-id="' + p.id + '">Desactivar</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<p style="margin-top:14px"><button class="boton" data-accion="anadir-contacto">Añadir contacto</button></p>';
    } else if (pest === 'SUSCRIPCION') {
      var s = c.suscripcion;
      cuerpo += '<dl class="datos"><dt>Plan</dt><dd>' + esc(s.plan) + '</dd><dt>Cuota mensual</dt><dd>' + euro(s.cuota) + ' más IVA</dd>' +
        '<dt>Estado</dt><dd>' + (s.estado === 'ACTIVA' ? '<span class="estado ok">Activa</span>' : '<span class="estado aviso">Pausada</span>') + '</dd>' +
        '<dt>Desde</dt><dd>' + fecha(s.desde) + '</dd></dl>' +
        '<p class="tenue peque" style="margin-top:14px">El alta, el prorrateo y la pausa de la suscripción (UI-06) no forman parte de este prototipo.</p>';
    } else if (pest === 'FACTURAS') {
      cuerpo += tablaFacturas(facs, false);
    } else {
      var hs = S.historial.filter(function (h) { return h.cliente === id; });
      cuerpo += hs.length ? '<table class="tabla"><tbody>' + hs.map(function (h) {
        return '<tr><td class="tenue cifra" style="width:110px">' + fecha(h.fecha) + '</td><td>' + esc(h.texto) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="tenue">Todavía no hay cambios registrados.</p>';
    }

    var coms = S.comentarios.filter(function (k) { return k.cliente === id; });
    var lateral = '<section class="panel"><h2>Comentarios internos</h2>' +
      '<p class="tenue peque">Nunca se envían al cliente.</p>' +
      (coms.length ? coms.map(function (k) {
        return '<div style="padding:10px 0;border-bottom:1px solid var(--linea-suave)"><b class="peque">' + esc(nombreUsuario(k.autor)) + '</b> <span class="tenue peque">' + fecha(k.fecha) + '</span>' +
          (k.adjunto ? '<br><span class="etiqueta">' + esc(k.adjunto) + '</span>' : '') +
          '<p class="peque" style="margin:4px 0 0">' + esc(k.texto) + '</p></div>';
      }).join('') : '<p class="tenue peque">Sin comentarios.</p>') +
      '<form id="form-comentario" style="margin-top:14px" novalidate>' +
      '<label for="comentario">Nuevo comentario</label><textarea id="comentario"></textarea>' +
      '<div class="campo" style="margin-top:10px"><label for="adjunto">Adjuntar archivo</label><input id="adjunto" type="file">' +
      '<div class="ayuda">PDF, PNG o JPG.</div><div id="fallo-adjunto"></div></div>' +
      '<button class="boton principal-b" type="submit">Publicar comentario</button></form></section>';

    html += '<div class="rejilla dos"><section class="panel">' + cuerpo + '</section><div>' + lateral + '</div></div>';
    return marco('clientes', html);
  }

  function campoTexto(id, etiqueta, valor, ayuda) {
    return '<div class="campo"><label for="' + id + '">' + etiqueta + '</label>' +
      '<input id="' + id + '" value="' + esc(valor) + '" style="width:100%">' +
      (ayuda ? '<div class="ayuda">' + ayuda + '</div>' : '') + '<div class="fallo" id="' + id + '-fallo"></div></div>';
  }

  function tablaFacturas(facs, conCliente) {
    if (!facs.length) return '<p class="tenue">No hay facturas.</p>';
    return '<div class="envuelve"><table class="tabla"><thead><tr><th>Número</th>' + (conCliente ? '<th>Cliente</th>' : '') +
      '<th>Estado</th><th>Entrega</th><th>Vencimiento</th><th class="num">Total</th><th class="num">Pendiente</th></tr></thead><tbody>' +
      facs.map(function (f) {
        return '<tr class="clic" data-ir="#/facturas/' + f.id + '"><td><a href="#/facturas/' + f.id + '"><b>' + (f.numero ? esc(f.numero) : 'Sin número') + '</b></a></td>' +
          (conCliente ? '<td>' + esc(cliente(f.cliente).nombre) + '</td>' : '') +
          '<td>' + chip(ESTADOS_FACTURA, f.estado) + '</td><td>' + (f.estadoEntrega ? chip(ESTADOS_ENTREGA, f.estadoEntrega) : '<span class="tenue">—</span>') + '</td>' +
          '<td class="cifra">' + fecha(f.vencimiento) + '</td><td class="num">' + euro(importes(f).total) + '</td>' +
          '<td class="num">' + (f.numero ? euro(pendiente(f)) : '<span class="tenue">—</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  /* ===================== UI-07 Baja y anonimización ===================== */

  function vistaBaja(id, foco) {
    var c = cliente(id);
    if (!c) return marco('clientes', '<div class="nota error"><p>Este cliente no existe.</p></div>');
    if (!enCartera(id)) return marco('clientes', denegado('este cliente', '#/clientes'));
    var abiertas = S.facturas.filter(function (f) { return f.cliente === id && (f.estado === 'EMITIDA' || f.estado === 'VENCIDA'); });
    var html = '<a class="miga" href="#/clientes/' + id + '">' + esc(c.nombre) + '</a>' +
      '<div class="cabecera"><div><h1>' + (foco === 'anonimizar' ? 'Anonimizar datos personales' : 'Registrar baja') + '</h1>' +
      '<p class="suave">La baja y la anonimización son trámites distintos. Ninguno de los dos borra facturas ni importes.</p></div></div>';

    var baja;
    if (c.estado !== 'ACTIVO') {
      baja = '<section class="panel"><h2>Baja del cliente</h2><div class="nota aviso"><p>Este cliente ya tiene la baja solicitada.</p></div></section>';
    } else {
      var finMes = hoy().slice(0, 8) + '31';
      baja = '<section class="panel"><h2>Baja del cliente</h2>' +
        '<form id="form-baja" novalidate>' +
        '<div class="campo"><label for="b-fecha">Fecha efectiva</label><input id="b-fecha" type="date" value="' + finMes + '"></div>' +
        '<div class="campo"><label for="b-motivo">Motivo</label><select id="b-motivo" style="width:100%"><option value="">Elige un motivo</option>' +
        '<option>Cierre de la empresa</option><option>Cambio de proveedor</option><option>Fin del proyecto</option><option>Otro</option></select><div class="fallo" id="b-motivo-fallo"></div></div>' +
        '<h3 style="margin:18px 0 8px">Qué pasará</h3>' +
        '<ul class="peque suave"><li>Desde la fecha efectiva no se generan mensualidades nuevas.</li>' +
        '<li>El cliente pasará a inactivo cuando se cumpla la fecha y estén saldadas sus facturas.</li></ul>' +
        (abiertas.length ? '<div class="nota aviso"><div><p><b>Estas facturas siguen en recobro:</b></p>' +
          abiertas.map(function (f) { return '<p>' + esc(f.numero) + ', vence el ' + fecha(f.vencimiento) + ': ' + euro(pendiente(f)) + '</p>'; }).join('') + '</div></div>'
          : '<p class="peque">No tiene facturas pendientes de cobro.</p>') +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="boton principal-b" type="submit">Confirmar baja</button>' +
        '<a class="boton" href="#/clientes/' + id + '">Cancelar</a></div></form></section>';
    }

    var anon;
    if (!esAdmin()) {
      anon = '<section class="panel"><h2>Anonimizar datos personales</h2><p class="tenue">Solo un administrador puede anonimizar los datos personales de un contacto.</p></section>';
    } else {
      var cs = S.contactos.filter(function (p) { return p.cliente === id && !p.anonimizado; });
      var elegido = contacto(V.anonContacto) || cs[0];
      var unicoFact = elegido && elegido.rol === 'Facturación' && contactosFacturacion(id).length === 1 && c.estado === 'ACTIVO';
      var listo = V.anonArchivo && V.anonConfirma && elegido;
      anon = '<section class="panel"><h2>Anonimizar datos personales</h2>' +
        (cs.length ? '<div class="campo"><label for="a-contacto">Contacto afectado</label><select id="a-contacto" data-entrada="anon-contacto" style="width:100%">' +
          cs.map(function (p) { return '<option value="' + p.id + '"' + (elegido && p.id === elegido.id ? ' selected' : '') + '>' + esc(p.nombre) + ' (' + esc(p.rol) + ')</option>'; }).join('') + '</select></div>' +
          '<fieldset class="campo" style="border:0;padding:0;margin:0 0 14px"><legend style="font-weight:700;font-size:var(--t-s);margin-bottom:4px">Alcance</legend>' +
          '<label class="casilla"><input type="radio" name="alcance" value="CLIENTE"' + (V.anonAlcance !== 'PERSONA' ? ' checked' : '') + ' data-entrada="anon-alcance"> Solo su vínculo con esta empresa</label>' +
          '<label class="casilla"><input type="radio" name="alcance" value="PERSONA"' + (V.anonAlcance === 'PERSONA' ? ' checked' : '') + ' data-entrada="anon-alcance"> La persona en todas sus empresas (se avisa antes a sus responsables)</label></fieldset>' +
          '<div class="campo"><label for="a-solicitud">Solicitud documentada</label><input id="a-solicitud" type="file" data-entrada="anon-archivo">' +
          '<div class="ayuda">' + (V.anonArchivo ? 'Adjunta: ' + esc(V.anonArchivo) : 'Sin la solicitud no se puede anonimizar.') + '</div></div>' +
          '<div class="rejilla mitades peque" style="margin-bottom:14px"><div><b>Se anonimizará</b><ul class="suave"><li>Nombre</li><li>Correo y teléfono</li><li>Destinatario en los envíos</li></ul></div>' +
          '<div><b>Se conserva</b><ul class="suave"><li>Facturas y su PDF</li><li>Importes</li><li>Datos fiscales de emisión</li><li>Auditoría</li></ul></div></div>' +
          (abiertas.length ? '<div class="nota aviso"><p>Hay facturas sin cobrar. El seguimiento de cobro seguirá con los datos mínimos necesarios.</p></div>' : '') +
          (unicoFact ? '<div class="nota aviso"><p>Es el único contacto de facturación de un cliente activo. Añade otro antes para no dejar al cliente sin destinatario.</p></div>' : '') +
          '<label class="casilla" style="margin-bottom:14px"><input type="checkbox" data-entrada="anon-confirma"' + (V.anonConfirma ? ' checked' : '') + '> Entiendo que la anonimización es irreversible</label>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="boton peligro" data-accion="anonimizar" data-id="' + id + '"' + (listo ? '' : ' disabled') + '>Anonimizar</button>' +
          '<a class="boton" href="#/clientes/' + id + '">Cancelar</a></div>'
          : '<p class="tenue">No quedan contactos con datos personales.</p>') + '</section>';
    }
    html += '<div class="rejilla mitades">' + (foco === 'anonimizar' ? anon + baja : baja + anon) + '</div>';
    return marco('clientes', html);
  }

  /* ===================== Recorrido de estados (PD-01) ===================== */

  function recorrido(f) {
    var pasos = [['BORRADOR', 'Borrador'], ['LISTA_PARA_EMITIR', 'Lista para emitir'], ['EMITIDA', 'Emitida'], ['PAGADA', 'Pagada']];
    var requiereAprob = f.estado === 'PENDIENTE_APROBACION' || S.aprobaciones.some(function (a) { return a.factura === f.id; });
    if (requiereAprob) pasos.splice(1, 0, ['PENDIENTE_APROBACION', 'Pendiente de aprobación']);
    if (f.estado === 'VENCIDA') pasos.splice(pasos.length - 1, 0, ['VENCIDA', 'Vencida']);
    var orden = pasos.map(function (p) { return p[0]; });
    var actual = orden.indexOf(f.estado);
    var cuando = { EMITIDA: f.fechaEmision ? fecha(f.fechaEmision) : '', VENCIDA: f.vencimiento ? 'desde el ' + fecha(f.vencimiento) : '' };
    var lis = pasos.map(function (p, i) {
      var cls = i < actual ? 'hecho' : (i === actual ? 'actual' : '');
      if (p[0] === 'VENCIDA') cls += ' desvio';
      return '<li class="' + cls + '"' + (i === actual ? ' aria-current="step"' : '') + '>' + p[1] +
        (cuando[p[0]] && i <= actual ? '<span class="cuando">' + cuando[p[0]] + '</span>' : '') + '</li>';
    }).join('');
    var pie = {
      BORRADOR: 'Se puede editar. No tiene número: se asigna al emitir (RB-14).',
      PENDIENTE_APROBACION: 'Esperando a un administrador. No consume número.',
      LISTA_PARA_EMITIR: 'Aprobada. Ya no se cambian sus líneas; falta emitirla.',
      EMITIDA: 'Emitida: ya no se edita (RB-15). Una corrección se hace con una rectificativa.',
      VENCIDA: 'Ha pasado el vencimiento sin cobro completo.',
      PAGADA: 'Cobro verificado y conciliado. No admite más cambios.'
    }[f.estado] || '';
    return '<section class="panel" aria-label="Recorrido de la factura"><ol class="recorrido">' + lis + '</ol>' +
      '<p class="recorrido-pie">' + pie + '</p></section>';
  }

  /* ===================== Listado de facturas ===================== */

  function vistaFacturas() {
    var filtro = V.filtroEstado || 'TODAS';
    var facs = misFacturas().filter(function (f) { return filtro === 'TODAS' || f.estado === filtro; });
    var opciones = ['TODAS', 'BORRADOR', 'PENDIENTE_APROBACION', 'LISTA_PARA_EMITIR', 'EMITIDA', 'VENCIDA', 'PAGADA'];
    var html = '<div class="cabecera"><div><h1>Facturas</h1><p class="suave">Facturas de los clientes de tu cartera.</p></div>' +
      '<form id="form-nueva" class="acciones" novalidate><label for="nueva-cliente" class="saltar">Cliente</label>' +
      '<select id="nueva-cliente">' + misClientes().map(function (c) { return '<option value="' + c.id + '">' + esc(c.nombre) + '</option>'; }).join('') + '</select>' +
      '<button class="boton principal-b" type="submit">Nueva factura puntual</button></form></div>' +
      '<div class="panel"><div class="campo" style="max-width:280px"><label for="f-estado">Estado</label><select id="f-estado" data-entrada="filtro-estado" style="width:100%">' +
      opciones.map(function (o) { return '<option value="' + o + '"' + (o === filtro ? ' selected' : '') + '>' + (o === 'TODAS' ? 'Todos los estados' : ESTADOS_FACTURA[o][0]) + '</option>'; }).join('') +
      '</select></div>' + tablaFacturas(facs, true) + '</div>';
    return marco('facturas', html);
  }

  /* ===================== UI-08 Nueva factura ===================== */

  function comprobaciones(f) {
    var c = cliente(f.cliente);
    var imp = importes(f);
    var res = [];
    var lineasMal = f.lineas.some(function (l) { return !String(l.concepto).trim() || !(Number(l.cantidad) > 0) || !(Number(l.precio) >= 0); });
    // CU-21 FE-1: un dato fiscal que falta bloquea la emisión.
    res.push(c.fiscal.direccion
      ? { tipo: 'bien', texto: 'Datos fiscales completos' }
      : { tipo: 'mal', texto: 'Faltan datos fiscales del cliente: dirección fiscal.', enlace: '#/clientes/' + c.id, textoEnlace: 'Ir a datos fiscales' });
    res.push(contactosFacturacion(c.id).length
      ? { tipo: 'bien', texto: 'Tiene contacto de facturación activo' }
      : { tipo: 'mal', texto: 'El cliente no tiene ningún contacto de facturación activo.', enlace: '#/clientes/' + c.id, textoEnlace: 'Ir a contactos' });
    res.push(!f.lineas.length || lineasMal
      ? { tipo: 'mal', texto: 'Revisa las líneas marcadas: cada una necesita concepto, cantidad mayor que cero y precio.' }
      : { tipo: 'bien', texto: 'Líneas, impuesto y divisa correctos' });
    // CU-21 FA-1: aviso que no bloquea si el importe se aparta del patrón habitual.
    var desv = c.importeHabitual ? Math.abs(imp.total - c.importeHabitual) / c.importeHabitual : 0;
    if (desv > S.config.desviacionAviso) {
      res.push({ tipo: 'ojo', texto: 'El total (' + euroTexto(imp.total) + ') se aparta mucho de lo habitual en este cliente (' + euroTexto(c.importeHabitual) + ').', confirmar: true });
    }
    return res;
  }
  function requiereAprobacion(f) {
    // FR-49: por encima del umbral configurado hace falta aprobación (CU-26).
    return f.estado === 'BORRADOR' && importes(f).total > S.config.umbralAprobacion;
  }

  function vistaEditor(f) {
    var c = cliente(f.cliente);
    var bloqueada = f.estado !== 'BORRADOR';
    var html = '<a class="miga" href="#/clientes/' + c.id + '">' + esc(c.nombre) + '</a>' +
      '<div class="cabecera"><div><h1>' + (bloqueada ? 'Emitir factura aprobada' : 'Nueva factura puntual') + '</h1>' +
      '<p class="suave" id="autoguardado">' + (bloqueada ? 'Aprobada por un administrador. Sus líneas ya no cambian.' : 'Borrador guardado automáticamente.') + '</p></div></div>' +
      '<ol class="pasos" id="pasos"></ol>' +
      '<div class="editor"><div>' +
      '<section class="panel"><h2>Cabecera</h2><div class="rejilla mitades">' +
      '<div class="campo"><label>Cliente</label><div>' + esc(c.nombre) + ' <span class="tenue">(' + esc(c.cif) + ')</span></div></div>' +
      '<div class="campo"><label>Divisa</label><div>' + esc(c.fiscal.divisa) + '</div></div>' +
      '<div class="campo"><label for="e-categoria">Categoría</label><input id="e-categoria" data-campo="categoria" value="' + esc(f.categoria) + '"' + (bloqueada ? ' disabled' : '') + ' style="width:100%"></div>' +
      '<div class="campo"><label for="e-centro">Centro de coste</label><input id="e-centro" data-campo="centroCoste" value="' + esc(f.centroCoste) + '"' + (bloqueada ? ' disabled' : '') + ' style="width:100%"></div>' +
      '</div><p class="peque tenue" style="margin:0">Vencimiento propuesto: 30 días desde la emisión.</p></section>' +
      '<section class="panel"><div class="panel-cab"><h2>Líneas</h2>' +
      (bloqueada ? '' : '<button class="boton chico" data-accion="anadir-linea">Añadir línea</button>') + '</div>' +
      '<div class="envuelve"><table class="tabla lineas"><thead><tr><th>Concepto</th><th>Cantidad</th><th>Precio</th><th>Dto. %</th><th>IVA</th><th class="num">Subtotal</th><th></th></tr></thead><tbody>' +
      f.lineas.map(function (l, i) {
        var sub = (Number(l.cantidad) || 0) * (Number(l.precio) || 0) * (1 - (Number(l.descuento) || 0) / 100);
        var d = bloqueada ? ' disabled' : '';
        return '<tr><td class="concepto"><input aria-label="Concepto" data-linea="' + i + '" data-prop="concepto" value="' + esc(l.concepto) + '"' + (!String(l.concepto).trim() ? ' aria-invalid="true"' : '') + d + '></td>' +
          '<td><input aria-label="Cantidad" type="number" min="0" step="1" data-linea="' + i + '" data-prop="cantidad" class="corto" value="' + esc(l.cantidad) + '"' + (!(Number(l.cantidad) > 0) ? ' aria-invalid="true"' : '') + d + '></td>' +
          '<td><input aria-label="Precio unitario" type="number" min="0" step="0.01" data-linea="' + i + '" data-prop="precio" class="medio" value="' + esc(l.precio) + '"' + d + '></td>' +
          '<td><input aria-label="Descuento" type="number" min="0" max="100" data-linea="' + i + '" data-prop="descuento" class="corto" value="' + esc(l.descuento) + '"' + d + '></td>' +
          '<td><select aria-label="IVA" data-linea="' + i + '" data-prop="iva"' + d + '>' + [21, 10, 4, 0].map(function (v) { return '<option value="' + v + '"' + (Number(l.iva) === v ? ' selected' : '') + '>' + v + ' %</option>'; }).join('') + '</select></td>' +
          '<td class="num" data-subtotal="' + i + '">' + euro(sub) + '</td>' +
          '<td>' + (bloqueada || f.lineas.length === 1 ? '' : '<button class="boton chico texto" data-accion="quitar-linea" data-id="' + i + '" aria-label="Quitar línea">Quitar</button>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="totales" id="totales"></div></section>' +
      '<section class="panel" id="previa" hidden></section>' +
      '</div><div>' +
      '<section class="panel"><h2>Validación</h2><ul class="comprobaciones" id="validacion"></ul></section>' +
      '<section class="panel" id="acciones-factura"></section>' +
      '</div></div>';
    return marco('facturas', html);
  }

  function refrescarEditor(f) {
    var imp = importes(f);
    var res = comprobaciones(f);
    var hayError = res.some(function (r) { return r.tipo === 'mal'; });
    var pideConfirmar = res.some(function (r) { return r.confirmar; });
    var bloqueaConfirmar = pideConfirmar && !V.confirmaImporte;
    var aprob = requiereAprobacion(f);

    document.getElementById('totales').innerHTML =
      '<div><span>Base imponible</span>' + euro(imp.base) + '</div>' +
      '<div><span>Impuestos</span>' + euro(imp.iva) + '</div>' +
      '<div class="total"><span>Total</span>' + euro(imp.total) + '</div>' +
      '<div class="tenue"><span>Número</span><span>' + (f.numero || 'Se asigna al emitir') + '</span></div>';

    var paso = hayError ? 0 : 1;
    document.getElementById('pasos').innerHTML = ['Preparar borrador', 'Validar y previsualizar', 'Emitir'].map(function (t, i) {
      return '<li class="' + (i === paso ? 'actual' : '') + '">' + t + '</li>';
    }).join('');

    document.getElementById('validacion').innerHTML = res.map(function (r) {
      var simbolo = r.tipo === 'bien' ? '✓' : (r.tipo === 'mal' ? '!' : '?');
      return '<li class="' + r.tipo + '"><span class="icono" aria-hidden="true">' + simbolo + '</span><div>' + esc(r.texto) +
        (r.enlace ? '<br><a href="' + r.enlace + '">' + r.textoEnlace + '</a>' : '') +
        (r.confirmar ? '<label class="casilla" style="margin-top:6px"><input type="checkbox" data-entrada="confirma-importe"' + (V.confirmaImporte ? ' checked' : '') + '> Confirmo que el importe es correcto</label>' : '') +
        '</div></li>';
    }).join('');

    var principal = aprob
      ? '<button class="boton principal-b" data-accion="solicitar-aprobacion"' + (hayError || bloqueaConfirmar ? ' disabled' : '') + '>Solicitar aprobación</button>'
      : '<button class="boton principal-b" data-accion="emitir"' + (hayError || bloqueaConfirmar ? ' disabled' : '') + '>Emitir factura</button>';
    document.getElementById('acciones-factura').innerHTML = '<h2>Siguiente paso</h2>' +
      (hayError ? '<p class="peque suave">Resuelve lo marcado en rojo para poder continuar. La factura sigue en borrador.</p>' : '') +
      (aprob ? '<div class="nota info"><p>El total supera el umbral configurado (' + euroTexto(S.config.umbralAprobacion) + ', valor de ejemplo). Quedará pendiente de aprobación y no consumirá número.</p></div>' : '') +
      '<div style="display:flex;flex-direction:column;gap:8px">' + principal +
      '<button class="boton" data-accion="vista-previa">' + (V.previa ? 'Ocultar vista previa' : 'Ver vista previa') + '</button>' +
      (f.estado === 'BORRADOR' ? '<button class="boton" data-accion="guardar-borrador">Guardar borrador</button>' : '') +
      (f.estado === 'BORRADOR' ? '<button class="boton texto" data-accion="descartar-borrador">Descartar borrador</button>' : '') + '</div>';

    var previa = document.getElementById('previa');
    previa.hidden = !V.previa;
    if (V.previa) previa.innerHTML = '<h2>Vista previa</h2>' + documento(f);

    f.lineas.forEach(function (l, i) {
      var celda = document.querySelector('[data-subtotal="' + i + '"]');
      if (celda) celda.innerHTML = euro((Number(l.cantidad) || 0) * (Number(l.precio) || 0) * (1 - (Number(l.descuento) || 0) / 100));
    });
  }

  function documento(f) {
    var c = cliente(f.cliente);
    var imp = importes(f);
    return '<div class="documento"><div class="doc-cab"><div><div class="doc-num">' + (f.numero ? 'Factura ' + esc(f.numero) : 'Factura (número al emitir)') + '</div>' +
      '<div class="tenue">Fecha: ' + fecha(f.fechaEmision || hoy()) + '. Vencimiento: ' + fecha(f.vencimiento || sumarDias(hoy(), 30)) + '</div></div>' +
      '<div style="text-align:right"><b>TurbineH</b><br><span class="tenue">Emisor</span></div></div>' +
      '<p><b>' + esc(c.fiscal.razonSocial) + '</b><br>' + esc(c.cif) + '<br>' + (c.fiscal.direccion ? esc(c.fiscal.direccion) : '<span class="estado error">Falta la dirección fiscal</span>') + '</p>' +
      '<table class="tabla"><thead><tr><th>Concepto</th><th class="num">Cant.</th><th class="num">Precio</th><th class="num">IVA</th><th class="num">Subtotal</th></tr></thead><tbody>' +
      f.lineas.map(function (l) {
        var sub = (Number(l.cantidad) || 0) * (Number(l.precio) || 0) * (1 - (Number(l.descuento) || 0) / 100);
        return '<tr><td>' + esc(l.concepto) + (Number(l.descuento) ? ' <span class="tenue">(−' + l.descuento + ' %)</span>' : '') + '</td><td class="num">' + esc(l.cantidad) + '</td><td class="num">' + euro(l.precio) + '</td><td class="num">' + l.iva + ' %</td><td class="num">' + euro(sub) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<div class="totales" style="margin-top:12px"><div><span>Base imponible</span>' + euro(imp.base) + '</div><div><span>Impuestos</span>' + euro(imp.iva) + '</div><div class="total"><span>Total</span>' + euro(imp.total) + '</div></div></div>';
  }

  function emitir(f, boton) {
    // NFR-24 y CU-22 FA-3: «Procesando…» con el botón desactivado; se emite una sola vez.
    if (f.estado !== 'BORRADOR' && f.estado !== 'LISTA_PARA_EMITIR') return;
    boton.disabled = true;
    boton.innerHTML = '<span class="giro" aria-hidden="true"></span> Procesando…';
    setTimeout(function () {
      if (f.estado !== 'BORRADOR' && f.estado !== 'LISTA_PARA_EMITIR') return;
      f.numero = 'F-2026-' + String(S.siguienteNumero++).padStart(4, '0');   // RB-14: número al emitir
      f.estado = 'EMITIDA';
      f.fechaEmision = hoy();
      f.vencimiento = sumarDias(hoy(), 30);
      f.estadoEntrega = 'PENDIENTE';
      contactosFacturacion(f.cliente).forEach(function (p) {
        S.envios.push({ id: nuevoId('e'), factura: f.id, contacto: p.id, tipo: 'Envío original', canal: 'Correo', destino: p.email, fecha: ahora(), resultado: 'PENDIENTE', detalle: '' });
      });
      anadirHistorial(f.cliente, 'Factura ' + f.numero + ' emitida');
      guardar();
      cerrarDialogo();
      aviso('Factura ' + f.numero + ' emitida. Se está enviando a los contactos de facturación.');
      location.hash = '#/facturas/' + f.id;
      simularEntrega(f.id);
    }, 1300);
  }

  function simularEntrega(idFactura) {
    // El Servicio de mensajería (CU-23) confirma cada envío al cabo de un momento.
    setTimeout(function () {
      S.envios.forEach(function (e) {
        if (e.factura === idFactura && e.resultado === 'PENDIENTE') {
          var p = contacto(e.contacto);
          var malo = e.destino === 'luis@talleresarnedo.example';
          e.resultado = malo ? 'FALLIDO' : 'ENTREGADO';
          e.detalle = malo ? 'El buzón no existe' : '';
          if (p && malo) p.rebote = true;
        }
      });
      recalcularEntrega(factura(idFactura));
      guardar();
      if (rutaActual.indexOf('#/facturas/' + idFactura) === 0) pintar();
    }, 1800);
  }

  function recalcularEntrega(f) {
    // D1 / Q-10: Entregada solo si todos los destinatarios la recibieron; resultados mixtos, Parcial.
    var porContacto = {};
    S.envios.forEach(function (e) {
      if (e.factura === f.id && e.canal === 'Correo') porContacto[e.contacto] = e.resultado;
    });
    var r = Object.keys(porContacto).map(function (k) { return porContacto[k]; });
    if (!r.length) return;
    var ok = r.filter(function (x) { return x === 'ENTREGADO'; }).length;
    var mal = r.filter(function (x) { return x === 'FALLIDO'; }).length;
    var antes = f.estadoEntrega;
    if (r.indexOf('PENDIENTE') >= 0) f.estadoEntrega = 'PENDIENTE';
    else if (ok === r.length) f.estadoEntrega = 'ENTREGADA';
    else if (mal === r.length) f.estadoEntrega = 'FALLIDA';
    else f.estadoEntrega = 'PARCIAL';
    if (f.estadoEntrega === 'PARCIAL' || f.estadoEntrega === 'FALLIDA') {
      if (!f.incidenciaAbierta) {
        f.incidenciaAbierta = true;
        S.notificaciones.unshift({ id: nuevoId('n'), para: cliente(f.cliente).responsable, tipo: 'ALERTA',
          titulo: 'Factura ' + f.numero + ' ' + (f.estadoEntrega === 'PARCIAL' ? 'entregada solo en parte' : 'sin entregar'),
          detalle: 'Un correo ha rebotado. Los recordatorios están en pausa.', enlace: '#/facturas/' + f.id, textoEnlace: 'Abrir incidencia', estado: 'NUEVA', fecha: hoy() });
      }
    } else if (f.estadoEntrega === 'ENTREGADA' && antes !== 'ENTREGADA' && f.incidenciaAbierta) {
      // CU-24 paso 5: se cierra la incidencia y se reanudan los recordatorios.
      f.incidenciaAbierta = false;
      S.notificaciones.forEach(function (n) { if (n.enlace === '#/facturas/' + f.id && n.tipo === 'ALERTA') n.estado = 'ATENDIDA'; });
    }
  }

  /* ===================== UI-10 Detalle de factura ===================== */

  function vistaFactura(id) {
    var f = factura(id);
    if (!f) return marco('facturas', '<div class="nota error"><p>Esta factura no existe.</p></div>');
    if (!enCartera(f.cliente)) return marco('facturas', denegado('esta factura', '#/facturas'));
    if (f.estado === 'BORRADOR' || f.estado === 'LISTA_PARA_EMITIR') return vistaEditor(f);
    var c = cliente(f.cliente);
    var imp = importes(f);
    var html = '<a class="miga" href="#/clientes/' + c.id + '">' + esc(c.nombre) + '</a>' +
      '<div class="cabecera"><div><h1>' + (f.numero ? 'Factura ' + esc(f.numero) : 'Factura sin número') + '</h1>' +
      '<p style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">' + chip(ESTADOS_FACTURA, f.estado) + (f.estadoEntrega ? chip(ESTADOS_ENTREGA, f.estadoEntrega) : '') + '</p></div>' +
      '<div class="acciones">' + (f.numero ? '<button class="boton" data-accion="pdf" data-id="' + f.id + '">Descargar PDF original</button>' : '') + '</div></div>';

    html += recorrido(f);

    if (f.estado === 'PENDIENTE_APROBACION') {
      var a = S.aprobaciones.filter(function (x) { return x.factura === f.id && x.estado === 'PENDIENTE'; })[0];
      html += '<div class="nota info" style="margin-top:16px"><p>Solicitaste la aprobación el ' + fecha(a && a.fecha) + '. Cuando un administrador la apruebe, la factura quedará lista para emitir. <a href="#/aprobaciones">Ver la solicitud</a></p></div>';
    }
    if (f.incidenciaAbierta) {
      var fallidos = S.envios.filter(function (e) { return e.factura === f.id && e.canal === 'Correo' && ultimoResultado(f.id, e.contacto) === 'FALLIDO'; });
      var nombres = fallidos.map(function (e) { return contacto(e.contacto).nombre; }).filter(function (v, i, arr) { return arr.indexOf(v) === i; });
      html += '<div class="nota error" style="margin-top:16px"><div><p><b>No se ha podido entregar a ' + esc(nombres.join(' ni a ')) + '.</b> La factura no figura como notificada y los recordatorios están en pausa (RB-20).</p>' +
        '<p>Corrige el correo y reenvía el mismo PDF, con el mismo número, solo a quien no lo recibió.</p></div></div>';
    }

    var envios = S.envios.filter(function (e) { return e.factura === f.id; });
    var fallidosC = {};
    envios.forEach(function (e) { if (e.canal === 'Correo' && ultimoResultado(f.id, e.contacto) === 'FALLIDO') fallidosC[e.contacto] = true; });

    html += '<div class="rejilla dos" style="margin-top:16px"><div>' +
      '<section class="panel"><div class="panel-cab"><h2>Envíos</h2></div>' +
      (envios.length ? '<div class="envuelve"><table class="tabla"><thead><tr><th>Destinatario</th><th>Tipo y fecha</th><th>Canal y destino</th><th>Resultado</th></tr></thead><tbody>' +
        envios.map(function (e) {
          var p = contacto(e.contacto);
          return '<tr><td><b>' + esc(p.nombre) + '</b></td><td>' + esc(e.tipo) + '<br><span class="tenue cifra">' + fecha(e.fecha) + '</span></td><td>' + esc(e.canal) + '<br><span class="tenue">' + esc(e.destino) + '</span></td>' +
            '<td>' + chip(RESULTADOS_ENVIO, e.resultado) + (e.detalle ? '<br><span class="tenue peque">' + esc(e.detalle) + '</span>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="tenue">Todavía no se ha enviado.</p>') +
      Object.keys(fallidosC).map(function (idc) {
        var p = contacto(idc);
        return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="boton principal-b" data-accion="reenviar" data-id="' + f.id + '" data-contacto="' + idc + '">Reenviar solo a ' + esc(p.nombre.split(' ')[0]) + '</button></div>';
      }).join('') +
      '<p class="peque tenue" style="margin-top:14px">Estados de entrega: Entregada (todos la recibieron), Parcial (algunos sí y otros no), Fallida (ninguno), Pendiente (en curso). El aviso por WhatsApp no cuenta como entrega.</p>' +
      '</section>' +
      '<section class="panel"><h2>Líneas</h2>' + documentoLineas(f) + '</section>' +
      '</div><div><section class="panel"><h2>Resumen</h2><dl class="datos">' +
      '<dt>Cliente</dt><dd><a href="#/clientes/' + c.id + '">' + esc(c.nombre) + '</a></dd>' +
      '<dt>Emisión</dt><dd>' + fecha(f.fechaEmision) + '</dd><dt>Vencimiento</dt><dd>' + fecha(f.vencimiento) + '</dd>' +
      '<dt>Total</dt><dd>' + euro(imp.total) + '</dd><dt>Cobrado</dt><dd>' + euro(f.cobrado) + '</dd>' +
      '<dt>Pendiente</dt><dd><b>' + (f.numero ? euro(pendiente(f)) : '—') + '</b></dd></dl></section>' +
      '<section class="panel"><h2>Cobros</h2>' + cobrosDeFactura(f) + '</section></div></div>';
    return marco('facturas', html);
  }

  function ultimoResultado(idFactura, idContacto) {
    var r = null;
    S.envios.forEach(function (e) { if (e.factura === idFactura && e.contacto === idContacto && e.canal === 'Correo') r = e.resultado; });
    return r;
  }
  function documentoLineas(f) {
    var imp = importes(f);
    return '<table class="tabla"><thead><tr><th>Concepto</th><th class="num">Cant.</th><th class="num">Precio</th><th class="num">IVA</th></tr></thead><tbody>' +
      f.lineas.map(function (l) { return '<tr><td>' + esc(l.concepto) + '</td><td class="num">' + esc(l.cantidad) + '</td><td class="num">' + euro(l.precio) + '</td><td class="num">' + l.iva + ' %</td></tr>'; }).join('') +
      '</tbody></table><div class="totales" style="margin-top:10px"><div><span>Base</span>' + euro(imp.base) + '</div><div><span>Impuestos</span>' + euro(imp.iva) + '</div><div class="total"><span>Total</span>' + euro(imp.total) + '</div></div>';
  }
  function cobrosDeFactura(f) {
    var cs = S.cobros.filter(function (m) { return m.factura === f.id; });
    if (!cs.length) return '<p class="tenue peque">Sin cobros conciliados.</p>';
    return cs.map(function (m) { return '<p class="peque">' + fecha(m.fecha) + ': ' + euro(m.importe) + '<br><span class="tenue">' + esc(m.comentario) + '</span></p>'; }).join('');
  }

  /* ===================== UI-09 Aprobaciones ===================== */

  function vistaAprobaciones() {
    var lista = S.aprobaciones.filter(function (a) { return esAdmin() || a.solicitante === S.sesion; });
    var html = '<div class="cabecera"><div><h1>Aprobaciones</h1><p class="suave">' +
      (esAdmin() ? 'Solicitudes de operaciones que necesitan tu aprobación. No puedes aprobar las tuyas.' : 'Estado de las solicitudes que has hecho y comentarios del aprobador.') + '</p></div></div>';
    if (!lista.length) return marco('aprobaciones', html + '<div class="panel"><p class="tenue">No hay solicitudes.</p></div>');
    html += lista.map(function (a) {
      var f = factura(a.factura);
      var c = cliente(f.cliente);
      var estado = { PENDIENTE: '<span class="estado aviso">Pendiente</span>', APROBADA: '<span class="estado ok">Aprobada</span>', RECHAZADA: '<span class="estado error">Rechazada</span>' }[a.estado];
      var puedeResolver = esAdmin() && a.estado === 'PENDIENTE' && a.solicitante !== S.sesion;   // RB-07
      return '<section class="panel"><div class="panel-cab"><div><h2>' + esc(a.tipo) + ': ' + esc(c.nombre) + '</h2>' +
        '<p class="tenue peque" style="margin:4px 0 0">Pedida por ' + esc(nombreUsuario(a.solicitante)) + ' el ' + fecha(a.fecha) + '. ' + esc(a.motivo) + '.</p></div>' + estado + '</div>' +
        documentoLineas(f) +
        (a.comentario ? '<div class="nota info" style="margin-top:12px"><p><b>Comentario del aprobador:</b> ' + esc(a.comentario) + '</p></div>' : '') +
        (puedeResolver ? '<div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap"><button class="boton principal-b" data-accion="aprobar" data-id="' + a.id + '">Aprobar</button>' +
          '<button class="boton" data-accion="rechazar" data-id="' + a.id + '">Rechazar</button></div>' : '') +
        (!esAdmin() && a.estado === 'APROBADA' && f.estado === 'LISTA_PARA_EMITIR' ? '<p style="margin-top:14px"><a class="boton principal-b" href="#/facturas/' + f.id + '">Emitir la factura</a></p>' : '') +
        (!esAdmin() && a.estado === 'RECHAZADA' ? '<p style="margin-top:14px"><a class="boton" href="#/facturas/' + f.id + '">Abrir el borrador</a></p>' : '') +
        '</section>';
    }).join('');
    return marco('aprobaciones', html);
  }

  function resolverAprobacion(id, aprobar, comentario) {
    var a = S.aprobaciones.filter(function (x) { return x.id === id; })[0];
    if (!a || a.estado !== 'PENDIENTE') return;
    var f = factura(a.factura);
    a.estado = aprobar ? 'APROBADA' : 'RECHAZADA';
    a.comentario = comentario || '';
    a.resueltaPor = S.sesion;
    // PD-04: al aprobar, la operación guardada se ejecuta; al rechazar, se devuelve.
    f.estado = aprobar ? 'LISTA_PARA_EMITIR' : 'BORRADOR';
    S.notificaciones.unshift({ id: nuevoId('n'), para: a.solicitante, tipo: aprobar ? 'INFORMATIVA' : 'ALERTA',
      titulo: aprobar ? 'Factura de ' + cliente(f.cliente).nombre + ' aprobada' : 'Factura de ' + cliente(f.cliente).nombre + ' rechazada',
      detalle: aprobar ? 'Ya puedes emitirla.' : 'Motivo: ' + comentario, enlace: '#/facturas/' + f.id,
      textoEnlace: aprobar ? 'Emitir la factura' : 'Abrir el borrador', estado: 'NUEVA', fecha: hoy() });
    S.notificaciones.forEach(function (n) { if (n.para === S.sesion && n.enlace === '#/aprobaciones') n.estado = 'ATENDIDA'; });
    guardar();
    aviso(aprobar ? 'Solicitud aprobada. La factura está lista para emitir.' : 'Solicitud rechazada. La factura vuelve a borrador.');
    pintar();
  }

  /* ===================== UI-11 Cobros y conciliación ===================== */

  function cobroVisible(m) {
    return m.candidatas.some(function (id) { return enCartera(factura(id).cliente); }) || (m.factura && enCartera(factura(m.factura).cliente));
  }

  function vistaCobros(idSel) {
    var pest = V.pestana || 'PENDIENTES';
    var pend = S.cobros.filter(function (m) { return m.estado === 'CON_DISCREPANCIA' && cobroVisible(m); });
    var hechos = S.cobros.filter(function (m) { return m.estado === 'CONCILIADO' && cobroVisible(m); });
    var html = '<div class="cabecera"><div><h1>Cobros</h1><p class="suave">Los cobros que coinciden sin dudas se concilian solos. Aquí quedan los que necesitan tu decisión.</p></div></div>' +
      '<div class="pestanas" role="tablist">' +
      [['PENDIENTES', 'Pendientes de conciliar (' + pend.length + ')'], ['HECHOS', 'Conciliaciones hechas'], ['EVENTOS', 'Registro de eventos']].map(function (t) {
        return '<button role="tab" aria-selected="' + (pest === t[0]) + '" data-accion="pestana" data-valor="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>';

    if (pest === 'EVENTOS') {
      html += '<div class="panel"><table class="tabla"><tbody>' + S.eventosCobro.slice().reverse().map(function (e) {
        return '<tr><td class="tenue cifra" style="width:150px">' + fecha(e.fecha) + '</td><td>' + esc(e.texto) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
      return marco('cobros', html);
    }
    if (pest === 'HECHOS') {
      html += '<div class="panel">' + (hechos.length ? '<div class="envuelve"><table class="tabla"><thead><tr><th>Fecha</th><th>Ordenante</th><th class="num">Importe</th><th>Factura</th><th>Comentario</th><th></th></tr></thead><tbody>' +
        hechos.map(function (m) {
          var f = factura(m.factura);
          return '<tr><td class="cifra">' + fecha(m.fecha) + '</td><td>' + esc(m.ordenante) + '</td><td class="num">' + euro(m.importe) + '</td>' +
            '<td><a href="#/facturas/' + f.id + '">' + esc(f.numero) + '</a></td><td class="peque">' + esc(m.comentario) + '</td>' +
            '<td class="num"><button class="boton chico" data-accion="revertir" data-id="' + m.id + '">Revertir</button></td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="tenue">Todavía no hay conciliaciones.</p>') + '</div>';
      return marco('cobros', html);
    }

    if (!pend.length) {
      html += '<div class="nota ok"><p>No hay cobros retenidos en tu cartera.</p></div>';
      return marco('cobros', html);
    }
    var sel = cobro(idSel) && cobro(idSel).estado === 'CON_DISCREPANCIA' ? cobro(idSel) : pend[0];
    html += '<div class="rejilla dos"><section class="panel"><h2>Cobros retenidos</h2><div class="envuelve"><table class="tabla"><thead><tr><th>Fecha</th><th class="num">Importe</th><th>Referencia</th><th class="solo-ancho">Motivo</th></tr></thead><tbody>' +
      pend.map(function (m) {
        return '<tr class="clic' + (m.id === sel.id ? ' elegida' : '') + '" data-ir="#/cobros/' + m.id + '"><td class="cifra">' + fecha(m.fecha) + '</td><td class="num"><b>' + euro(m.importe) + '</b></td>' +
          '<td>' + (m.referencia ? esc(m.referencia) : '<span class="tenue">Sin referencia</span>') + '<br><span class="tenue peque">' + esc(m.ordenante) + '</span></td><td class="peque solo-ancho">' + esc(m.motivo) + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';

    var elegida = factura(V.candidata);
    if (!elegida || sel.candidatas.indexOf(elegida.id) < 0) elegida = null;
    var dif = elegida ? redondear(sel.importe - pendiente(elegida)) : null;
    html += '<section class="panel"><h2>Conciliar ' + euro(sel.importe) + '</h2>' +
      '<p class="suave peque">' + esc(sel.ordenante) + ', ' + fecha(sel.fecha) + '. ' + esc(sel.motivo) + '.</p>' +
      '<h3 style="margin:14px 0 6px">Elige la factura</h3><table class="tabla"><tbody>' +
      sel.candidatas.map(function (idf) {
        var f = factura(idf);
        return '<tr><td><label class="casilla" style="margin:0"><input type="radio" name="candidata" value="' + f.id + '" data-entrada="candidata"' + (elegida && elegida.id === f.id ? ' checked' : '') + '> <span><b>' + esc(f.numero) + '</b><br><span class="tenue peque">' + esc(cliente(f.cliente).nombre) + '</span></span></label></td>' +
          '<td>' + chip(ESTADOS_FACTURA, f.estado) + '</td><td class="num">Pendiente<br>' + euro(pendiente(f)) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      (elegida && Math.abs(dif) >= 0.01 ? '<div class="nota aviso" style="margin-top:12px"><p>' + (dif < 0
        ? 'El cobro es ' + euroTexto(-dif) + ' menor que lo pendiente. La factura no pasará a pagada y se abrirá una incidencia por la diferencia (RB-22).'
        : 'El cobro supera lo pendiente en ' + euroTexto(dif) + '. Se abrirá una incidencia por la diferencia.') + '</p></div>' : '') +
      (elegida && Math.abs(dif) < 0.01 ? '<div class="nota ok" style="margin-top:12px"><p>El importe coincide con lo pendiente. La factura quedará pagada.</p></div>' : '') +
      '<div class="campo" style="margin-top:12px"><label for="c-comentario">Motivo de la conciliación</label><textarea id="c-comentario" placeholder="Por qué asocias este cobro a esta factura"></textarea><div class="fallo" id="c-comentario-fallo"></div></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="boton principal-b" data-accion="conciliar" data-id="' + sel.id + '"' + (elegida ? '' : ' disabled') + '>Conciliar cobro</button>' +
      '<a class="boton" href="#/hoy">Cancelar</a></div></section></div>';
    return marco('cobros', html);
  }

  function conciliar(m, f, comentario) {
    // CU-36 FE-1: no se concilia contra una factura ya saldada.
    if (f.estado === 'PAGADA') { aviso('Esta factura ya está pagada con otro cobro. Elige otra o cancela.', 'error'); return; }
    var antes = pendiente(f);
    f.cobrado = redondear((f.cobrado || 0) + m.importe);
    m.estado = 'CONCILIADO';
    m.factura = f.id;
    m.comentario = comentario + ' (' + nombreUsuario(S.sesion) + ')';
    var parcial = m.importe + 0.005 < antes;
    if (!parcial) {
      f.estado = 'PAGADA';   // PD-01: Emitida o Vencida pasan a Pagada solo con un cobro verificado.
    } else {
      f.incidenciaCobro = true;
    }
    S.eventosCobro.push({ fecha: ahora(), texto: 'Cobro de ' + euroTexto(m.importe) + ' conciliado a mano con ' + f.numero + (parcial ? ' (cobro parcial, incidencia abierta)' : '') });
    S.notificaciones.forEach(function (n) { if (n.enlace === '#/cobros/' + m.id) n.estado = 'ATENDIDA'; });
    anadirHistorial(f.cliente, 'Cobro de ' + euroTexto(m.importe) + ' conciliado con ' + f.numero);
    guardar();
    V.candidata = null;
    aviso(parcial ? 'Cobro conciliado como parcial. La factura sigue pendiente por la diferencia.' : 'Cobro conciliado. ' + f.numero + ' queda pagada.');
    location.hash = '#/cobros';
    pintar();
  }

  function revertir(m, motivo) {
    // CU-36 FA-1 y NFR-39: se desvincula sin borrar el historial.
    var f = factura(m.factura);
    f.cobrado = redondear(Math.max(0, (f.cobrado || 0) - m.importe));
    if (f.estado === 'PAGADA') f.estado = f.vencimiento < hoy() ? 'VENCIDA' : 'EMITIDA';
    m.estado = 'CON_DISCREPANCIA';
    m.motivo = 'Conciliación revertida: ' + motivo;
    if (m.candidatas.indexOf(f.id) < 0) m.candidatas.push(f.id);
    m.factura = null;
    S.eventosCobro.push({ fecha: ahora(), texto: 'Conciliación de ' + euroTexto(m.importe) + ' con ' + f.numero + ' revertida: ' + motivo });
    anadirHistorial(f.cliente, 'Conciliación con ' + f.numero + ' revertida');
    guardar();
    aviso('Conciliación revertida. El cobro vuelve a pendientes.');
    pintar();
  }

  /* ===================== Enrutado ===================== */

  function pintar() {
    var h = location.hash || '#/hoy';
    if (h !== rutaActual) { V = {}; rutaActual = h; }
    var partes = h.replace(/^#\/?/, '').split('/');
    if (!S.sesion && partes[0] !== 'login') { location.replace('#/login'); return; }
    if (S.sesion && partes[0] === 'login') { location.replace('#/hoy'); return; }

    var html = null;
    switch (partes[0]) {
      case 'login': vistaLogin(); return;
      case 'clientes':
        if (!partes[1]) html = vistaClientes();
        else if (partes[2] === 'baja' || partes[2] === 'anonimizar') html = vistaBaja(partes[1], partes[2]);
        else html = vistaFicha(partes[1]);
        break;
      case 'facturas':
        if (partes[1] === 'nueva') { nuevaFactura(partes[2]); return; }
        html = partes[1] ? vistaFactura(partes[1]) : vistaFacturas();
        break;
      case 'aprobaciones': html = vistaAprobaciones(); break;
      case 'cobros': html = vistaCobros(partes[1]); break;
      case 'avisos': html = vistaAvisos(); break;
      default: html = vistaHoy();
    }
    var foco = document.activeElement && document.activeElement.id;
    app.innerHTML = html;
    var f = partes[0] === 'facturas' && partes[1] ? factura(partes[1]) : null;
    if (f && (f.estado === 'BORRADOR' || f.estado === 'LISTA_PARA_EMITIR') && enCartera(f.cliente)) refrescarEditor(f);
    if (foco && document.getElementById(foco) && foco !== 'buscar') document.getElementById(foco).focus();
  }

  function nuevaFactura(idCliente) {
    var c = cliente(idCliente);
    if (!c || !enCartera(idCliente)) { location.replace('#/facturas'); return; }
    var f = {
      id: nuevoId('f'), numero: null, cliente: c.id, estado: 'BORRADOR', estadoEntrega: null,
      fechaEmision: null, vencimiento: null, categoria: 'Servicios', centroCoste: 'General',
      lineas: [{ concepto: '', cantidad: 1, precio: 0, descuento: 0, iva: 21 }],
      cobrado: 0, incidenciaAbierta: false, creadaPor: S.sesion
    };
    S.facturas.push(f);
    guardar();
    location.replace('#/facturas/' + f.id);
  }

  /* ===================== Eventos ===================== */

  document.addEventListener('click', function (e) {
    var ir = e.target.closest('tr[data-ir]');
    if (ir && !e.target.closest('a, button, input, label')) { location.hash = ir.getAttribute('data-ir'); return; }
    var b = e.target.closest('[data-accion]');
    if (!b || b.disabled) return;
    var acc = b.getAttribute('data-accion');
    var id = b.getAttribute('data-id');
    var f, m, a, p;

    switch (acc) {
      case 'entrar-demo':
        var u = S.usuarios.filter(function (x) { return x.id === id; })[0];
        intentarEntrar(u.email, 'demo');
        break;
      case 'ver-recuperar': V.recuperar = true; vistaLogin(); break;
      case 'ver-login': V.recuperar = false; vistaLogin(); break;
      case 'cerrar-sesion': S.sesion = null; guardar(); location.hash = '#/login'; break;
      case 'restablecer':
        dialogo('<h2>Restablecer los datos de ejemplo</h2><p>Se perderán los cambios que hayas hecho en este navegador: facturas emitidas, conciliaciones, bajas y comentarios.</p>' +
          '<div class="acciones"><button class="boton" data-cerrar>Cancelar</button><button class="boton peligro" id="ok-restablecer">Restablecer</button></div>', function (d) {
          d.querySelector('#ok-restablecer').onclick = function () { restablecer(); cerrarDialogo(); aviso('Datos de ejemplo restablecidos.'); location.hash = '#/hoy'; pintar(); };
        });
        break;
      case 'saltar': var cont = document.getElementById('contenido'); if (cont) cont.focus(); break;
      case 'pestana': V.pestana = b.getAttribute('data-valor'); V.editando = false; pintar(); break;

      /* Avisos */
      case 'leer':
        var n = S.notificaciones.filter(function (x) { return x.id === id; })[0];
        // CU-39 FE-1, RB-25: una alerta operativa no se cierra solo con leerla.
        if (n.tipo === 'ALERTA') { aviso('Esta alerta necesita una acción. Márcala como atendida cuando la resuelvas.', 'error'); break; }
        n.estado = 'LEIDA'; guardar(); pintar(); break;
      case 'atender':
        S.notificaciones.filter(function (x) { return x.id === id; })[0].estado = 'ATENDIDA'; guardar(); aviso('Alerta marcada como atendida.'); pintar(); break;
      case 'guardar-pref':
        var r = document.querySelector('input[name="pref"]:checked');
        S.preferencias = r ? r.value : 'TIEMPO_REAL'; guardar(); aviso('Preferencias guardadas.'); break;

      /* Ficha */
      case 'editar-ficha': V.editando = true; pintar(); break;
      case 'cancelar-edicion': V.editando = false; pintar(); break;
      case 'desactivar-contacto':
        p = contacto(id);
        // CU-09 FE-1, RB-05: no se desactiva el único contacto de facturación de un cliente activo.
        if (p.rol === 'Facturación' && contactosFacturacion(p.cliente).length === 1 && cliente(p.cliente).estado === 'ACTIVO') {
          aviso('No se puede desactivar el único contacto de facturación. Añade otro antes.', 'error'); break;
        }
        p.activo = false; anadirHistorial(p.cliente, 'Contacto ' + p.nombre + ' desactivado'); guardar(); aviso('Contacto desactivado.'); pintar(); break;
      case 'editar-contacto':
      case 'anadir-contacto':
        formContacto(acc === 'editar-contacto' ? contacto(id) : null);
        break;

      /* Baja y anonimización */
      case 'anonimizar':
        var cs = S.contactos.filter(function (x) { return x.cliente === id && !x.anonimizado; });
        p = contacto(V.anonContacto) || cs[0];
        if (!p || !V.anonArchivo || !V.anonConfirma) break;
        var alcance = V.anonAlcance === 'PERSONA' ? 'persona' : 'cliente';
        p.nombre = 'Contacto anonimizado'; p.email = '—'; p.telefono = '—'; p.activo = false; p.anonimizado = true; p.consentimientoWhatsapp = false;
        S.envios.forEach(function (x) { if (x.contacto === p.id) x.destino = '—'; });
        // CU-54 paso 6: auditoría con quién, cuándo y alcance, sin guardar los valores anteriores.
        anadirHistorial(id, 'Datos personales de un contacto anonimizados por ' + nombreUsuario(S.sesion) + ' (alcance ' + alcance + ')');
        guardar(); aviso('Datos personales anonimizados. Las facturas y los importes se conservan.');
        location.hash = '#/clientes/' + id;
        break;

      /* Factura */
      case 'anadir-linea':
        f = factura(rutaActual.split('/')[2]);
        f.lineas.push({ concepto: '', cantidad: 1, precio: 0, descuento: 0, iva: 21 }); guardar(); pintar(); break;
      case 'quitar-linea':
        f = factura(rutaActual.split('/')[2]);
        f.lineas.splice(Number(id), 1); guardar(); pintar(); break;
      case 'vista-previa':
        V.previa = !V.previa; refrescarEditor(factura(rutaActual.split('/')[2])); break;
      case 'guardar-borrador':
        f = factura(rutaActual.split('/')[2]);
        aviso('Borrador guardado. Puedes retomarlo desde Facturas.'); location.hash = '#/clientes/' + f.cliente; break;
      case 'descartar-borrador':
        f = factura(rutaActual.split('/')[2]);
        dialogo('<h2>Descartar el borrador</h2><p>El borrador no tiene número, así que descartarlo no deja huecos en la numeración.</p>' +
          '<div class="acciones"><button class="boton" data-cerrar>Seguir editando</button><button class="boton peligro" id="ok-descartar">Descartar borrador</button></div>', function (d) {
          d.querySelector('#ok-descartar').onclick = function () {
            S.facturas = S.facturas.filter(function (x) { return x.id !== f.id; }); guardar(); cerrarDialogo(); aviso('Borrador descartado.'); location.hash = '#/clientes/' + f.cliente;
          };
        });
        break;
      case 'solicitar-aprobacion':
        f = factura(rutaActual.split('/')[2]);
        f.estado = 'PENDIENTE_APROBACION';
        S.aprobaciones.unshift({ id: nuevoId('a'), factura: f.id, tipo: 'Emisión de factura', solicitante: S.sesion, fecha: hoy(), motivo: 'El total supera el umbral configurado', estado: 'PENDIENTE', comentario: '' });
        S.usuarios.filter(function (x) { return x.rol === 'Administrador' && x.id !== S.sesion; }).forEach(function (x) {
          S.notificaciones.unshift({ id: nuevoId('n'), para: x.id, tipo: 'INFORMATIVA', titulo: 'Nueva solicitud de aprobación', detalle: nombreUsuario(S.sesion) + ' pide aprobar una factura de ' + cliente(f.cliente).nombre + '.', enlace: '#/aprobaciones', textoEnlace: 'Abrir aprobaciones', estado: 'NUEVA', fecha: hoy() });
        });
        guardar(); aviso('Solicitud enviada. La factura queda pendiente de aprobación y no consume número.');
        pintar();
        break;
      case 'emitir':
        f = factura(rutaActual.split('/')[2]);
        dialogo('<h2>Emitir factura</h2><p>La emisión es irreversible: se asignará el número definitivo, se generará el PDF y se enviará a los contactos de facturación de <b>' + esc(cliente(f.cliente).nombre) + '</b>.</p>' +
          '<p>Total: <b>' + euro(importes(f).total) + '</b>. Vencimiento: ' + fecha(sumarDias(hoy(), 30)) + '.</p>' +
          '<div class="acciones"><button class="boton" data-cerrar>Volver al borrador</button><button class="boton principal-b" id="ok-emitir">Emitir factura</button></div>', function (d) {
          var boton = d.querySelector('#ok-emitir');
          boton.onclick = function () { emitir(f, boton); };
        });
        break;
      case 'pdf':
        f = factura(id);
        var w = window.open('', '_blank');
        if (!w) { aviso('El navegador ha bloqueado la ventana del PDF. Permite las ventanas emergentes para este archivo.', 'error'); break; }
        w.document.write('<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>' + esc(f.numero) + '</title><link rel="stylesheet" href="' + new URL('css/app.css', location.href).href + '"></head><body style="background:#fff;padding:24px">' + documento(f) + '<script>setTimeout(function(){print()},300)<\/script></body></html>');
        w.document.close();
        break;
      case 'reenviar':
        f = factura(id);
        p = contacto(b.getAttribute('data-contacto'));
        dialogo('<h2>Reenviar a ' + esc(p.nombre) + '</h2><p>Se reenvía el mismo PDF, con el mismo número ' + esc(f.numero) + ', solo a este destinatario.</p>' +
          '<div class="campo"><label for="r-email">Correo</label><input id="r-email" type="email" value="' + esc(p.email) + '" style="width:100%">' +
          '<div class="ayuda">Si el correo estaba mal, corrígelo aquí: se guardará también en la ficha del contacto.</div><div class="fallo" id="r-email-fallo"></div></div>' +
          '<div class="acciones"><button class="boton" data-cerrar>Cancelar</button><button class="boton principal-b" id="ok-reenviar">Reenviar</button></div>', function (d) {
          d.querySelector('#ok-reenviar').onclick = function () {
            var nuevo = d.querySelector('#r-email').value.trim();
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(nuevo)) {
              d.querySelector('#r-email').setAttribute('aria-invalid', 'true');
              d.querySelector('#r-email-fallo').textContent = 'Escribe un correo válido.';
              return;
            }
            var corregido = nuevo !== p.email;
            if (corregido) { anadirHistorial(p.cliente, 'Correo de ' + p.nombre + ' corregido'); p.email = nuevo; }
            var envio = { id: nuevoId('e'), factura: f.id, contacto: p.id, tipo: 'Reintento', canal: 'Correo', destino: nuevo, fecha: ahora(), resultado: 'PENDIENTE', detalle: '' };
            S.envios.push(envio);
            recalcularEntrega(f);
            guardar(); cerrarDialogo(); pintar();
            setTimeout(function () {
              // Si el correo sigue siendo el que rebotó, el reintento vuelve a fallar.
              var falla = nuevo === 'luis@talleresarnedo.example';
              envio.resultado = falla ? 'FALLIDO' : 'ENTREGADO';
              envio.detalle = falla ? 'El buzón no existe' : '';
              recalcularEntrega(f);
              guardar();
              aviso(falla ? 'El reenvío ha vuelto a fallar: el buzón no existe. Corrige el correo.' : 'Factura reenviada a ' + p.nombre + '. Entrega completa y recordatorios reanudados.', falla ? 'error' : null);
              if (rutaActual === '#/facturas/' + f.id) pintar();
            }, 1500);
          };
        });
        break;

      /* Aprobaciones */
      case 'aprobar': resolverAprobacion(id, true, ''); break;
      case 'rechazar':
        dialogo('<h2>Rechazar la solicitud</h2><div class="campo"><label for="motivo-rechazo">Motivo</label><textarea id="motivo-rechazo"></textarea>' +
          '<div class="ayuda">Lo verá quien pidió la aprobación.</div><div class="fallo" id="motivo-rechazo-fallo"></div></div>' +
          '<div class="acciones"><button class="boton" data-cerrar>Cancelar</button><button class="boton peligro" id="ok-rechazar">Rechazar</button></div>', function (d) {
          d.querySelector('#ok-rechazar').onclick = function () {
            var t = d.querySelector('#motivo-rechazo').value.trim();
            if (!t) { d.querySelector('#motivo-rechazo-fallo').textContent = 'Explica el motivo del rechazo.'; return; }
            cerrarDialogo(); resolverAprobacion(id, false, t);
          };
        });
        break;

      /* Cobros */
      case 'conciliar':
        m = cobro(id); f = factura(V.candidata);
        var com = document.getElementById('c-comentario');
        if (!com.value.trim()) {
          com.setAttribute('aria-invalid', 'true');
          document.getElementById('c-comentario-fallo').textContent = 'El motivo es obligatorio: queda registrado quién concilió y por qué.';
          com.focus();
          break;
        }
        conciliar(m, f, com.value.trim());
        break;
      case 'revertir':
        m = cobro(id);
        dialogo('<h2>Revertir la conciliación</h2><p>El cobro de ' + euro(m.importe) + ' se desvinculará de ' + esc(factura(m.factura).numero) + '. El historial no se borra.</p>' +
          '<div class="campo"><label for="motivo-rev">Motivo</label><textarea id="motivo-rev"></textarea><div class="fallo" id="motivo-rev-fallo"></div></div>' +
          '<div class="acciones"><button class="boton" data-cerrar>Cancelar</button><button class="boton peligro" id="ok-revertir">Revertir</button></div>', function (d) {
          d.querySelector('#ok-revertir').onclick = function () {
            var t = d.querySelector('#motivo-rev').value.trim();
            if (!t) { d.querySelector('#motivo-rev-fallo').textContent = 'El motivo es obligatorio.'; return; }
            cerrarDialogo(); revertir(m, t);
          };
        });
        break;
    }
  });

  function formContacto(p) {
    var idCliente = p ? p.cliente : rutaActual.split('/')[2];
    dialogo('<h2>' + (p ? 'Editar contacto' : 'Añadir contacto') + '</h2><form id="form-contacto" novalidate>' +
      campoTexto('k-nombre', 'Nombre', p ? p.nombre : '') +
      '<div class="campo"><label for="k-rol">Rol en la empresa</label><select id="k-rol" style="width:100%">' +
      ['Facturación', 'Gerencia', 'Técnico'].map(function (r) { return '<option' + (p && p.rol === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select></div>' +
      campoTexto('k-email', 'Correo', p ? p.email : '') +
      campoTexto('k-telefono', 'Teléfono', p ? p.telefono : '') +
      '<label class="casilla"><input type="checkbox" id="k-whatsapp"' + (p && p.consentimientoWhatsapp ? ' checked' : '') + '> Acepta recibir avisos por WhatsApp</label>' +
      '<div class="acciones"><button class="boton" type="button" data-cerrar>Cancelar</button><button class="boton principal-b" type="submit">Guardar contacto</button></div></form>', function (d) {
      d.querySelector('#form-contacto').onsubmit = function (ev) {
        ev.preventDefault();
        var nombre = d.querySelector('#k-nombre').value.trim();
        var email = d.querySelector('#k-email').value.trim();
        var bien = true;
        // NFR-49: se indica el campo y el motivo sin borrar lo escrito.
        if (!nombre) { d.querySelector('#k-nombre').setAttribute('aria-invalid', 'true'); d.querySelector('#k-nombre-fallo').textContent = 'Escribe el nombre.'; bien = false; }
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { d.querySelector('#k-email').setAttribute('aria-invalid', 'true'); d.querySelector('#k-email-fallo').textContent = 'Escribe un correo válido.'; bien = false; }
        if (!bien) return;
        var datos = { nombre: nombre, rol: d.querySelector('#k-rol').value, email: email, telefono: d.querySelector('#k-telefono').value.trim(), consentimientoWhatsapp: d.querySelector('#k-whatsapp').checked };
        if (p) { Object.assign(p, datos); anadirHistorial(idCliente, 'Contacto ' + nombre + ' modificado'); }
        else { S.contactos.push(Object.assign({ id: nuevoId('p'), cliente: idCliente, idioma: 'es', activo: true }, datos)); anadirHistorial(idCliente, 'Contacto ' + nombre + ' añadido'); }
        guardar(); cerrarDialogo(); aviso('Contacto guardado.'); pintar();
      };
    });
  }

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (form.id === 'form-contacto') return;
    e.preventDefault();
    if (form.id === 'form-login') {
      intentarEntrar(document.getElementById('email').value, document.getElementById('clave').value);
    } else if (form.id === 'form-recuperar') {
      // CU-02 FE-1: mismo mensaje neutro exista o no la cuenta.
      document.getElementById('estado-recuperar').innerHTML = '<div class="nota ok"><p>Si la cuenta existe, recibirás un correo con un enlace para crear una contraseña nueva. El enlace caduca en poco tiempo.</p></div>';
    } else if (form.id === 'form-ficha') {
      var c = cliente(rutaActual.split('/')[2]);
      var razon = document.getElementById('f-razon');
      if (!razon.value.trim()) {
        razon.setAttribute('aria-invalid', 'true');
        document.getElementById('f-razon-fallo').textContent = 'La razón social es obligatoria.';
        return;
      }
      c.sector = document.getElementById('f-sector').value.trim();
      c.fiscal.razonSocial = razon.value.trim();
      var dir = document.getElementById('f-direccion').value.trim();
      if (dir !== c.fiscal.direccion) anadirHistorial(c.id, 'Dirección fiscal modificada');
      c.fiscal.direccion = dir;
      V.editando = false;
      guardar(); aviso('Ficha guardada. El valor anterior queda en el historial.'); pintar();
    } else if (form.id === 'form-comentario') {
      var texto = document.getElementById('comentario').value.trim();
      var archivo = document.getElementById('adjunto').files[0];
      // CU-13 FE-1: formato no permitido.
      if (archivo && !/\.(pdf|png|jpe?g)$/i.test(archivo.name)) {
        document.getElementById('fallo-adjunto').innerHTML = '<div class="fallo">No se puede adjuntar este archivo: solo PDF, PNG o JPG.</div>';
        return;
      }
      if (!texto) { document.getElementById('comentario').setAttribute('aria-invalid', 'true'); return; }
      var idc = rutaActual.split('/')[2];
      S.comentarios.push({ id: nuevoId('k'), cliente: idc, autor: S.sesion, fecha: hoy(), texto: texto, adjunto: archivo ? archivo.name : null });
      anadirHistorial(idc, 'Comentario interno añadido por ' + nombreUsuario(S.sesion));
      guardar(); aviso('Comentario publicado.'); pintar();
    } else if (form.id === 'form-baja') {
      var cb = cliente(rutaActual.split('/')[2]);
      var motivo = document.getElementById('b-motivo');
      if (!motivo.value) {
        motivo.setAttribute('aria-invalid', 'true');
        document.getElementById('b-motivo-fallo').textContent = 'Elige el motivo de la baja.';
        return;
      }
      cb.estado = 'BAJA_SOLICITADA';
      anadirHistorial(cb.id, 'Baja solicitada con fecha efectiva ' + fecha(document.getElementById('b-fecha').value) + ' (' + motivo.value + ')');
      guardar(); aviso('Baja registrada. Las facturas pendientes siguen en recobro.');
      location.hash = '#/clientes/' + cb.id;
    } else if (form.id === 'form-nueva') {
      location.hash = '#/facturas/nueva/' + document.getElementById('nueva-cliente').value;
    }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'buscar') { buscar(t.value); return; }
    if (t.getAttribute('data-entrada') === 'filtro') {
      V.filtro = t.value;
      pintar();
      var campo = document.getElementById('filtro');
      campo.focus(); campo.setSelectionRange(campo.value.length, campo.value.length);
      return;
    }
    var f;
    if (t.hasAttribute('data-linea')) {
      f = factura(rutaActual.split('/')[2]);
      var l = f.lineas[Number(t.getAttribute('data-linea'))];
      var prop = t.getAttribute('data-prop');
      l[prop] = prop === 'concepto' ? t.value : (t.value === '' ? '' : Number(t.value));
      if (prop === 'concepto') t.toggleAttribute('aria-invalid', !t.value.trim());
      if (prop === 'cantidad') t.toggleAttribute('aria-invalid', !(Number(t.value) > 0));
      guardar();
      document.getElementById('autoguardado').textContent = 'Borrador guardado automáticamente.';
      refrescarEditor(f);
      return;
    }
    if (t.hasAttribute('data-campo')) {
      f = factura(rutaActual.split('/')[2]);
      f[t.getAttribute('data-campo')] = t.value;
      guardar();
    }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    var tipo = t.getAttribute('data-entrada');
    if (!tipo) return;
    if (tipo === 'confirma-importe') { V.confirmaImporte = t.checked; refrescarEditor(factura(rutaActual.split('/')[2])); }
    else if (tipo === 'filtro-estado') { V.filtroEstado = t.value; pintar(); }
    else if (tipo === 'candidata') { V.candidata = t.value; pintar(); }
    else if (tipo === 'anon-contacto') { V.anonContacto = t.value; pintar(); }
    else if (tipo === 'anon-alcance') { V.anonAlcance = t.value; pintar(); }
    else if (tipo === 'anon-archivo') { V.anonArchivo = t.files[0] ? t.files[0].name : null; pintar(); }
    else if (tipo === 'anon-confirma') { V.anonConfirma = t.checked; pintar(); }
  });

  function buscar(q) {
    var caja = document.getElementById('resultados');
    q = q.trim().toLowerCase();
    if (!q) { caja.innerHTML = ''; return; }
    var cs = misClientes().filter(function (c) { return c.nombre.toLowerCase().indexOf(q) >= 0 || c.cif.toLowerCase().indexOf(q) >= 0; }).slice(0, 5);
    var fs = misFacturas().filter(function (f) { return f.numero && f.numero.toLowerCase().indexOf(q) >= 0; }).slice(0, 5);
    caja.innerHTML = '<div class="resultados">' +
      (cs.length || fs.length
        ? cs.map(function (c) { return '<a href="#/clientes/' + c.id + '"><b>' + esc(c.nombre) + '</b> <span class="tenue peque">Cliente</span></a>'; }).join('') +
          fs.map(function (f) { return '<a href="#/facturas/' + f.id + '"><b>' + esc(f.numero) + '</b> <span class="tenue peque">' + esc(cliente(f.cliente).nombre) + '</span></a>'; }).join('')
        : '<p class="tenue peque" style="padding:8px 10px;margin:0">Nada en tu cartera coincide con «' + esc(q) + '».</p>') + '</div>';
  }
  document.addEventListener('focusout', function (e) {
    if (e.target.id === 'buscar') setTimeout(function () { var c = document.getElementById('resultados'); if (c && !c.contains(document.activeElement)) c.innerHTML = ''; }, 150);
  });

  window.addEventListener('hashchange', function () { cerrarDialogo(); pintar(); window.scrollTo(0, 0); });

  cargar();
  // Acceso directo para demos y pruebas: index.html?usuario=ana#/hoy
  var pedido = new URLSearchParams(location.search).get('usuario');
  if (pedido && S.usuarios.some(function (u) { return u.id === pedido; })) { S.sesion = pedido; guardar(); }
  pintar();
})();
