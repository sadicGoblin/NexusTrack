import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  CENTRO_COSTO_TALLER,
  CLIENTE_TALLER_EXTERNO,
  EstadoTrabajoTaller,
  formatearDuracion,
  GRUPOS_MOVIL,
  horasDecimales,
  minutosTaller,
  OrigenTrabajoTaller,
  type HistorialEquipoDto,
  type MantencionProgramadaDto,
  type TrabajoTallerDto,
  type TrabajoTallerInput,
  type UsuarioSesion,
} from '@nexustrack/shared';
import { RequierePermiso, UsuarioActual } from '../comun/decoradores.js';
import { FiltroFechasDto } from '../comun/dto.js';
import { invalido, noEncontrado } from '../comun/errores.js';
import { aFecha, aIso, rangoFechas } from '../comun/fechas.js';
import {
  Booleano,
  Entero,
  Fecha,
  Hora,
  Id,
  Opcion,
  Texto,
} from '../comun/validacion.js';
import { AuditoriaService } from '../comun/auditoria.service.js';
import { ReferenciasService } from '../comun/referencias.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { Prisma, TrabajoTaller } from '../generated/prisma/client.js';
import {
  lecturasKilometraje,
  mantencionesProgramadas,
  responsables,
} from './mantenciones.js';

class TrabajoTallerDtoIn implements TrabajoTallerInput {
  @Opcion('Tipo de registro', Object.values(OrigenTrabajoTaller))
  origen!: OrigenTrabajoTaller;
  @Fecha('Fecha') fecha!: string;
  @Entero('N° OT', { opcional: true, min: 1, max: 99_999_999 })
  numeroOt?: number | null;
  @Id('Equipo', { opcional: true }) movilId?: number | null;
  @Texto('Patente', { opcional: true, max: 10, mayusculas: true })
  patenteExterna?: string | null;
  @Id('Tipo de equipo', { opcional: true }) tipoExternoId?: number | null;
  @Id('Concepto', { opcional: true }) conceptoId?: number | null;
  @Texto('Responsable del equipo', {
    opcional: true,
    max: 120,
    mayusculas: true,
  })
  responsable?: string | null;
  @Entero('Kilometraje', { opcional: true, min: 0, max: 9_999_999 })
  kilometraje?: number | null;
  @Id('Mecánico', { opcional: true }) mecanicoId?: number | null;
  @Hora('Hora de ingreso', { opcional: true }) horaIngreso?: string | null;
  @Hora('Hora de salida', { opcional: true }) horaSalida?: string | null;
  @Fecha('Fecha real de entrega', { opcional: true })
  fechaEntrega?: string | null;
  @Id('Tipo de servicio', { opcional: true }) tipoServicioId?: number | null;
  @Texto('Detalle del servicio', { opcional: true, max: 4000 })
  detalle?: string | null;
  @Opcion('Estado', Object.values(EstadoTrabajoTaller))
  estado!: EstadoTrabajoTaller;
  @Booleano('Mantención programada', { opcional: true })
  mantencionProgramada?: boolean;
}

class FiltroTrabajos extends FiltroFechasDto {
  @Id('Equipo', { opcional: true }) movilId?: number;
  @Entero('N° OT', { opcional: true, min: 1 }) numeroOt?: number;
  @Opcion('Estado', Object.values(EstadoTrabajoTaller), { opcional: true })
  estado?: EstadoTrabajoTaller;
}

const include = {
  movil: { include: { tipo: true, empresa: { include: { categoria: true } } } },
  tipoExterno: true,
  concepto: true,
  mecanico: true,
  tipoServicio: true,
} satisfies Prisma.TrabajoTallerInclude;
type Fila = Prisma.TrabajoTallerGetPayload<{ include: typeof include }>;

/** Patente sin espacios, puntos ni guiones (DRXR59). */
const normalizarPatente = (p: string) =>
  p.toUpperCase().replace(/[^A-Z0-9]/g, '');

