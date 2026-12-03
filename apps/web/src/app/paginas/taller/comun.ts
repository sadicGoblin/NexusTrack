import {
  ESTADO_MANTENCION_ETIQUETA,
  type EstadoMantencion,
  type TrabajoTallerDto,
} from '@nexustrack/shared';
import type { ColumnaTabla, SeveridadEtiqueta } from '../../compartido/tabla/tabla-datos';

/** Columnas de un trabajo de taller, en el orden de la planilla del taller. */
export const COLUMNAS_TRABAJOS: ColumnaTabla[] = [
  { campo: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
  { campo: 'kilometraje', titulo: 'Kilometraje', tipo: 'numero' },
  { campo: 'numeroOt', titulo: 'N° OT', filtro: 'numero', ancho: '6rem' },
  { campo: 'centroCosto', titulo: 'Centro de costo', filtro: 'lista' },
  { campo: 'equipo', titulo: 'Equipo', filtro: 'lista' },
  { campo: 'cliente', titulo: 'Cliente', filtro: 'lista', ancho: '13rem' },
  { campo: 'responsable', titulo: 'Responsable del equipo', filtro: 'lista', ancho: '13rem' },
  { campo: 'mecanico', titulo: 'Mecánico', filtro: 'lista' },
  { campo: 'horaIngreso', titulo: 'Hora ingreso' },
  { campo: 'horaSalida', titulo: 'Hora salida' },
  { campo: 'totalHoras', titulo: 'Total horas' },
  { campo: 'horas', titulo: 'Cantidad de horas', tipo: 'decimal', decimales: 2 },
  { campo: 'fechaEntrega', titulo: 'Fecha real entrega', tipo: 'fecha' },
  { campo: 'tipoServicio', titulo: 'Tipo de servicio', filtro: 'lista' },
  { campo: 'detalle', titulo: 'Detalle del servicio', ancho: '22rem' },
  { campo: 'estado', titulo: 'Status', tipo: 'estado' },
  { campo: 'mantencionProgramada', titulo: 'Mant. programada', tipo: 'booleano', oculta: true },
];

/** Total de horas de las filas visibles. */
export const totalesTrabajos = (filas: TrabajoTallerDto[]): Record<string, unknown> => ({
  horas: Math.round(filas.reduce((s, f) => s + (f.horas ?? 0), 0) * 100) / 100,
});

const SEVERIDAD_MANTENCION: Record<EstadoMantencion, SeveridadEtiqueta> = {
  VENCIDA: 'danger',
  PROXIMA: 'warn',
  AL_DIA: 'success',
  SIN_REGISTRO: 'secondary',
};

export const severidadMantencion = (estado: EstadoMantencion): SeveridadEtiqueta =>
  SEVERIDAD_MANTENCION[estado];

/** Color de la etiqueta a partir de su texto (lo que muestra la grilla). */
export function severidadEtiquetaMantencion(etiqueta: string): SeveridadEtiqueta {
  const estado = (Object.keys(ESTADO_MANTENCION_ETIQUETA) as EstadoMantencion[]).find(
    (e) => ESTADO_MANTENCION_ETIQUETA[e] === etiqueta,
  );
  return estado ? SEVERIDAD_MANTENCION[estado] : 'secondary';
}

const numero = (n: number) => Math.abs(n).toLocaleString('es-CL');

/** «Faltan 320 km», «Pasada por 1.200 km» o vacío si no hay desde dónde contar. */
export function textoFaltan(faltanKm: number | null): string {
  if (faltanKm === null) return '';
  if (faltanKm > 0) return `Faltan ${numero(faltanKm)} km`;
  return faltanKm === 0 ? 'Toca ahora' : `Pasada por ${numero(faltanKm)} km`;
}
