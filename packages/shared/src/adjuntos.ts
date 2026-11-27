/**
 * Documentos que se adjuntan (foto o PDF) a la ficha de un conductor o de un móvil. Hay uno
 * vigente por tipo: subir otro lo reemplaza.
 */
export const DOCUMENTOS_ADJUNTOS = {
  Conductor: [
    { tipo: 'CARNET', titulo: 'Carnet de identidad' },
    { tipo: 'LICENCIA', titulo: 'Licencia de conducir' },
  ],
  Movil: [
    { tipo: 'PADRON', titulo: 'Padrón' },
    { tipo: 'PERMISO_CIRCULACION', titulo: 'Permiso de circulación' },
    { tipo: 'REVISION_TECNICA', titulo: 'Revisión técnica' },
    { tipo: 'CERTIFICADO_EMISIONES', titulo: 'Certificado de emisiones' },
    { tipo: 'SOAP', titulo: 'SOAP' },
  ],
} as const satisfies Record<string, readonly { tipo: string; titulo: string }[]>;

export type EntidadAdjunto = keyof typeof DOCUMENTOS_ADJUNTOS;
export const ENTIDADES_ADJUNTO = Object.keys(DOCUMENTOS_ADJUNTOS) as EntidadAdjunto[];

/** Tipos de archivo que se aceptan: fotos y PDF. */
export const MIME_ADJUNTO = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
/** Tamaño máximo de un adjunto. La web achica las fotos antes de subirlas. */
export const MAX_BYTES_ADJUNTO = 5 * 1024 * 1024;

/** Título de un tipo de documento de esa entidad, o null si no le corresponde. */
export function tituloAdjunto(entidad: string, tipo: string): string | null {
  const lista = (DOCUMENTOS_ADJUNTOS as Record<string, readonly { tipo: string; titulo: string }[]>)[entidad];
  return lista?.find((d) => d.tipo === tipo)?.titulo ?? null;
}

export interface AdjuntoDto {
  id: number;
  entidad: EntidadAdjunto;
  entidadId: number;
  tipo: string;
  titulo: string;
  nombre: string;
  mime: string;
  tamano: number;
  creadoEn: string;
}