function aDto(t: Fila): TrabajoTallerDto {
  const socio = t.movil?.empresa.categoria.codigo === 'SOCIO';
  return {
    id: t.id,
    origen: t.origen,
    fecha: aIso(t.fecha)!,
    numeroOt: t.numeroOt,
    centroCosto: t.movil?.patente ?? t.patenteExterna ?? CENTRO_COSTO_TALLER,
    equipo:
      t.origen === 'TALLER'
        ? (t.concepto?.valor ?? null)
        : (t.movil?.tipo.valor ?? t.tipoExterno?.valor ?? null),
    cliente:
      t.origen === 'TALLER'
        ? null
        : socio
          ? t.movil!.empresa.razonSocial
          : CLIENTE_TALLER_EXTERNO,
    movilId: t.movilId,
    patenteExterna: t.patenteExterna,
    tipoExternoId: t.tipoExternoId,
    conceptoId: t.conceptoId,
    responsable: t.responsable,
    kilometraje: t.kilometraje,
    mecanicoId: t.mecanicoId,
    mecanico: t.mecanico?.valor ?? null,
    horaIngreso: t.horaIngreso,
    horaSalida: t.horaSalida,
    totalHoras: t.horas === null ? null : formatearDuracion(t.horas),
    horas: t.horas,
    fechaEntrega: aIso(t.fechaEntrega),
    tipoServicioId: t.tipoServicioId,
    tipoServicio: t.tipoServicio?.valor ?? null,
    detalle: t.detalle,
    estado: t.estado,
    mantencionProgramada: t.mantencionProgramada,
  };
}

