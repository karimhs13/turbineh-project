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
  suscripcion: { plan: string; cuota: number; estado: "ACTIVA" | "PAUSADA"; desde: string } | null
  creado: string
}
export interface Contacto { id: string; cliente: string; nombre: string; rol: string; email: string; telefono: string }
export interface Factura {
  id: string; numero: string | null; cliente: string; estado: EstadoFactura; entrega: EstadoEntrega | null
  emision: string | null; vencimiento: string | null; lineas: Linea[]; cobrado: number; creadaPor: string
}
export interface Cobro {
  id: string; fecha: string; importe: number; referencia: string; ordenante: string
  estado: "CON_DISCREPANCIA" | "CONCILIADO"; motivo: string; candidatas: string[]; factura: string | null
}
export interface Aprobacion { id: string; factura: string; solicitante: string; fecha: string; motivo: string; estado: "PENDIENTE" | "APROBADA" | "RECHAZADA"; comentario?: string }
export interface Incidencia {
  id: string; tipo: string; cliente: string; factura: string | null; prioridad: "ALTA" | "MEDIA" | "BAJA"
  estado: "ABIERTA" | "EN_REVISION" | "RESUELTA" | "CERRADA"; fecha: string; descripcion: string; resolucion?: string
}
export interface Aviso { id: string; para: string; tipo: "ALERTA" | "INFO"; titulo: string; detalle: string; enlace: string; leido: boolean; fecha: string }
export interface Vista { id: string; usuario: string; nombre: string; pantalla: string; query: string }

export interface Datos {
  config: { umbralAprobacion: number; hoy: string; siguienteNumero: number }
  usuarios: { id: string; nombre: string; email: string; rol: "Responsable" | "Administrador" }[]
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
