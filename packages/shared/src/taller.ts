/**
 * Taller de mantención: registros de la planilla de trabajos y mantenciones programadas por
 * kilometraje (ver docs/decisiones.md §22).
 */

type Fecha = string;
type Nullable<T> = T | null;

/** Qué se registra: un equipo de Móviles, un equipo de terceros o algo que no es trabajo mecánico. */
export const OrigenTrabajoTaller = {
  FLOTA: 'FLOTA',
  EXTERNO: 'EXTERNO',
  TALLER: 'TALLER',
} as const;
export type OrigenTrabajoTaller = (typeof OrigenTrabajoTaller)[keyof typeof OrigenTrabajoTaller];

export const ORIGEN_TALLER_ETIQUETA: Record<OrigenTrabajoTaller, string> = {
  FLOTA: 'Equipo registrado en Móviles',
  EXTERNO: 'Equipo externo (no está en Móviles)',
  TALLER: 'Taller (licencia, permiso, festivo, servicios generales)',
};

export const EstadoTrabajoTaller = {
  PENDIENTE: 'PENDIENTE',
  EN_PROCESO: 'EN_PROCESO',
  FINALIZADO: 'FINALIZADO',
} as const;
export type EstadoTrabajoTaller = (typeof EstadoTrabajoTaller)[keyof typeof EstadoTrabajoTaller];

/** Centro de costo de lo que no es trabajo mecánico; el de un equipo es su patente. */
export const CENTRO_COSTO_TALLER = 'TALLER';
/** Cliente de un equipo que no es de las empresas socias. */
export const CLIENTE_TALLER_EXTERNO = 'EXTERNO';

// ───────────────────────────── Horas ─────────────────────────────

/** Minutos entre la hora de ingreso y la de salida de un mismo día; null si falta alguna. */
export function minutosTaller(
  ingreso: string | null | undefined,
  salida: string | null | undefined,
): number | null {
  if (!ingreso || !salida) return null;
  const aMinutos = (h: string) => {
    const [hh, mm] = h.split(':').map(Number);
    return hh! * 60 + mm!;
  };
  return aMinutos(salida) - aMinutos(ingreso);
}

/** Minutos como cantidad de horas con dos decimales (510 → 8,5). */
export function horasDecimales(minutos: number | null | undefined): number | null {
  return minutos === null || minutos === undefined ? null : Math.round((minutos / 60) * 100) / 100;
}

/** Cantidad de horas como duración (8,5 → "8:30"). */
export function formatearDuracion(horas: number | null | undefined): string {
  if (horas === null || horas === undefined) return '';
  const minutos = Math.round(horas * 60);
  return `${Math.floor(minutos / 60)}:${String(minutos % 60).padStart(2, '0')}`;
}

// ───────────────────────────── Mantención programada ─────────────────────────────

export const PARAMETROS_MANTENCION = {
  anioCorte: 'MANTENCION_ANIO_CORTE',
  kmAnteriores: 'MANTENCION_KM_ANTERIORES',
  kmDesdeCorte: 'MANTENCION_KM_DESDE_CORTE',
  kmAlerta: 'MANTENCION_KM_ALERTA',
} as const;

export interface ConfigMantencion {
  /** Los camiones de este año en adelante usan el intervalo largo. */
  anioCorte: number;
  /** Kilómetros entre mantenciones de los camiones anteriores al año de corte. */
  kmAnteriores: number;
  /** Kilómetros entre mantenciones de los camiones del año de corte en adelante. */
  kmDesdeCorte: number;
  /** Kilómetros de anticipación con que se avisa. */
  kmAlerta: number;
}

export const CONFIG_MANTENCION_POR_DEFECTO: ConfigMantencion = {
  anioCorte: 2022,
  kmAnteriores: 19_500,
  kmDesdeCorte: 39_500,
  kmAlerta: 500,
};

