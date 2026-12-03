import {
  calcularMantencion,
  configMantencion,
  GRUPOS_MOVIL,
  textoAlertaMantencion,
  type LecturaKilometrajeDto,
  type MantencionProgramadaDto,
} from '@nexustrack/shared';
import { aIso } from '../comun/fechas.js';
import type { Tx } from '../prisma/prisma.service.js';

const correlativo = (n: number) => String(n).padStart(6, '0');

/** Conductor de la asignación vigente de cada móvil, sea el camión o uno de sus remolques. */
export async function responsables(
  tx: Tx,
  movilIds: number[],
): Promise<Map<number, string>> {
  const porMovil = new Map<number, string>();
  if (!movilIds.length) return porMovil;
  const asignaciones = await tx.asignacion.findMany({
    where: {
      fechaTermino: null,
      conductorId: { not: null },
      OR: [
        { camionId: { in: movilIds } },
        { chasisId: { in: movilIds } },
        { thermoId: { in: movilIds } },
        { plataformaId: { in: movilIds } },
      ],
    },
    include: { conductor: true },
    orderBy: { fechaAsignacion: 'asc' },
  });
  for (const a of asignaciones) {
    for (const id of [a.camionId, a.chasisId, a.thermoId, a.plataformaId]) {
      if (id && a.conductor) porMovil.set(id, a.conductor.nombre);
    }
  }
  return porMovil;
}

/** Lecturas de kilometraje de un móvil, de la más reciente a la más antigua. */
export async function lecturasKilometraje(
  tx: Tx,
  movilId: number,
  maximo = 200,
): Promise<LecturaKilometrajeDto[]> {
  const [vales, trabajos] = await Promise.all([
    tx.valeCombustible.findMany({
      where: {
        camionId: movilId,
        estado: 'EMITIDO',
        kilometraje: { not: null },
      },
      select: { numero: true, fechaEntrega: true, kilometraje: true },
      orderBy: [{ fechaEntrega: 'desc' }, { numero: 'desc' }],
      take: maximo,
    }),
    tx.trabajoTaller.findMany({
      where: { movilId, kilometraje: { not: null } },
      select: {
        id: true,
        fecha: true,
        kilometraje: true,
        numeroOt: true,
        mantencionProgramada: true,
      },
      orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
      take: maximo,
    }),
  ]);
  const lecturas: (LecturaKilometrajeDto & { desempate: number })[] = [
    ...vales.map((v) => ({
      fecha: aIso(v.fechaEntrega)!,
      kilometraje: v.kilometraje!,
      origen: `Vale de combustible N° ${correlativo(v.numero)}`,
      desempate: 0,
    })),
    ...trabajos.map((t) => ({
      fecha: aIso(t.fecha)!,
      kilometraje: t.kilometraje!,
      origen: origenTaller(t),
      desempate: 1,
    })),
  ];
  lecturas.sort(
    (a, b) =>
      b.fecha.localeCompare(a.fecha) ||
      b.kilometraje - a.kilometraje ||
      a.desempate - b.desempate,
  );
  return lecturas
    .slice(0, maximo)
    .map(({ fecha, kilometraje, origen }) => ({ fecha, kilometraje, origen }));
}

function origenTaller(t: {
  numeroOt: number | null;
  mantencionProgramada: boolean;
}): string {
  const que = t.mantencionProgramada ? 'Mantención programada' : 'Taller';
  return t.numeroOt ? `${que} · OT ${t.numeroOt}` : que;
}

/**
 * Mantención programada de los camiones de las empresas socias: kilometraje actual (la lectura
 * más reciente entre los vales de combustible y el taller), última mantención registrada y
 * cuánto falta para la siguiente. Con `movilIds` se limita a esos camiones.
 */