@Injectable()
export class TallerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly refs: ReferenciasService,
  ) {}

  async listar(f: FiltroTrabajos): Promise<TrabajoTallerDto[]> {
    const filas = await this.prisma.trabajoTaller.findMany({
      where: {
        fecha: rangoFechas(f.desde, f.hasta),
        movilId: f.movilId,
        numeroOt: f.numeroOt,
        estado: f.estado,
      },
      include,
      orderBy: [{ fecha: 'desc' }, { horaIngreso: 'desc' }, { id: 'desc' }],
      take: 5000,
    });
    return filas.map(aDto);
  }

  async obtener(id: number): Promise<TrabajoTallerDto> {
    const t = await this.prisma.trabajoTaller.findUnique({
      where: { id },
      include,
    });
    if (!t) throw noEncontrado('El trabajo de taller');
    return aDto(t);
  }

  /** Valida el registro y deja solo los datos que corresponden a su origen. */
  private async preparar(
    tx: Tx,
    dto: TrabajoTallerDtoIn,
    antes?: TrabajoTaller,
  ) {
    const equipo = {
      movilId: null as number | null,
      patenteExterna: null as string | null,
      tipoExternoId: null as number | null,
      conceptoId: null as number | null,
    };
    let esCamion = false;

    if (dto.origen === 'FLOTA') {
      if (!dto.movilId) throw invalido('Seleccione el equipo.');
      const movil = await tx.movil.findUnique({
        where: { id: dto.movilId },
        include: { tipo: true },
      });
      if (!movil) throw invalido('El equipo seleccionado no existe.');
      if (!movil.activo && movil.id !== antes?.movilId)
        throw invalido(`El móvil ${movil.patente} está inactivo.`);
      esCamion = (GRUPOS_MOVIL.camion as readonly string[]).includes(
        movil.tipo.codigo ?? '',
      );
      equipo.movilId = movil.id;
    } else if (dto.origen === 'EXTERNO') {
      const patente = normalizarPatente(dto.patenteExterna ?? '');
      if (!patente) throw invalido('Indique la patente del equipo externo.');
      const registrado = await tx.movil.findUnique({ where: { patente } });
      if (registrado) {
        throw invalido(
          `La patente ${patente} está registrada en Móviles: elija «Equipo registrado en Móviles».`,
        );
      }
      await this.refs.catalogoOpcional(
        tx,
        dto.tipoExternoId,
        'TIPO_MOVIL',
        'Tipo de equipo',
        antes?.tipoExternoId,
      );
      equipo.patenteExterna = patente;
      equipo.tipoExternoId = dto.tipoExternoId ?? null;
    } else {
      if (!dto.conceptoId) throw invalido('Seleccione el concepto.');
      await this.refs.catalogo(
        tx,
        dto.conceptoId,
        'CONCEPTO_TALLER',
        'Concepto',
        antes?.conceptoId,
      );
      equipo.conceptoId = dto.conceptoId;
    }

    await this.refs.catalogoOpcional(
      tx,
      dto.mecanicoId,
      'MECANICO',
      'Mecánico',
      antes?.mecanicoId,
    );
    await this.refs.catalogoOpcional(
      tx,
      dto.tipoServicioId,
      'TIPO_SERVICIO_TALLER',
      'Tipo de servicio',
      antes?.tipoServicioId,
    );

    const minutos = minutosTaller(dto.horaIngreso, dto.horaSalida);
    if (dto.horaSalida && !dto.horaIngreso)
      throw invalido('Indique la hora de ingreso.');
    if (minutos !== null && minutos <= 0) {
      throw invalido(
        'La hora de salida debe ser posterior a la de ingreso. Si el trabajo sigue otro día, registre un nuevo ingreso con el mismo N° de OT.',
      );
    }
    if (dto.fechaEntrega && dto.fechaEntrega < dto.fecha) {
      throw invalido(
        'La fecha real de entrega no puede ser anterior a la fecha de ingreso.',
      );
    }

    const esEquipo = dto.origen !== 'TALLER';
    const mantencionProgramada = !!dto.mantencionProgramada;
    if (mantencionProgramada) {
      if (!esCamion) {
        throw invalido(
          'La mantención programada por kilometraje solo aplica a camiones registrados en Móviles.',
        );
      }
      if (dto.kilometraje === null || dto.kilometraje === undefined) {
        throw invalido(
          'Indique el kilometraje: desde él se cuenta la próxima mantención programada.',
        );
      }
    }

    return {
      origen: dto.origen,
      fecha: aFecha(dto.fecha)!,
      numeroOt: esEquipo ? (dto.numeroOt ?? null) : null,
      ...equipo,
      responsable: esEquipo ? (dto.responsable ?? null) : null,
      kilometraje: esEquipo ? (dto.kilometraje ?? null) : null,
      mecanicoId: dto.mecanicoId ?? null,
      horaIngreso: dto.horaIngreso ?? null,
      horaSalida: dto.horaSalida ?? null,
      horas: horasDecimales(minutos),
      fechaEntrega: aFecha(dto.fechaEntrega),
      tipoServicioId: dto.tipoServicioId ?? null,
      detalle: dto.detalle ?? null,
      estado: dto.estado,
      mantencionProgramada,
    };
  }

  async crear(
    dto: TrabajoTallerDtoIn,
    u: UsuarioSesion,
  ): Promise<TrabajoTallerDto> {
    return this.prisma.$transaction(async (tx) => {
      const datos = await this.preparar(tx, dto);
      // Sin responsable, se propone el conductor de la asignación vigente del equipo.
      if (datos.movilId && !datos.responsable) {
        datos.responsable =
          (await responsables(tx, [datos.movilId])).get(datos.movilId) ?? null;
      }
      const t = await tx.trabajoTaller.create({
        data: { ...datos, creadoPorId: u.id, actualizadoPorId: u.id },
        include,
      });
      await this.auditoria.registrar(tx, {
        entidad: 'TrabajoTaller',
        entidadId: t.id,
        accion: 'CREAR',
        usuarioId: u.id,
        cambios: this.auditoria.instantanea(t),
      });
      return aDto(t);
    });
  }

  async actualizar(
    id: number,
    dto: TrabajoTallerDtoIn,
    u: UsuarioSesion,
  ): Promise<TrabajoTallerDto> {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.trabajoTaller.findUnique({ where: { id } });
      if (!antes) throw noEncontrado('El trabajo de taller');
      const datos = await this.preparar(tx, dto, antes);
      const t = await tx.trabajoTaller.update({
        where: { id },
        data: { ...datos, actualizadoPorId: u.id },
        include,
      });
      await this.auditoria.registrar(tx, {
        entidad: 'TrabajoTaller',
        entidadId: id,
        accion: 'EDITAR',
        usuarioId: u.id,
        cambios: this.auditoria.diferencias(antes, t),
      });
      return aDto(t);
    });
  }

  async eliminar(id: number, u: UsuarioSesion): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const t = await tx.trabajoTaller.findUnique({ where: { id } });
      if (!t) throw noEncontrado('El trabajo de taller');
      await tx.trabajoTaller.delete({ where: { id } });
      await this.auditoria.registrar(tx, {
        entidad: 'TrabajoTaller',
        entidadId: id,
        accion: 'ELIMINAR',
        usuarioId: u.id,
        cambios: this.auditoria.instantanea(t),
      });
    });
  }

  mantenciones(): Promise<MantencionProgramadaDto[]> {
    return mantencionesProgramadas(this.prisma);
  }

  /** Historial de un móvil: sus trabajos de taller, lecturas de kilometraje y mantención. */
  async historial(movilId: number): Promise<HistorialEquipoDto> {
    const movil = await this.prisma.movil.findUnique({
      where: { id: movilId },
      include: { tipo: true, empresa: true },
    });
    if (!movil) throw noEncontrado('El móvil');
    const [trabajos, lecturas, mantencion, conductores] = await Promise.all([
      this.prisma.trabajoTaller.findMany({
        where: { movilId },
        include,
        orderBy: [{ fecha: 'desc' }, { horaIngreso: 'desc' }, { id: 'desc' }],
        take: 5000,
      }),
      lecturasKilometraje(this.prisma, movilId),
      mantencionesProgramadas(this.prisma, [movilId]),
      responsables(this.prisma, [movilId]),
    ]);
    return {
      movilId: movil.id,
      patente: movil.patente,
      tipo: movil.tipo.valor,
      marca: movil.marca,
      modelo: movil.modelo,
      anio: movil.anio,
      empresa: movil.empresa.razonSocial,
      responsable: conductores.get(movilId) ?? null,
      mantencion: mantencion[0] ?? null,
      trabajos: trabajos.map(aDto),
      lecturas,
    };
  }
}