/** Lee la configuración desde Parámetros; un valor vacío o no numérico usa el valor por defecto. */
export function configMantencion(parametro: (clave: string) => string | null | undefined): ConfigMantencion {
  const leer = (clave: string, defecto: number) => {
    const n = Number(String(parametro(clave) ?? '').replace(/\./g, ''));
    return Number.isFinite(n) && n > 0 ? Math.round(n) : defecto;
  };
  const d = CONFIG_MANTENCION_POR_DEFECTO;
  return {
    anioCorte: leer(PARAMETROS_MANTENCION.anioCorte, d.anioCorte),
    kmAnteriores: leer(PARAMETROS_MANTENCION.kmAnteriores, d.kmAnteriores),
    kmDesdeCorte: leer(PARAMETROS_MANTENCION.kmDesdeCorte, d.kmDesdeCorte),
    kmAlerta: leer(PARAMETROS_MANTENCION.kmAlerta, d.kmAlerta),
  };
}

export const EstadoMantencion = {
  /** Ya se pasó del kilometraje de la mantención. */
  VENCIDA: 'VENCIDA',
  /** Faltan menos kilómetros que los de alerta. */
  PROXIMA: 'PROXIMA',
  AL_DIA: 'AL_DIA',
  /** Aún no se registra una mantención programada con kilometraje: no hay desde dónde contar. */
  SIN_REGISTRO: 'SIN_REGISTRO',
} as const;
export type EstadoMantencion = (typeof EstadoMantencion)[keyof typeof EstadoMantencion];

export const ESTADO_MANTENCION_ETIQUETA: Record<EstadoMantencion, string> = {
  VENCIDA: 'Vencida',
  PROXIMA: 'Próxima',
  AL_DIA: 'Al día',
  SIN_REGISTRO: 'Sin registro',
};

/** Kilómetros entre mantenciones según el año del camión; sin año se usa el intervalo corto. */
export function intervaloMantencion(anio: number | null | undefined, c: ConfigMantencion): number {
  return anio && anio >= c.anioCorte ? c.kmDesdeCorte : c.kmAnteriores;
}

export interface CalculoMantencion {
  intervaloKm: number;
  /** Kilometraje en que toca la próxima mantención. */
  proximaKm: number | null;
  /** Kilómetros que faltan; negativo si ya se pasó. */
  faltanKm: number | null;
  estado: EstadoMantencion;
}

/**
 * Próxima mantención de un camión: la última registrada más el intervalo de su año. El
 * kilometraje actual nunca se toma menor que el de la última mantención.
 */
export function calcularMantencion(
  datos: {
    anio: number | null | undefined;
    kmActual: number | null | undefined;
    ultimaMantencionKm: number | null | undefined;
  },
  c: ConfigMantencion,
): CalculoMantencion {
  const intervaloKm = intervaloMantencion(datos.anio, c);
  const ultima = datos.ultimaMantencionKm;
  if (ultima === null || ultima === undefined) {
    return { intervaloKm, proximaKm: null, faltanKm: null, estado: 'SIN_REGISTRO' };
  }
  const proximaKm = ultima + intervaloKm;
  const faltanKm = proximaKm - Math.max(datos.kmActual ?? ultima, ultima);
  return {
    intervaloKm,
    proximaKm,
    faltanKm,
    estado: faltanKm <= 0 ? 'VENCIDA' : faltanKm <= c.kmAlerta ? 'PROXIMA' : 'AL_DIA',
  };
}

const km = (n: number) => `${Math.abs(n).toLocaleString('es-CL')} km`;

/** Texto de la alerta de un camión; null si está al día o no hay desde dónde contar. */
export function textoAlertaMantencion(m: {
  patente: string;
  estado: EstadoMantencion;
  faltanKm: number | null;
  proximaKm: number | null;
}): string | null {
  if (m.faltanKm === null || m.proximaKm === null) return null;
  if (m.estado === 'VENCIDA') {
    return m.faltanKm === 0
      ? `${m.patente}: llegó al kilometraje de su mantención programada (${km(m.proximaKm)}).`
      : `${m.patente}: mantención programada vencida, se pasó por ${km(m.faltanKm)} (tocaba a los ${km(m.proximaKm)}).`;
  }
  if (m.estado === 'PROXIMA') {
    return `${m.patente}: faltan ${km(m.faltanKm)} para su mantención programada (a los ${km(m.proximaKm)}).`;
  }
  return null;
}

// ───────────────────────────── Contratos ─────────────────────────────

