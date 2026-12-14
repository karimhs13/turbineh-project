export type EstadoFactura =
  | "BORRADOR" | "PENDIENTE_APROBACION" | "LISTA_PARA_EMITIR" | "EMITIDA" | "VENCIDA"
  | "PAGADA" | "ANULADA" | "RECTIFICADA" | "INCOBRABLE"
export type EstadoEntrega = "PENDIENTE" | "ENTREGADA" | "PARCIAL" | "FALLIDA"
export type EstadoCliente = "PENDIENTE_VALIDACION" | "ACTIVO" | "BAJA_SOLICITADA" | "INACTIVO" | "BLOQUEADO"

export interface Linea { concepto: string; cantidad: number; precio: number; iva: number }

export interface Cliente {
  id: string; nombre: string; cif: string; sector: string; pais: string; provincia: string
  responsable: string; estado: EstadoCliente; etiquetas: string[]; favorito: boolean
  divisa: string; plazo: number; razonSocial: string; direccion: string; importeHabitual: number
  suscripcion: { plan: string; cuota: number; estado: "ACTIVA" | "PAUSADA"; desde: string; pausa?: { motivo: string; desde: string; hasta: string } } | null
  tramo?: string; anonimizado?: boolean; baja?: { fecha: string; motivo: string }
  delegado?: { usuario: string; hasta: string }
  comentarios?: { fecha: string; usuario: string; texto: string; adjunto?: string }[]
  creado: string
}
export interface Contacto { id: string; cliente: string; nombre: string; rol: string; email: string; telefono: string; activo?: boolean }
export interface Factura {
  id: string; numero: string | null; cliente: string; estado: EstadoFactura; entrega: EstadoEntrega | null
  emision: string | null; vencimiento: string | null; lineas: Linea[]; cobrado: number; creadaPor: string
  recordatorios?: { estado: "EN_DISPUTA" | "SEGUIMIENTO_PAUSADO"; motivo: string; revision: string }
  origen?: string; presupuesto?: string; migrada?: boolean; pagadaEl?: string
  envios?: { fecha: string; destino: string; tipo: "Envío" | "Reintento"; resultado: "Entregado" | "Rebotado" }[]
}
export interface Cobro {
  id: string; fecha: string; importe: number; referencia: string; ordenante: string
  estado: "CON_DISCREPANCIA" | "CONCILIADO"; motivo: string; candidatas: string[]; factura: string | null
}
export type TipoAprobacion = "EMISION" | "RECTIFICACION" | "ANULACION" | "INCOBRABLE" | "CAMBIO_TARIFA"
export interface Aprobacion {
  id: string; factura: string; solicitante: string; fecha: string; motivo: string; estado: "PENDIENTE" | "APROBADA" | "RECHAZADA" | "CANCELADA"
  comentario?: string; tipo?: TipoAprobacion; aprobador?: string; detalle?: string; cliente?: string; importe?: number
}
export interface Incidencia {
  id: string; tipo: string; cliente: string; factura: string | null; prioridad: "ALTA" | "MEDIA" | "BAJA"
  estado: "ABIERTA" | "EN_REVISION" | "RESUELTA" | "CERRADA"; fecha: string; descripcion: string; resolucion?: string
}
export interface Aviso { id: string; para: string; tipo: "ALERTA" | "INFO"; titulo: string; detalle: string; enlace: string; leido: boolean; fecha: string }
export interface Vista { id: string; usuario: string; nombre: string; pantalla: string; query: string }

export type Rol = "Responsable" | "Administrador" | "Superadministrador"
export interface Usuario { id: string; nombre: string; email: string; rol: Rol; activo?: boolean; pausarRecordatorios?: boolean; resumenDiario?: boolean }
export interface Presupuesto { id: string; cliente: string; fecha: string; lineas: Linea[]; estado: "PENDIENTE" | "ACEPTADO" | "RECHAZADO"; evidencia?: string; factura?: string }
export interface Concepto { id: string; descripcion: string; precio: number; iva: number; activo: boolean }
export interface Categoria { id: string; nombre: string; activa: boolean }
export interface Tramo { id: string; nombre: string; desde: number; hasta: number | null; cuota: number }
export interface Revision { id: string; cliente: string; estado: "PENDIENTE" | "APROBADA" | "RECHAZADA"; facturacion?: number; fuente?: string; comentario?: string }
export interface Objetivo { id: string; tipo: "FACTURACION" | "COBRO"; periodo: "MENSUAL" | "ANUAL"; importe: number; historial: { fecha: string; usuario: string; importe: number }[] }
export interface Periodo { id: string; nombre: string; estado: "ABIERTO" | "CERRADO"; cerradoPor?: string; reapertura?: { motivo: string; solicitante: string } }
export interface Auditoria { id: string; fecha: string; usuario: string; accion: string; entidad: string; motivo: string; antes?: string; despues?: string }
export interface Plantilla { id: string; nombre: string; idioma: string; asunto: string; texto: string; versiones: { version: number; fecha: string; texto: string; asunto: string }[]; activa: number }
export interface Copia { id: string; fecha: string; estado: "VERIFICADA" | "DANADA" }
export interface Ejecucion { id: string; fecha: string; tarea: string; resultado: "CORRECTA" | "CON_ERRORES"; motivo: string }
export interface Regla { id: string; condicion: string; parametro: string; activa: boolean }

export interface Datos {
  config: { umbralAprobacion: number; hoy: string; siguienteNumero: number; plazoPago: number; recordatorios: string }
  emisor: { razonSocial: string; cif: string; direccion: string }
  usuarios: Usuario[]
  presupuestos: Presupuesto[]
  conceptos: Concepto[]
  categorias: Categoria[]
  tramos: Tramo[]
  revisiones: Revision[]
  objetivos: Objetivo[]
  periodos: Periodo[]
  auditoria: Auditoria[]
  plantillas: Plantilla[]
  copias: Copia[]
  ejecuciones: Ejecucion[]
  reglas: Regla[]
  festivos: string[]
  paquetes: { id: string; periodo: string; version: number; fecha: string }[]
  clientes: Cliente[]
  contactos: Contacto[]
  facturas: Factura[]
  cobros: Cobro[]
  aprobaciones: Aprobacion[]
  incidencias: Incidencia[]
  avisos: Aviso[]
  historial: { cliente: string; fecha: string; texto: string }[]
  exportaciones: { usuario: string; fecha: string; pantalla: string; filas: number; formato: string }[]
  vistas: Vista[]
}
