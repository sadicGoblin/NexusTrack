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
  StreamableFile,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  EstadoOrdenRetiro,
  MAX_PLANTAS_INTERPLANTA,
  maxPlantasCarga,
  type FormatoExportacion,
  type OrdenRetiroDto,
  type OrdenRetiroInput,
  tienePermiso,
  type UsuarioSesion,
} from '@nexustrack/shared';
import { RequierePermiso, UsuarioActual } from '../comun/decoradores.js';
import { AnularDto, FiltroFechasDto } from '../comun/dto.js';
import {
  conflicto,
  enumerar,
  invalido,
  noEncontrado,
} from '../comun/errores.js';
import { aFecha, rangoFechas } from '../comun/fechas.js';
import {
  Booleano,
  Fecha,
  Hora,
  Id,
  Ids,
  Opcion,
  Texto,
} from '../comun/validacion.js';
import { AuditoriaService } from '../comun/auditoria.service.js';
import { ReferenciasService } from '../comun/referencias.service.js';
import { SecuenciasService } from '../comun/secuencias.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { aArchivo, ExportacionService } from '../exportacion/exportacion.js';
import type { DocumentoImprimible } from '../exportacion/tipos.js';
import type { OrdenRetiro } from '../generated/prisma/client.js';
import {
  aOrdenRetiroDto,
  etiquetaEstado,
  includeRetiro,
} from './retiro.mapper.js';

class OrdenRetiroDtoIn implements OrdenRetiroInput {
  @Fecha('Fecha de orden de retiro') fecha!: string;
  @Id('Trazabilidad') trazabilidadId!: number;
  @Id('Conductor') conductorId!: number;
  @Id('Patente camión') camionId!: number;
  @Id('Patente remolque', { opcional: true }) remolqueId?: number | null;
  @Id('Empresa') empresaId!: number;
  @Id('Cliente') clienteId!: number;
  @Id('Origen') origenId!: number;
  @Id('Destino') destinoId!: number;
  @Id('Depósito de retiro', { opcional: true }) depositoRetiroId?:
    number | null;
  @Id('Packing de carga', { opcional: true }) packingCargaId?: number | null;
  @Ids('Plantas de carga', { opcional: true, max: MAX_PLANTAS_INTERPLANTA })
  packingsCargaIds?: number[] | null;
  @Fecha('Fecha de carga', { opcional: true }) fechaCarga?: string | null;
  @Hora('Hora de carga', { opcional: true }) horaCarga?: string | null;
  @Id('Depósito de entrega', { opcional: true }) depositoEntregaId?:
    number | null;
  @Id('Packing de entrega', { opcional: true }) packingEntregaId?:
    number | null;
  @Texto('Destino final', { opcional: true, max: 150, mayusculas: true })
  destinoFinal?: string | null;
  @Texto('Nave', { opcional: true, max: 100, mayusculas: true }) nave?:
    string | null;
  @Opcion('MTB', ['SI', 'NO'], { opcional: true }) mtb?: 'SI' | 'NO' | null;
  @Texto('Booking', { opcional: true, max: 60, mayusculas: true }) booking?:
    string | null;
  @Texto('N° de contenedor', { opcional: true, max: 30, mayusculas: true })
  numeroContenedor?: string | null;
  @Texto('N° de sello', { opcional: true, max: 30, mayusculas: true })
  numeroSello?: string | null;
  @Id('Puerto de embarque', { opcional: true }) puertoEmbarqueId?:
    number | null;
  @Fecha('Fecha de embarque', { opcional: true }) fechaEmbarque?: string | null;
  @Hora('Hora de embarque', { opcional: true }) horaEmbarque?: string | null;
  @Texto('OP N°', { opcional: true, max: 40, mayusculas: true }) opNumero?:
    string | null;
  @Texto('O/C', { opcional: true, max: 40, mayusculas: true }) ordenCompra?:
    string | null;
  @Texto('Observaciones', { opcional: true, max: 1000 }) observaciones?:
    string | null;
}

class FiltroRetiros extends FiltroFechasDto {
  @Opcion('Estado', Object.values(EstadoOrdenRetiro), { opcional: true })
  estado?: EstadoOrdenRetiro;
  @Booleano('Solo activas', {
    opcional: true,
    descripcion: 'Abiertas o con carga: admiten vales',
  })
  activas?: boolean;
  @Booleano('Sin orden de carga', {
    opcional: true,
    descripcion: 'Abiertas: admiten orden de carga',
  })
  sinCarga?: boolean;
  @Booleano('Por rendir', {
    opcional: true,
    descripcion:
      'Activas, de conductores de la casa, sin rendición y con guías si tienen orden de carga',
  })
  porRendir?: boolean;
  @Booleano('Por avisar', {
    opcional: true,
    descripcion:
      'Activas, de conductores terceros, sin aviso de recepción y con guías si tienen orden de carga',
  })
  porAvisar?: boolean;
  @Id('Cliente', { opcional: true }) clienteId?: number;
}