@ApiTags('Taller')
@Controller('taller')
export class TallerController {
  constructor(private readonly servicio: TallerService) {}

  @Get('trabajos') listar(@Query() f: FiltroTrabajos) {
    return this.servicio.listar(f);
  }

  @Get('trabajos/:id') obtener(@Param('id', ParseIntPipe) id: number) {
    return this.servicio.obtener(id);
  }

  @RequierePermiso('editarTaller')
  @Post('trabajos')
  crear(@Body() dto: TrabajoTallerDtoIn, @UsuarioActual() u: UsuarioSesion) {
    return this.servicio.crear(dto, u);
  }

  @RequierePermiso('editarTaller')
  @Put('trabajos/:id')
  actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: TrabajoTallerDtoIn,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.servicio.actualizar(id, dto, u);
  }

  @RequierePermiso('eliminar')
  @Delete('trabajos/:id')
  @HttpCode(204)
  eliminar(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.servicio.eliminar(id, u);
  }

  @Get('mantenciones') mantenciones() {
    return this.servicio.mantenciones();
  }

  @Get('equipos/:id') historial(@Param('id', ParseIntPipe) id: number) {
    return this.servicio.historial(id);
  }
}

@Module({ controllers: [TallerController], providers: [TallerService] })
export class TallerModule {}