export async function mantencionesProgramadas(
  tx: Tx,
  movilIds?: number[],
): Promise<MantencionProgramadaDto[]> {
  const camiones = await tx.movil.findMany({
    where: {
      id: movilIds ? { in: movilIds } : undefined,
      activo: true,
      tipo: { codigo: { in: [...GRUPOS_MOVIL.camion] } },
      empresa: { categoria: { codigo: 'SOCIO' } },
    },
    include: { tipo: true, empresa: true },
    orderBy: { patente: 'asc' },
  });
  if (!camiones.length) return [];
  const ids = camiones.map((c) => c.id);

  // Una consulta tras otra: dentro de una transacción comparten la misma conexión.
  const parametros = await tx.parametro.findMany({
    where: { clave: { startsWith: 'MANTENCION_' } },
  });
  const vales = await tx.valeCombustible.findMany({
    where: {
      camionId: { in: ids },
      estado: 'EMITIDO',
      kilometraje: { not: null },
    },
    select: {
      camionId: true,
      numero: true,
      fechaEntrega: true,
      kilometraje: true,
    },
    orderBy: [{ fechaEntrega: 'desc' }, { numero: 'desc' }],
    distinct: ['camionId'],
  });
  const trabajos = await tx.trabajoTaller.findMany({
    where: { movilId: { in: ids }, kilometraje: { not: null } },
    select: {
      id: true,
      movilId: true,
      fecha: true,
      kilometraje: true,
      numeroOt: true,
      mantencionProgramada: true,
    },
    orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
  });
  const conductores = await responsables(tx, ids);
  const config = configMantencion(
    (clave) => parametros.find((p) => p.clave === clave)?.valor,
  );
  const valePorCamion = new Map(vales.map((v) => [v.camionId, v]));
  const ultimoTaller = new Map<number, (typeof trabajos)[number]>();
  const ultimaMantencion = new Map<number, (typeof trabajos)[number]>();
  for (const t of trabajos) {
    if (!ultimoTaller.has(t.movilId!)) ultimoTaller.set(t.movilId!, t);
    if (t.mantencionProgramada && !ultimaMantencion.has(t.movilId!))
      ultimaMantencion.set(t.movilId!, t);
  }

  return camiones.map((c) => {
    const vale = valePorCamion.get(c.id);
    const taller = ultimoTaller.get(c.id);
    const mantencion = ultimaMantencion.get(c.id);
    // Kilometraje actual: la lectura de fecha más reciente; a igual fecha, la del vale.
    const usarTaller =
      !!taller && (!vale || aIso(taller.fecha)! > aIso(vale.fechaEntrega)!);
    const actual = usarTaller
      ? {
          km: taller.kilometraje!,
          fecha: aIso(taller.fecha)!,
          origen: origenTaller(taller),
        }
      : vale
        ? {
            km: vale.kilometraje!,
            fecha: aIso(vale.fechaEntrega)!,
            origen: `Vale de combustible N° ${correlativo(vale.numero)}`,
          }
        : null;
    const calculo = calcularMantencion(
      {
        anio: c.anio,
        kmActual: actual?.km,
        ultimaMantencionKm: mantencion?.kilometraje,
      },
      config,
    );
    return {
      movilId: c.id,
      patente: c.patente,
      tipo: c.tipo.valor,
      marca: c.marca,
      modelo: c.modelo,
      anio: c.anio,
      empresa: c.empresa.razonSocial,
      responsable: conductores.get(c.id) ?? null,
      intervaloKm: calculo.intervaloKm,
      kmActual: actual?.km ?? null,
      fechaKmActual: actual?.fecha ?? null,
      origenKmActual: actual?.origen ?? null,
      ultimaMantencionId: mantencion?.id ?? null,
      ultimaMantencionKm: mantencion?.kilometraje ?? null,
      ultimaMantencionFecha: aIso(mantencion?.fecha),
      proximaKm: calculo.proximaKm,
      faltanKm: calculo.faltanKm,
      estado: calculo.estado,
      alerta: textoAlertaMantencion({
        patente: c.patente,
        estado: calculo.estado,
        faltanKm: calculo.faltanKm,
        proximaKm: calculo.proximaKm,
      }),
    };
  });
}

/** Aviso de mantención de un camión, si está próxima o vencida; null en cualquier otro caso. */
export async function alertaMantencion(
  tx: Tx,
  camionId: number,
): Promise<string | null> {
  return (await mantencionesProgramadas(tx, [camionId]))[0]?.alerta ?? null;
}