const EDITABLES: EstadoOrdenRetiro[] = ['ABIERTA', 'CON_CARGA'];

@Injectable()
export class OrdenesRetiroService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly refs: ReferenciasService,
    private readonly secuencias: SecuenciasService,
    private readonly exportacion: ExportacionService,
  ) {}

  async listar(f: FiltroRetiros): Promise<OrdenRetiroDto[]> {
    const estados: EstadoOrdenRetiro[] | undefined = f.sinCarga
      ? ['ABIERTA']
      : f.activas || f.porRendir || f.porAvisar
        ? EDITABLES
        : f.estado
          ? [f.estado]
          : undefined;
    const filas = await this.prisma.ordenRetiro.findMany({
      where: {
        fecha: rangoFechas(f.desde, f.hasta),
        clienteId: f.clienteId,
        ...(estados ? { estado: { in: estados } } : {}),
        ...(f.porRendir || f.porAvisar
          ? {
              conductor: {
                tipo: f.porAvisar
                  ? ('TERCERO' as const)
                  : ('TRABAJADOR' as const),
              },
              rendiciones: { none: { estado: 'EMITIDO' as const } },
              avisosRecepcion: { none: { estado: 'EMITIDO' as const } },
              NOT: {
                ordenesCarga: {
                  some: {
                    estado: { not: 'ANULADA' as const },
                    guias: { none: {} },
                  },
                },
              },
            }
          : {}),
      },
      include: includeRetiro,
      orderBy: { numero: 'desc' },
      take: 5000,
    });
    return filas.map(aOrdenRetiroDto);
  }

  async obtener(id: number): Promise<OrdenRetiroDto> {
    const o = await this.prisma.ordenRetiro.findUnique({
      where: { id },
      include: includeRetiro,
    });
    if (!o) throw noEncontrado('La orden de retiro');
    return aOrdenRetiroDto(o);
  }

  /** Valida todas las referencias y arma los datos a guardar. */
  private async preparar(
    tx: Tx,
    dto: OrdenRetiroDtoIn,
    antes?: OrdenRetiro & { plantasCarga: { packingId: number }[] },
  ) {
    const trazabilidad = await this.refs.catalogo(
      tx,
      dto.trazabilidadId,
      'TRAZABILIDAD',
      'Trazabilidad',
      antes?.trazabilidadId,
    );
    await this.refs.conductor(tx, dto.conductorId, antes?.conductorId);
    await this.refs.movil(
      tx,
      dto.camionId,
      ['camion'],
      'Patente camión',
      antes?.camionId,
    );
    const remolque = await this.refs.movil(
      tx,
      dto.remolqueId,
      ['chasis', 'thermo', 'plataforma'],
      'Patente remolque',
      antes?.remolqueId,
    );
    await this.refs.empresa(tx, dto.empresaId, antes?.empresaId);
    await this.refs.cliente(tx, dto.clienteId, antes?.clienteId);
    await this.refs.catalogo(
      tx,
      dto.origenId,
      'CIUDAD',
      'Origen',
      antes?.origenId,
    );
    await this.refs.catalogo(
      tx,
      dto.destinoId,
      'CIUDAD',
      'Destino',
      antes?.destinoId,
    );
    await this.refs.catalogoOpcional(
      tx,
      dto.depositoRetiroId,
      'DEPOSITO',
      'Depósito de retiro',
      antes?.depositoRetiroId,
    );
    await this.refs.catalogoOpcional(
      tx,
      dto.depositoEntregaId,
      'DEPOSITO',
      'Depósito de entrega',
      antes?.depositoEntregaId,
    );
    await this.refs.catalogoOpcional(
      tx,
      dto.puertoEmbarqueId,
      'PUERTO_EMBARQUE',
      'Puerto de embarque',
      antes?.puertoEmbarqueId,
    );
    // Plantas de carga: la lista manda; sin lista, la planta única de siempre.
    const plantas = dto.packingsCargaIds?.length
      ? dto.packingsCargaIds
      : dto.packingCargaId
        ? [dto.packingCargaId]
        : [];
    if (new Set(plantas).size !== plantas.length)
      throw invalido('Plantas de carga: hay una planta repetida.');
    const maximo = maxPlantasCarga(trazabilidad.valor);
    if (plantas.length > maximo) {
      throw invalido(
        maximo === 1
          ? `La trazabilidad ${trazabilidad.valor} admite una sola planta de carga; solo las de interplanta admiten varias.`
          : `Plantas de carga: se admiten como máximo ${maximo}.`,
      );
    }
    const anteriores = new Set([
      ...(antes?.plantasCarga.map((p) => p.packingId) ?? []),
      ...(antes?.packingCargaId ? [antes.packingCargaId] : []),
    ]);
    for (const id of plantas) {
      await this.refs.packing(
        tx,
        id,
        'Packing de carga',
        anteriores.has(id) ? id : null,
      );
    }
    await this.refs.packing(
      tx,
      dto.packingEntregaId,
      'Packing de entrega',
      antes?.packingEntregaId,
    );
    const { packingsCargaIds: _lista, ...campos } = dto;
    return {
      ...campos,
      plantas,
      packingCargaId: plantas[0] ?? null,
      numeroContenedor: dto.numeroContenedor ?? null,
      numeroSello: dto.numeroSello ?? null,
      remolqueId: dto.remolqueId ?? null,
      tipoRemolque: remolque?.tipo.valor ?? null,
      fecha: aFecha(dto.fecha)!,
      fechaCarga: aFecha(dto.fechaCarga),
      fechaEmbarque: aFecha(dto.fechaEmbarque),
    };
  }

  async crear(
    dto: OrdenRetiroDtoIn,
    u: UsuarioSesion,
  ): Promise<OrdenRetiroDto> {
    return this.prisma.$transaction(async (tx) => {
      const { plantas, ...datos } = await this.preparar(tx, dto);
      const numero = await this.secuencias.siguiente(tx, 'ORDEN_RETIRO');
      const o = await tx.ordenRetiro.create({
        data: {
          ...datos,
          numero,
          estado: 'ABIERTA',
          plantasCarga: {
            createMany: {
              data: plantas.map((packingId, i) => ({
                linea: i + 1,
                packingId,
              })),
            },
          },
          creadoPorId: u.id,
          actualizadoPorId: u.id,
        },
        include: includeRetiro,
      });
      await this.auditoria.registrar(tx, {
        entidad: 'OrdenRetiro',
        entidadId: o.id,
        accion: 'CREAR',
        usuarioId: u.id,
        cambios: this.auditoria.instantanea(o),
      });
      return aOrdenRetiroDto(o);
    });
  }

  async actualizar(
    id: number,
    dto: OrdenRetiroDtoIn,
    u: UsuarioSesion,
  ): Promise<OrdenRetiroDto> {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.ordenRetiro.findUnique({
        where: { id },
        include: {
          ordenesCarga: { where: { estado: { not: 'ANULADA' } } },
          plantasCarga: { orderBy: { linea: 'asc' } },
        },
      });
      if (!antes) throw noEncontrado('La orden de retiro');
      const corrige =
        antes.estado === 'CERRADA' && tienePermiso(u.rol, 'editarCerrados');
      if (!EDITABLES.includes(antes.estado) && !corrige) {
        throw conflicto(
          `La orden de retiro está ${etiquetaEstado(antes.estado).toLowerCase()} y no se puede modificar.`,
        );
      }
      if (antes.ordenesCarga.length && dto.clienteId !== antes.clienteId) {
        throw conflicto(
          `No se puede cambiar el cliente: la orden ya tiene la orden de carga N° ${antes.ordenesCarga[0].numero}.`,
        );
      }
      const { plantas, ...datos } = await this.preparar(tx, dto, antes);
      const plantasAntes = antes.plantasCarga.map((p) => p.packingId);
      const cambianPlantas = plantasAntes.join(',') !== plantas.join(',');
      if (cambianPlantas)
        await tx.ordenRetiroPlanta.deleteMany({ where: { ordenRetiroId: id } });
      const o = await tx.ordenRetiro.update({
        where: { id },
        data: {
          ...datos,
          ...(cambianPlantas
            ? {
                plantasCarga: {
                  createMany: {
                    data: plantas.map((packingId, i) => ({
                      linea: i + 1,
                      packingId,
                    })),
                  },
                },
              }
            : {}),
          actualizadoPorId: u.id,
        },
        include: includeRetiro,
      });
      // El N° de contenedor se digita aquí: las guías de la orden de carga lo copian.
      if (o.numeroContenedor !== antes.numeroContenedor) {
        await tx.guiaFlete.updateMany({
          where: { ordenCarga: { ordenRetiroId: id } },
          data: { numeroContenedor: o.numeroContenedor },
        });
      }
      const cambios: Record<string, unknown> = this.auditoria.diferencias(
        antes,
        o,
      );
      if (cambianPlantas) {
        cambios['plantasCarga'] = {
          antes: antes.plantasCarga.length,
          despues: plantas.length,
        };
      }
      await this.auditoria.registrar(tx, {
        entidad: 'OrdenRetiro',
        entidadId: id,
        accion: 'EDITAR',
        usuarioId: u.id,
        cambios,
      });
      return aOrdenRetiroDto(o);
    });
  }

  /** Solo sin documentos asociados, aunque estén anulados: se eliminan primero. */
  async eliminar(id: number, u: UsuarioSesion): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const o = await tx.ordenRetiro.findUnique({
        where: { id },
        include: {
          ordenesCarga: { select: { numero: true } },
          valesDinero: { select: { numero: true } },
          valesCombustible: { select: { numero: true } },
          rendiciones: { select: { numero: true } },
          avisosRecepcion: { select: { numero: true } },
        },
      });
      if (!o) throw noEncontrado('La orden de retiro');
      const asociados = [
        ...o.ordenesCarga.map((d) => `la orden de carga N° ${d.numero}`),
        ...o.valesDinero.map((d) => `el vale de dinero N° ${d.numero}`),
        ...o.valesCombustible.map(
          (d) => `el vale de combustible N° ${d.numero}`,
        ),
        ...o.rendiciones.map((d) => `la rendición N° ${d.numero}`),
        ...o.avisosRecepcion.map((d) => `el aviso de recepción N° ${d.numero}`),
      ];
      if (asociados.length)
        throw conflicto(
          `La orden tiene documentos asociados: elimine primero ${enumerar(asociados)}.`,
        );
      await tx.ordenRetiro.delete({ where: { id } });
      await this.auditoria.registrar(tx, {
        entidad: 'OrdenRetiro',
        entidadId: id,
        accion: 'ELIMINAR',
        usuarioId: u.id,
        cambios: this.auditoria.instantanea(o),
      });
    });
  }

  async anular(
    id: number,
    motivo: string,
    u: UsuarioSesion,
  ): Promise<OrdenRetiroDto> {
    return this.prisma.$transaction(async (tx) => {
      const o = await tx.ordenRetiro.findUnique({
        where: { id },
        include: includeRetiro,
      });
      if (!o) throw noEncontrado('La orden de retiro');
      if (o.estado === 'ANULADA')
        throw conflicto('La orden de retiro ya está anulada.');
      if (o.rendiciones.length)
        throw conflicto(
          `Anule primero la rendición N° ${o.rendiciones[0].numero}.`,
        );
      if (o.avisosRecepcion.length)
        throw conflicto(
          `Anule primero el aviso de recepción N° ${o.avisosRecepcion[0].numero}.`,
        );
      if (o.ordenesCarga.length)
        throw conflicto(
          `Anule primero la orden de carga N° ${o.ordenesCarga[0].numero}.`,
        );
      if (o._count.valesDinero || o._count.valesCombustible) {
        throw conflicto(
          'La orden tiene vales de dinero o de combustible emitidos: anúlelos primero.',
        );
      }
      const anulada = await tx.ordenRetiro.update({
        where: { id },
        data: {
          estado: 'ANULADA',
          motivoAnulacion: motivo,
          anuladoEn: new Date(),
          actualizadoPorId: u.id,
        },
        include: includeRetiro,
      });
      await this.auditoria.registrar(tx, {
        entidad: 'OrdenRetiro',
        entidadId: id,
        accion: 'ANULAR',
        usuarioId: u.id,
        cambios: { motivo },
      });
      return aOrdenRetiroDto(anulada);
    });
  }

  async exportar(id: number, formato: FormatoExportacion) {
    const o = await this.obtener(id);
    const doc: DocumentoImprimible = {
      titulo: 'Orden de Retiro',
      numero: o.numero,
      fecha: o.fecha,
      estado: etiquetaEstado(o.estado),
      anulado:
        o.estado === 'ANULADA' ? { motivo: o.motivoAnulacion } : undefined,
      nombreArchivo: `orden-retiro-${String(o.numero).padStart(6, '0')}`,
      secciones: [
        {
          titulo: 'Flete',
          campos: [
            { etiqueta: 'Cliente', valor: o.cliente, ancho: 2 },
            { etiqueta: 'RUT cliente', valor: o.clienteRut },
            { etiqueta: 'Trazabilidad', valor: o.trazabilidad },
            { etiqueta: 'Origen', valor: o.origen },
            { etiqueta: 'Destino', valor: o.destino },
            { etiqueta: 'Destino final', valor: o.destinoFinal, ancho: 2 },
          ],
        },
        {
          titulo: 'Transporte',
          campos: [
            { etiqueta: 'Conductor', valor: o.conductor, ancho: 2 },
            { etiqueta: 'RUT conductor', valor: o.conductorRut },
            { etiqueta: 'Patente camión', valor: o.camion },
            { etiqueta: 'Empresa', valor: o.empresa, ancho: 2 },
            { etiqueta: 'Patente remolque', valor: o.remolque },
            { etiqueta: 'Tipo remolque', valor: o.tipoRemolque },
          ],
        },
        {
          titulo: 'Retiro y carga',
          campos: [
            {
              etiqueta: 'Depósito de retiro',
              valor: o.depositoRetiro,
              ancho: 2,
            },
            {
              etiqueta:
                o.packingsCargaIds.length > 1
                  ? 'Plantas de carga'
                  : 'Packing de carga',
              valor: o.packingCarga,
              ancho: o.packingsCargaIds.length > 1 ? 4 : 1,
            },
            {
              etiqueta: 'Fecha y hora de carga',
              valor: [
                o.fechaCarga && o.fechaCarga.split('-').reverse().join('/'),
                o.horaCarga,
              ]
                .filter(Boolean)
                .join(' '),
            },
            {
              etiqueta: 'Depósito de entrega',
              valor: o.depositoEntrega,
              ancho: 2,
            },
            {
              etiqueta: 'Packing de entrega',
              valor: o.packingEntrega,
              ancho: 2,
            },
          ],
        },
        {
          titulo: 'Contenedor',
          campos: [
            { etiqueta: 'Booking', valor: o.booking },
            { etiqueta: 'N° de contenedor', valor: o.numeroContenedor },
            { etiqueta: 'N° de sello', valor: o.numeroSello },
          ],
        },
        {
          titulo: 'Embarque',
          campos: [
            { etiqueta: 'Nave', valor: o.nave },
            {
              etiqueta: 'MTB',
              valor: o.mtb === 'SI' ? 'Sí' : o.mtb === 'NO' ? 'No' : null,
            },
            { etiqueta: 'Puerto de embarque', valor: o.puertoEmbarque },
            {
              etiqueta: 'Fecha de embarque',
              valor: o.fechaEmbarque,
              tipo: 'fecha',
            },
            { etiqueta: 'Hora de embarque', valor: o.horaEmbarque },
            { etiqueta: 'OP N°', valor: o.opNumero },
            { etiqueta: 'O/C', valor: o.ordenCompra },
          ],
        },
      ],
      tablas: [],
      observaciones: o.observaciones,
      firmas: ['Firma conductor', 'Firma responsable'],
    };
    return this.exportacion.documento(doc, formato);
  }
}

