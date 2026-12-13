/*
 * Datos de ejemplo del prototipo visual de Turbine.
 *
 * Todo es ficticio: empresas, personas, importes y referencias. No hay
 * servidor: la aplicación copia estos datos en el almacenamiento del
 * navegador (localStorage) y trabaja sobre esa copia. «Restablecer datos
 * de ejemplo» vuelve a este punto de partida.
 *
 * Los nombres de estados son los del modelo de la Entrega 2 (FR-50 para la
 * factura, D1 para la entrega).
 */
window.DATOS_INICIALES = {
  config: {
    // FR-49: «umbral configurado». El valor es solo de ejemplo.
    umbralAprobacion: 3000,
    // CU-21 FA-1: importe fuera del patrón habitual del cliente.
    desviacionAviso: 0.5,
    hoy: '2026-12-10',
    // CU-22: plazo por defecto si el cliente no tiene uno pactado. Valor de ejemplo, pendiente de fijar con el cliente.
    plazoPorDefecto: 30
  },

  usuarios: [
    { id: 'ana', nombre: 'Ana Ruiz', email: 'ana@turbineh.com', rol: 'Lector' },
    { id: 'pablo', nombre: 'Pablo Serrano', email: 'pablo@turbineh.com', rol: 'Administrador' }
  ],

  clientes: [
    {
      id: 'c1', nombre: 'Talleres Arnedo S.L.', cif: 'B26000001', sector: 'Mantenimiento industrial',
      estado: 'ACTIVO', responsable: 'ana', etiquetas: ['Prioritario'], favorito: true,
      fiscal: { razonSocial: 'Talleres Arnedo S.L.', direccion: 'Polígono El Sequero, nave 14, 26150 Agoncillo (La Rioja)', pais: 'España', divisa: 'EUR' },
      importeHabitual: 1180,
      suscripcion: { plan: 'Mantenimiento mensual', cuota: 980, estado: 'ACTIVA', desde: '2025-03-01' }
    },
    {
      id: 'c2', nombre: 'Clínica Valdemar', cif: 'B26000002', sector: 'Salud',
      estado: 'ACTIVO', responsable: 'ana', etiquetas: [], favorito: false,
      fiscal: { razonSocial: 'Clínica Valdemar S.L.P.', direccion: 'Calle Bretón de los Herreros 9, 26001 Logroño', pais: 'España', divisa: 'EUR' },
      importeHabitual: 640,
      suscripcion: { plan: 'Soporte básico', cuota: 540, estado: 'ACTIVA', desde: '2024-11-01' }
    },
    {
      id: 'c3', nombre: 'Bodegas Lazcano', cif: 'B26000003', sector: 'Alimentación y bebidas',
      estado: 'ACTIVO', responsable: 'ana', etiquetas: ['Pago lento'], favorito: false,
      // Sin dirección fiscal: la emisión queda bloqueada (CU-21 FE-1).
      fiscal: { razonSocial: 'Bodegas Lazcano S.A.', direccion: '', pais: 'España', divisa: 'EUR' },
      importeHabitual: 2100,
      suscripcion: { plan: 'Mantenimiento mensual', cuota: 1750, estado: 'ACTIVA', desde: '2023-06-01' }
    },
    {
      id: 'c4', nombre: 'Estudio Oria Arquitectos', cif: 'B26000004', sector: 'Servicios profesionales',
      estado: 'ACTIVO', responsable: 'ana', etiquetas: [], favorito: false,
      fiscal: { razonSocial: 'Oria Arquitectura S.L.', direccion: 'Avenida de Portugal 31, 26001 Logroño', pais: 'España', divisa: 'EUR' },
      importeHabitual: 420,
      suscripcion: { plan: 'Soporte básico', cuota: 350, estado: 'PAUSADA', desde: '2025-09-01' }
    },
    {
      id: 'c5', nombre: 'Transportes Ebro Norte', cif: 'B26000005', sector: 'Logística',
      estado: 'ACTIVO', responsable: 'pablo', etiquetas: [], favorito: false,
      fiscal: { razonSocial: 'Transportes Ebro Norte S.L.', direccion: 'Carretera de Zaragoza km 4, 26006 Logroño', pais: 'España', divisa: 'EUR' },
      importeHabitual: 3600,
      suscripcion: { plan: 'Flota completa', cuota: 3200, estado: 'ACTIVA', desde: '2024-01-01' }
    },
    {
      id: 'c6', nombre: 'Hotel Murrieta', cif: 'B26000006', sector: 'Hostelería',
      estado: 'BAJA_SOLICITADA', responsable: 'pablo', etiquetas: [], favorito: false,
      fiscal: { razonSocial: 'Murrieta Hoteles S.L.', direccion: 'Calle Marqués de Murrieta 1, 26005 Logroño', pais: 'España', divisa: 'EUR' },
      importeHabitual: 890,
      suscripcion: { plan: 'Soporte básico', cuota: 760, estado: 'ACTIVA', desde: '2022-05-01' }
    }
  ],

  contactos: [
    { id: 'p1', cliente: 'c1', nombre: 'Luis Arnedo', rol: 'Facturación', email: 'luis@talleresarnedo.example', telefono: '600 100 101', idioma: 'es', consentimientoWhatsapp: true, activo: true },
    { id: 'p2', cliente: 'c1', nombre: 'Elena Marín', rol: 'Facturación', email: 'administracion@talleresarnedo.example', telefono: '600 100 102', idioma: 'es', consentimientoWhatsapp: false, activo: true },
    { id: 'p3', cliente: 'c1', nombre: 'Jorge Arnedo', rol: 'Gerencia', email: 'jorge@talleresarnedo.example', telefono: '600 100 103', idioma: 'es', consentimientoWhatsapp: false, activo: true },
    { id: 'p4', cliente: 'c2', nombre: 'Irene Valdemar', rol: 'Facturación', email: 'irene@clinicavaldemar.example', telefono: '600 200 201', idioma: 'es', consentimientoWhatsapp: true, activo: true },
    { id: 'p5', cliente: 'c3', nombre: 'Íñigo Lazcano', rol: 'Facturación', email: 'contabilidad@bodegaslazcano.example', telefono: '600 300 301', idioma: 'es', consentimientoWhatsapp: false, activo: true },
    { id: 'p6', cliente: 'c4', nombre: 'Nerea Oria', rol: 'Facturación', email: 'nerea@oria.example', telefono: '600 400 401', idioma: 'es', consentimientoWhatsapp: true, activo: true },
    { id: 'p7', cliente: 'c5', nombre: 'Raúl Pascual', rol: 'Facturación', email: 'facturas@ebronorte.example', telefono: '600 500 501', idioma: 'es', consentimientoWhatsapp: false, activo: true, persona: 'per-raul' },
    // La misma persona figura en dos empresas (A-10): sirve para probar el alcance PERSONA de CU-54.
    { id: 'p9', cliente: 'c1', nombre: 'Raúl Pascual', rol: 'Gerencia', email: 'raul.pascual@talleresarnedo.example', telefono: '600 500 501', idioma: 'es', consentimientoWhatsapp: false, activo: true, persona: 'per-raul' },
    { id: 'p8', cliente: 'c6', nombre: 'Sara Murrieta', rol: 'Facturación', email: 'sara@hotelmurrieta.example', telefono: '600 600 601', idioma: 'es', consentimientoWhatsapp: false, activo: true }
  ],

  facturas: [
    {
      id: 'f1', numero: 'F-2026-0141', cliente: 'c1', estado: 'EMITIDA', estadoEntrega: 'PARCIAL',
      fechaEmision: '2026-12-01', vencimiento: '2026-12-31', categoria: 'Mantenimiento', centroCoste: 'Taller',
      lineas: [{ concepto: 'Mantenimiento mensual de diciembre', cantidad: 1, precio: 980, descuento: 0, iva: 21 }],
      cobrado: 0, incidenciaAbierta: true, creadaPor: 'ana'
    },
    {
      id: 'f2', numero: 'F-2026-0138', cliente: 'c2', estado: 'VENCIDA', estadoEntrega: 'ENTREGADA',
      fechaEmision: '2026-11-01', vencimiento: '2026-12-01', categoria: 'Soporte', centroCoste: 'General',
      lineas: [{ concepto: 'Soporte básico de noviembre', cantidad: 1, precio: 540, descuento: 0, iva: 21 }],
      cobrado: 0, incidenciaAbierta: false, creadaPor: 'ana'
    },
    {
      id: 'f3', numero: 'F-2026-0142', cliente: 'c2', estado: 'EMITIDA', estadoEntrega: 'ENTREGADA',
      fechaEmision: '2026-12-01', vencimiento: '2026-12-15', categoria: 'Soporte', centroCoste: 'General',
      lineas: [{ concepto: 'Soporte básico de diciembre', cantidad: 1, precio: 540, descuento: 0, iva: 21 }],
      cobrado: 0, incidenciaAbierta: false, creadaPor: 'ana'
    },
    {
      id: 'f4', numero: 'F-2026-0139', cliente: 'c4', estado: 'PAGADA', estadoEntrega: 'ENTREGADA',
      fechaEmision: '2026-11-01', vencimiento: '2026-12-01', categoria: 'Soporte', centroCoste: 'General',
      lineas: [{ concepto: 'Soporte básico de noviembre', cantidad: 1, precio: 350, descuento: 0, iva: 21 }],
      cobrado: 423.5, incidenciaAbierta: false, creadaPor: 'ana'
    },
    {
      id: 'f5', numero: null, cliente: 'c1', estado: 'PENDIENTE_APROBACION', estadoEntrega: null,
      fechaEmision: null, vencimiento: null, categoria: 'Proyecto', centroCoste: 'Taller',
      lineas: [
        { concepto: 'Revisión anual de compresores', cantidad: 4, precio: 820, descuento: 0, iva: 21 },
        { concepto: 'Desplazamiento técnico', cantidad: 1, precio: 120, descuento: 0, iva: 21 }
      ],
      cobrado: 0, incidenciaAbierta: false, creadaPor: 'ana'
    },
    {
      id: 'f6', numero: null, cliente: 'c3', estado: 'BORRADOR', estadoEntrega: null,
      fechaEmision: null, vencimiento: null, categoria: 'Mantenimiento', centroCoste: 'Bodega',
      lineas: [{ concepto: 'Ajuste de líneas de embotellado', cantidad: 1, precio: 1450, descuento: 0, iva: 21 }],
      cobrado: 0, incidenciaAbierta: false, creadaPor: 'ana'
    },
    {
      id: 'f7', numero: 'F-2026-0140', cliente: 'c5', estado: 'EMITIDA', estadoEntrega: 'ENTREGADA',
      fechaEmision: '2026-12-01', vencimiento: '2026-12-31', categoria: 'Flota', centroCoste: 'Logística',
      lineas: [{ concepto: 'Flota completa, diciembre', cantidad: 1, precio: 3200, descuento: 0, iva: 21 }],
      cobrado: 0, incidenciaAbierta: false, creadaPor: 'pablo'
    },
    {
      id: 'f8', numero: 'F-2026-0137', cliente: 'c6', estado: 'EMITIDA', estadoEntrega: 'ENTREGADA',
      fechaEmision: '2026-11-15', vencimiento: '2026-12-15', categoria: 'Soporte', centroCoste: 'General',
      lineas: [{ concepto: 'Soporte básico, segunda quincena', cantidad: 1, precio: 760, descuento: 0, iva: 21 }],
      cobrado: 0, incidenciaAbierta: false, creadaPor: 'pablo'
    }
  ],

  envios: [
    { id: 'e1', factura: 'f1', contacto: 'p1', tipo: 'Envío original', canal: 'Correo', destino: 'luis@talleresarnedo.example', fecha: '2026-12-01 09:02', resultado: 'FALLIDO', detalle: 'El buzón no existe' },
    { id: 'e2', factura: 'f1', contacto: 'p2', tipo: 'Envío original', canal: 'Correo', destino: 'administracion@talleresarnedo.example', fecha: '2026-12-01 09:02', resultado: 'ENTREGADO', detalle: '' },
    { id: 'e3', factura: 'f1', contacto: 'p1', tipo: 'Aviso', canal: 'WhatsApp (simulado)', destino: '600 100 101', fecha: '2026-12-01 09:05', resultado: 'ENVIADO', detalle: 'Aviso de que la factura no llegó por correo' },
    { id: 'e4', factura: 'f2', contacto: 'p4', tipo: 'Envío original', canal: 'Correo', destino: 'irene@clinicavaldemar.example', fecha: '2026-11-01 09:01', resultado: 'ENTREGADO', detalle: '' },
    { id: 'e5', factura: 'f3', contacto: 'p4', tipo: 'Envío original', canal: 'Correo', destino: 'irene@clinicavaldemar.example', fecha: '2026-12-01 09:01', resultado: 'ENTREGADO', detalle: '' },
    { id: 'e6', factura: 'f4', contacto: 'p6', tipo: 'Envío original', canal: 'Correo', destino: 'nerea@oria.example', fecha: '2026-11-01 09:03', resultado: 'ENTREGADO', detalle: '' },
    { id: 'e7', factura: 'f7', contacto: 'p7', tipo: 'Envío original', canal: 'Correo', destino: 'facturas@ebronorte.example', fecha: '2026-12-01 09:04', resultado: 'ENTREGADO', detalle: '' },
    { id: 'e8', factura: 'f8', contacto: 'p8', tipo: 'Envío original', canal: 'Correo', destino: 'sara@hotelmurrieta.example', fecha: '2026-11-15 09:00', resultado: 'ENTREGADO', detalle: '' }
  ],

  cobros: [
    {
      id: 'm1', fecha: '2026-12-09', importe: 653.4, referencia: 'TRANSF 0918 VALDEMAR', ordenante: 'Clínica Valdemar S.L.P.',
      estado: 'CON_DISCREPANCIA', motivo: 'Dos facturas del mismo cliente encajan con el importe',
      candidatas: ['f2', 'f3'], factura: null, comentario: ''
    },
    {
      id: 'm2', fecha: '2026-12-10', importe: 3500, referencia: '', ordenante: 'Transportes Ebro Norte S.L.',
      estado: 'CON_DISCREPANCIA', motivo: 'El cobro no trae referencia y el importe no coincide',
      candidatas: ['f7'], factura: null, comentario: ''
    },
    {
      id: 'm3', fecha: '2026-12-03', importe: 423.5, referencia: 'F-2026-0139', ordenante: 'Oria Arquitectura S.L.',
      estado: 'CONCILIADO', motivo: '', candidatas: ['f4'], factura: 'f4', comentario: 'Conciliado automáticamente: referencia e importe exactos'
    }
  ],

  // Correos que rebotan en la simulación del servicio de mensajería (CU-23).
  correosInvalidos: ['luis@talleresarnedo.example'],

  incidencias: [
    { id: 'i1', tipo: 'Fallo de entrega', cliente: 'c1', factura: 'f1', prioridad: 'ALTA', estado: 'ABIERTA', fecha: '2026-12-01', descripcion: 'El correo de Luis Arnedo rebotó (el buzón no existe). Los recordatorios de esta factura están en pausa.', resolucion: '' },
    { id: 'i2', tipo: 'Revisión', cliente: 'c3', factura: null, prioridad: 'MEDIA', estado: 'ABIERTA', fecha: '2026-10-02', descripcion: 'Falta la dirección fiscal nueva tras el traslado. Sin ella no se pueden emitir facturas.', resolucion: '' }
  ],

  eventosCobro: [
    { fecha: '2026-12-03 10:12', texto: 'Cobro F-2026-0139 de 423,50 € conciliado automáticamente' },
    { fecha: '2026-12-03 10:14', texto: 'Cobro con la referencia F-2026-0139 recibido otra vez: evento duplicado ignorado' },
    { fecha: '2026-12-09 11:40', texto: 'Cobro de 653,40 € retenido: dos facturas candidatas' },
    { fecha: '2026-12-10 08:15', texto: 'Cobro de 3.500,00 € retenido: sin referencia e importe distinto' }
  ],

  aprobaciones: [
    {
      id: 'a1', factura: 'f5', tipo: 'Emisión de factura', solicitante: 'ana', fecha: '2026-12-09',
      motivo: 'El total supera el umbral configurado', estado: 'PENDIENTE', comentario: ''
    }
  ],

  notificaciones: [
    { id: 'n1', para: 'ana', tipo: 'ALERTA', titulo: 'Factura F-2026-0141 entregada solo en parte', detalle: 'El correo de Luis Arnedo rebotó. Los recordatorios están en pausa.', enlace: '#/incidencias/i1', textoEnlace: 'Abrir incidencia', estado: 'NUEVA', fecha: '2026-12-01' },
    { id: 'n2', para: 'ana', tipo: 'ALERTA', titulo: 'Cobro de 653,40 € retenido', detalle: 'Dos facturas de Clínica Valdemar encajan con el importe.', enlace: '#/cobros/m1', textoEnlace: 'Abrir movimiento', estado: 'NUEVA', fecha: '2026-12-09' },
    { id: 'n3', para: 'ana', tipo: 'INFORMATIVA', titulo: 'Factura F-2026-0139 pagada', detalle: 'El cobro se concilió automáticamente.', enlace: '#/facturas/f4', textoEnlace: 'Ver factura', estado: 'NUEVA', fecha: '2026-12-03' },
    { id: 'n4', para: 'ADMINISTRACION', tipo: 'ALERTA', titulo: 'Cobro de 3.500,00 € sin referencia', detalle: 'No hay un responsable único para el cobro. Necesita revisión manual.', enlace: '#/cobros/m2', textoEnlace: 'Abrir movimiento', estado: 'NUEVA', fecha: '2026-12-10' },
    { id: 'n5', para: 'pablo', tipo: 'INFORMATIVA', titulo: 'Nueva solicitud de aprobación', detalle: 'Ana Ruiz pide aprobar una factura de Talleres Arnedo.', enlace: '#/aprobaciones', textoEnlace: 'Abrir aprobaciones', estado: 'NUEVA', fecha: '2026-12-09' }
  ],

  comentarios: [
    { id: 'k1', cliente: 'c1', autor: 'ana', fecha: '2026-11-20', texto: 'Prefieren recibir las facturas antes del día 5 para cuadrar su cierre.', restringido: false },
    { id: 'k2', cliente: 'c3', autor: 'pablo', fecha: '2026-10-02', texto: 'Pendiente de que nos confirmen la dirección fiscal nueva tras el traslado.', restringido: false }
  ],

  historial: [
    { cliente: 'c1', fecha: '2026-12-01', texto: 'Factura F-2026-0141 emitida' },
    { cliente: 'c1', fecha: '2026-11-20', texto: 'Comentario interno añadido por Ana Ruiz' },
    { cliente: 'c3', fecha: '2026-10-02', texto: 'Dirección fiscal eliminada a la espera de la nueva' },
    { cliente: 'c6', fecha: '2026-11-28', texto: 'Baja solicitada con fecha efectiva 31/12/2026' }
  ],

  siguienteNumero: 143
};