export interface TrabajoTallerInput {
  origen: OrigenTrabajoTaller;
  /** Fecha en que ingresa a taller. Un trabajo de varios días lleva un registro por día. */
  fecha: Fecha;
  /** N° de la orden de trabajo en papel; hay trabajos sin OT. */
  numeroOt?: Nullable<number>;
  movilId?: Nullable<number>;
  patenteExterna?: Nullable<string>;
  tipoExternoId?: Nullable<number>;
  conceptoId?: Nullable<number>;
  responsable?: Nullable<string>;
  kilometraje?: Nullable<number>;
  mecanicoId?: Nullable<number>;
  horaIngreso?: Nullable<string>;
  horaSalida?: Nullable<string>;
  fechaEntrega?: Nullable<Fecha>;
  tipoServicioId?: Nullable<number>;
  detalle?: Nullable<string>;
  estado: EstadoTrabajoTaller;
  /** Es la mantención programada del camión: desde su kilometraje se cuenta la siguiente. */
  mantencionProgramada?: boolean;
}

export interface TrabajoTallerDto {
  id: number;
  origen: OrigenTrabajoTaller;
  fecha: Fecha;
  numeroOt: Nullable<number>;
  /** Patente del equipo o TALLER. */
  centroCosto: string;
  /** Tipo de móvil del equipo o, si no es trabajo mecánico, el concepto. */
  equipo: Nullable<string>;
  /** Empresa socia dueña del equipo o EXTERNO; sin cliente si no es trabajo mecánico. */
  cliente: Nullable<string>;
  movilId: Nullable<number>;
  patenteExterna: Nullable<string>;
  tipoExternoId: Nullable<number>;
  conceptoId: Nullable<number>;
  responsable: Nullable<string>;
  kilometraje: Nullable<number>;
  mecanicoId: Nullable<number>;
  mecanico: Nullable<string>;
  horaIngreso: Nullable<string>;
  horaSalida: Nullable<string>;
  /** Diferencia entre salida e ingreso como duración (8:30). */
  totalHoras: Nullable<string>;
  /** La misma diferencia como número decimal (8,5). */
  horas: Nullable<number>;
  fechaEntrega: Nullable<Fecha>;
  tipoServicioId: Nullable<number>;
  tipoServicio: Nullable<string>;
  detalle: Nullable<string>;
  estado: EstadoTrabajoTaller;
  mantencionProgramada: boolean;
}

export interface MantencionProgramadaDto {
  movilId: number;
  patente: string;
  tipo: string;
  marca: Nullable<string>;
  modelo: Nullable<string>;
  anio: Nullable<number>;
  empresa: string;
  /** Conductor de la asignación vigente. */
  responsable: Nullable<string>;
  intervaloKm: number;
  kmActual: Nullable<number>;
  fechaKmActual: Nullable<Fecha>;
  /** De dónde salió el kilometraje actual, por ejemplo «Vale de combustible N° 000012». */
  origenKmActual: Nullable<string>;
  ultimaMantencionId: Nullable<number>;
  ultimaMantencionKm: Nullable<number>;
  ultimaMantencionFecha: Nullable<Fecha>;
  proximaKm: Nullable<number>;
  faltanKm: Nullable<number>;
  estado: EstadoMantencion;
  alerta: Nullable<string>;
}

export interface LecturaKilometrajeDto {
  fecha: Fecha;
  kilometraje: number;
  origen: string;
}

/** Historial de un equipo: sus trabajos de taller, las lecturas de kilometraje y su mantención. */
export interface HistorialEquipoDto {
  movilId: number;
  patente: string;
  tipo: string;
  marca: Nullable<string>;
  modelo: Nullable<string>;
  anio: Nullable<number>;
  empresa: string;
  responsable: Nullable<string>;
  /** Solo para camiones de las empresas socias. */
  mantencion: Nullable<MantencionProgramadaDto>;
  trabajos: TrabajoTallerDto[];
  lecturas: LecturaKilometrajeDto[];
}

/** Alertas de mantención para la página de inicio. */
export interface AlertasMantencionDto {
  vencidas: number;
  proximas: number;
  camiones: MantencionProgramadaDto[];
}