@ApiTags('Documentos')
@Controller('ordenes-retiro')
export class OrdenesRetiroController {
  constructor(private readonly servicio: OrdenesRetiroService) {}

  @Get() listar(@Query() f: FiltroRetiros) {
    return this.servicio.listar(f);
  }

  @Get(':id') obtener(@Param('id', ParseIntPipe) id: number) {
    return this.servicio.obtener(id);
  }

  @Get(':id/pdf') async pdf(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<StreamableFile> {
    return aArchivo(await this.servicio.exportar(id, 'pdf'));
  }

  @Get(':id/xlsx') async xlsx(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<StreamableFile> {
    return aArchivo(await this.servicio.exportar(id, 'xlsx'));
  }

  @RequierePermiso('editarOperacion')
  @Post()
  crear(@Body() dto: OrdenRetiroDtoIn, @UsuarioActual() u: UsuarioSesion) {
    return this.servicio.crear(dto, u);
  }

  @RequierePermiso('editarOperacion')
  @Put(':id')
  actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: OrdenRetiroDtoIn,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.servicio.actualizar(id, dto, u);
  }

  @RequierePermiso('anular')
  @Post(':id/anular')
  anular(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AnularDto,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.servicio.anular(id, dto.motivo, u);
  }

  @RequierePermiso('eliminar')
  @Delete(':id')
  @HttpCode(204)
  eliminar(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.servicio.eliminar(id, u);
  }
}

@Module({
  controllers: [OrdenesRetiroController],
  providers: [OrdenesRetiroService],
})
export class OrdenesRetiroModule {}
