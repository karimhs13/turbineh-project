import { z } from 'zod';

/** Enums exactos del UML del Módulo 4 compartidos por `invoices.ts` y `quotes.ts` (sin dependencias circulares). */

export const EstadoFacturaSchema = z.enum(
  ['BORRADOR', 'PENDIENTE_APROBACION', 'LISTA_PARA_EMITIR', 'EMITIDA', 'VENCIDA', 'PAGADA', 'ANULADA', 'RECTIFICADA', 'INCOBRABLE'],
  { error: 'Seleccione un estado de factura válido.' },
);
export const EstadoEntregaSchema = z.enum(['PENDIENTE', 'ENTREGADA', 'PARCIAL', 'FALLIDA'], {
  error: 'Seleccione un estado de entrega válido.',
});
export const TipoFacturaSchema = z.enum(['RECURRENTE', 'PUNTUAL', 'MIGRADA'], { error: 'Seleccione un tipo de factura válido.' });
