import { ESTADOS_RETIRO_ACTIVOS, type TipoConductor } from '@nexustrack/shared';
import { conflicto, invalido } from '../comun/errores.js';
import type { Tx } from '../prisma/prisma.service.js';
import { etiquetaEstado } from './retiro.mapper.js';

/**
 * Un flete se cierra con un solo documento, según quién lo hizo: la rendición de un conductor de
 * la casa o el aviso de recepción de guías de un fletero. Ambos cierran la orden de retiro (y su
 * orden de carga, si tiene) y, al anularse o eliminarse, la dejan como estaba.
 */
const DOCUMENTO: Record<TipoConductor, string> = {
  TRABAJADOR: 'rendición',
  TERCERO: 'aviso de recepción de guías',
};

/**
 * Valida que la orden de retiro se pueda cerrar con el documento de ese tipo de conductor y
 * devuelve la orden con su orden de carga vigente (si tiene).
 */
export async function fleteParaCerrar(
  tx: Tx,
  ordenRetiroId: number,
  tipoConductor: TipoConductor,
) {
  const retiro = await tx.ordenRetiro.findUnique({
    where: { id: ordenRetiroId },
    include: {
      conductor: true,
      depositoRetiro: true,
      ordenesCarga: {
        where: { estado: { not: 'ANULADA' } },
        include: { _count: { select: { guias: true } } },
      },
      rendiciones: { where: { estado: 'EMITIDO' }, select: { numero: true } },
      avisosRecepcion: {
        where: { estado: 'EMITIDO' },
        select: { numero: true },
      },
    },
  });
  if (!retiro) throw invalido('La orden de retiro seleccionada no existe.');
  const documento = DOCUMENTO[tipoConductor];
  const carga = retiro.ordenesCarga[0] ?? null;
  // Primero lo más preciso: el documento que ya la cerró.
  if (retiro.rendiciones.length)
    throw conflicto(
      `La orden de retiro N° ${retiro.numero} ya tiene la rendición N° ${retiro.rendiciones[0].numero}.`,
    );
  if (retiro.avisosRecepcion.length)
    throw conflicto(
      `La orden de retiro N° ${retiro.numero} ya tiene el aviso de recepción N° ${retiro.avisosRecepcion[0].numero}.`,
    );
  if (carga && carga.estado !== 'ABIERTA') {
    throw conflicto(
      `La orden de carga N° ${carga.numero} no admite ${documento} (${etiquetaEstado(carga.estado).toLowerCase()}).`,
    );
  }
  if (!ESTADOS_RETIRO_ACTIVOS.includes(retiro.estado)) {
    throw conflicto(
      `La orden de retiro N° ${retiro.numero} no admite ${documento} (${etiquetaEstado(retiro.estado).toLowerCase()}).`,
    );
  }
  if (retiro.conductor.tipo !== tipoConductor) {
    throw conflicto(
      retiro.conductor.tipo === 'TERCERO'
        ? `${retiro.conductor.nombre} es un conductor tercero: los fleteros no rinden gastos, entregan el aviso de recepción de guías.`
        : `${retiro.conductor.nombre} es conductor de la casa: su flete se cierra con una rendición, no con un aviso de recepción de guías.`,
    );
  }
  if (carga && !carga._count.guias)
    throw conflicto(
      `Registre las guías de la orden de carga N° ${carga.numero} antes de emitir ${tipoConductor === 'TERCERO' ? 'el aviso' : 'la rendición'}.`,
    );
  return { retiro, carga };
}

/** Orden de retiro cerrada y orden de carga (si tiene) rendida. */
export async function cerrarFlete(
  tx: Tx,
  ordenRetiroId: number,
  ordenCargaId: number | null,
  usuarioId: number,
): Promise<void> {
  if (ordenCargaId) {
    await tx.ordenCarga.update({
      where: { id: ordenCargaId },
      data: { estado: 'RENDIDA', actualizadoPorId: usuarioId },
    });
  }
  await tx.ordenRetiro.update({
    where: { id: ordenRetiroId },
    data: { estado: 'CERRADA', actualizadoPorId: usuarioId },
  });
}

/**
 * Al anular o eliminar el documento que cerró el flete, sus órdenes vuelven al estado anterior: la
 * de carga queda abierta y la de retiro, con carga o abierta según tenga orden de carga.
 */
export async function reabrirFlete(
  tx: Tx,
  doc: { ordenRetiroId: number | null; ordenCargaId: number | null },
  usuarioId: number,
): Promise<void> {
  if (!doc.ordenRetiroId) return;
  if (doc.ordenCargaId) {
    await tx.ordenCarga.updateMany({
      where: { id: doc.ordenCargaId, estado: 'RENDIDA' },
      data: { estado: 'ABIERTA', actualizadoPorId: usuarioId },
    });
  }
  const conCarga = await tx.ordenCarga.count({
    where: { ordenRetiroId: doc.ordenRetiroId, estado: { not: 'ANULADA' } },
  });
  await tx.ordenRetiro.updateMany({
    where: { id: doc.ordenRetiroId, estado: 'CERRADA' },
    data: {
      estado: conCarga ? 'CON_CARGA' : 'ABIERTA',
      actualizadoPorId: usuarioId,
    },
  });
}
