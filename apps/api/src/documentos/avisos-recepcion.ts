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
  EstadoDocumento,
  type AvisoRecepcionDto,
  type AvisoRecepcionInput,
  type FormatoExportacion,
  type UsuarioSesion,
} from '@nexustrack/shared';
import { RequierePermiso, UsuarioActual } from '../comun/decoradores.js';
import { AnularDto, FiltroFechasDto } from '../comun/dto.js';
import { conflicto, invalido, noEncontrado } from '../comun/errores.js';
import { aFecha, aIso, rangoFechas } from '../comun/fechas.js';
import { Booleano, Fecha, Id, Opcion, Texto } from '../comun/validacion.js';
import { AuditoriaService } from '../comun/auditoria.service.js';
import { SecuenciasService } from '../comun/secuencias.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { aArchivo, ExportacionService } from '../exportacion/exportacion.js';
import type { Prisma } from '../generated/prisma/client.js';
import { cerrarFlete, fleteParaCerrar, reabrirFlete } from './cierre-flete.js';
import { aGuiaDto, includeGuias } from './ordenes-carga.js';
import {
  aResumenRetiro,
  etiquetaEstado,
  includeRetiro,
  tramoDeCarga,
} from './retiro.mapper.js';

class AvisoRecepcionDtoIn implements AvisoRecepcionInput {
  @Id('Orden de retiro') ordenRetiroId!: number;
  @Fecha('Fecha del aviso') fecha!: string;
  @Texto('Retirado en', { opcional: true, max: 150, mayusculas: true })
  retiradoEn?: string | null;
  @Booleano('Estadía', { opcional: true }) conEstadia?: boolean;
  @Texto('Productos', { opcional: true, max: 300, mayusculas: true })
  productos?: string | null;
  @Texto('Observaciones', { opcional: true, max: 1000 }) observaciones?:
    string | null;
}

class FiltroAvisos extends FiltroFechasDto {
  @Opcion('Estado', Object.values(EstadoDocumento), { opcional: true })
  estado?: EstadoDocumento;
  @Id('Orden de retiro', { opcional: true }) ordenRetiroId?: number;
}

const include = {
  ordenRetiro: { include: includeRetiro },
  ordenCarga: { include: { tramo: true, guias: includeGuias } },
} satisfies Prisma.AvisoRecepcionInclude;
type Fila = Prisma.AvisoRecepcionGetPayload<{ include: typeof include }>;

function aDto(a: Fila): AvisoRecepcionDto {
  const oc = a.ordenCarga;
  return {
    id: a.id,
    numero: a.numero,
    estado: a.estado,
    ordenRetiroId: a.ordenRetiroId,
    fecha: aIso(a.fecha)!,
    retiradoEn: a.retiradoEn,
    conEstadia: a.conEstadia,
    productos: a.productos,
    observaciones: a.observaciones,
    motivoAnulacion: a.motivoAnulacion,
    ordenCargaId: a.ordenCargaId,
    ordenCargaNumero: oc?.numero ?? null,
    tramo: oc ? tramoDeCarga(oc.tramo?.tramo, oc.guias) : null,
    fechaCarga: aIso(oc?.fechaCarga),
    totalNeto: oc?.totalNeto ?? 0,
    guias: oc ? oc.guias.map(aGuiaDto) : [],
    retiro: aResumenRetiro(a.ordenRetiro),
  };
}

/**
 * Avisos de recepción de guías: el documento con que un fletero (conductor tercero) cierra el
 * flete. No lleva gastos; muestra las guías de la orden de carga, que son las que valorizan el
 * flete, y cierra la orden de retiro como una rendición.
 */
@Injectable()
export class AvisosRecepcionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly secuencias: SecuenciasService,
    private readonly exportacion: ExportacionService,
  ) {}

  async listar(f: FiltroAvisos): Promise<AvisoRecepcionDto[]> {
    const filas = await this.prisma.avisoRecepcion.findMany({
      where: {
        fecha: rangoFechas(f.desde, f.hasta),
        estado: f.estado,
        ordenRetiroId: f.ordenRetiroId,
      },
      include,
      orderBy: { numero: 'desc' },
      take: 5000,
    });
    return filas.map(aDto);
  }

  async obtener(id: number): Promise<AvisoRecepcionDto> {
    const a = await this.prisma.avisoRecepcion.findUnique({
      where: { id },
      include,
    });
    if (!a) throw noEncontrado('El aviso de recepción');
    return aDto(a);
  }

  private async obtenerTx(tx: Tx, id: number): Promise<AvisoRecepcionDto> {
    return aDto(
      await tx.avisoRecepcion.findUniqueOrThrow({ where: { id }, include }),
    );
  }

  private datos(dto: AvisoRecepcionDtoIn) {
    return {
      fecha: aFecha(dto.fecha)!,
      retiradoEn: dto.retiradoEn ?? null,
      conEstadia: dto.conEstadia ?? false,
      productos: dto.productos ?? null,
      observaciones: dto.observaciones ?? null,
    };
  }

  async crear(
    dto: AvisoRecepcionDtoIn,
    u: UsuarioSesion,
  ): Promise<AvisoRecepcionDto> {
    return this.prisma.$transaction(async (tx) => {
      const { retiro, carga } = await fleteParaCerrar(
        tx,
        dto.ordenRetiroId,
        'TERCERO',
      );
      const numero = await this.secuencias.siguiente(tx, 'AVISO_RECEPCION');
      const a = await tx.avisoRecepcion.create({
        data: {
          ...this.datos(dto),
          // «Retirado en»: sin indicarlo, el depósito de retiro de la orden.
          retiradoEn: dto.retiradoEn ?? retiro.depositoRetiro?.valor ?? null,
          numero,
          ordenRetiroId: retiro.id,
          ordenCargaId: carga?.id ?? null,
          creadoPorId: u.id,
          actualizadoPorId: u.id,
        },
      });
      await cerrarFlete(tx, retiro.id, carga?.id ?? null, u.id);
      await this.auditoria.registrar(tx, {
        entidad: 'AvisoRecepcion',
        entidadId: a.id,
        accion: 'CREAR',
        usuarioId: u.id,
        cambios: this.auditoria.instantanea(a),
      });
      return this.obtenerTx(tx, a.id);
    });
  }

  async actualizar(
    id: number,
    dto: AvisoRecepcionDtoIn,
    u: UsuarioSesion,
  ): Promise<AvisoRecepcionDto> {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.avisoRecepcion.findUnique({ where: { id } });
      if (!antes) throw noEncontrado('El aviso de recepción');
      if (antes.estado === 'ANULADO')
        throw conflicto('El aviso está anulado y no se puede modificar.');
      if (dto.ordenRetiroId !== antes.ordenRetiroId)
        throw invalido(
          'No se puede cambiar la orden de retiro de un aviso emitido.',
        );
      const a = await tx.avisoRecepcion.update({
        where: { id },
        data: { ...this.datos(dto), actualizadoPorId: u.id },
      });
      await this.auditoria.registrar(tx, {
        entidad: 'AvisoRecepcion',
        entidadId: id,
        accion: 'EDITAR',
        usuarioId: u.id,
        cambios: this.auditoria.diferencias(antes, a),
      });
      return this.obtenerTx(tx, id);
    });
  }

  /** Borra el aviso; como al anularlo, las órdenes del flete vuelven a quedar activas. */
  async eliminar(id: number, u: UsuarioSesion): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const a = await tx.avisoRecepcion.findUnique({ where: { id } });
      if (!a) throw noEncontrado('El aviso de recepción');
      if (a.estado === 'EMITIDO') await reabrirFlete(tx, a, u.id);
      await tx.avisoRecepcion.delete({ where: { id } });
      await this.auditoria.registrar(tx, {
        entidad: 'AvisoRecepcion',
        entidadId: id,
        accion: 'ELIMINAR',
        usuarioId: u.id,
        cambios: this.auditoria.instantanea(a),
      });
    });
  }

  async anular(
    id: number,
    motivo: string,
    u: UsuarioSesion,
  ): Promise<AvisoRecepcionDto> {
    return this.prisma.$transaction(async (tx) => {
      const antes = await tx.avisoRecepcion.findUnique({ where: { id } });
      if (!antes) throw noEncontrado('El aviso de recepción');
      if (antes.estado === 'ANULADO')
        throw conflicto('El aviso ya está anulado.');
      await tx.avisoRecepcion.update({
        where: { id },
        data: {
          estado: 'ANULADO',
          motivoAnulacion: motivo,
          anuladoEn: new Date(),
          actualizadoPorId: u.id,
        },
      });
      await reabrirFlete(tx, antes, u.id);
      await this.auditoria.registrar(tx, {
        entidad: 'AvisoRecepcion',
        entidadId: id,
        accion: 'ANULAR',
        usuarioId: u.id,
        cambios: { motivo },
      });
      return this.obtenerTx(tx, id);
    });
  }

  async exportar(id: number, formato: FormatoExportacion) {
    const a = await this.obtener(id);
    const r = a.retiro;
    const correlativo = (n: number | null) =>
      n ? String(n).padStart(6, '0') : null;
    return this.exportacion.documento(
      {
        titulo: 'Aviso de Recepción de Guías',
        numero: a.numero,
        fecha: a.fecha,
        estado: etiquetaEstado(a.estado),
        anulado:
          a.estado === 'ANULADO' ? { motivo: a.motivoAnulacion } : undefined,
        nombreArchivo: `aviso-recepcion-${String(a.numero).padStart(6, '0')}`,
        secciones: [
          {
            titulo: 'Transporte',
            campos: [
              { etiqueta: 'Dueño', valor: r.empresa, ancho: 2 },
              { etiqueta: 'Chofer', valor: r.conductor, ancho: 2 },
              { etiqueta: 'RUT chofer', valor: r.conductorRut },
              { etiqueta: 'Patente', valor: r.camion },
              { etiqueta: 'Remolque', valor: r.remolque },
              { etiqueta: 'Tipo remolque', valor: r.tipoRemolque },
              { etiqueta: 'Contenedor', valor: r.numeroContenedor },
              { etiqueta: 'Sello', valor: r.numeroSello },
              { etiqueta: 'Retirado en', valor: a.retiradoEn, ancho: 2 },
              { etiqueta: 'Estadía', valor: a.conEstadia ? 'Sí' : 'No' },
            ],
          },
          {
            titulo: 'Sírvase recepcionar lo siguiente',
            campos: [
              { etiqueta: 'Cliente', valor: r.cliente, ancho: 2 },
              { etiqueta: 'Origen', valor: r.origen },
              { etiqueta: 'Destino', valor: r.destino },
              { etiqueta: 'Trazabilidad', valor: r.trazabilidad },
              {
                etiqueta: 'Orden de retiro',
                valor: correlativo(r.numero),
              },
              {
                etiqueta: 'Orden de carga',
                valor: correlativo(a.ordenCargaNumero) ?? 'Sin orden de carga',
              },
              {
                etiqueta: 'Fecha de carga',
                valor: a.fechaCarga,
                tipo: 'fecha',
              },
              { etiqueta: 'Productos', valor: a.productos, ancho: 4 },
            ],
          },
        ],
        tablas: [
          {
            titulo: 'Guías de despacho',
            columnas: [
              { campo: 'numeroGuia', titulo: 'G.D. N°' },
              { campo: 'fechaGuia', titulo: 'Fecha', tipo: 'fecha' },
              { campo: 'especie', titulo: 'Especie' },
              { campo: 'cantidadEspecie', titulo: 'Cantidad', tipo: 'decimal' },
              { campo: 'numeroContenedor', titulo: 'N° contenedor' },
              { campo: 'tramoTexto', titulo: 'Tramo/Tarifa' },
              { campo: 'cantidadTarifa', titulo: 'Cant.', tipo: 'decimal' },
              {
                campo: 'valorUnitario',
                titulo: 'Valor unitario',
                tipo: 'pesos',
              },
              { campo: 'total', titulo: 'Total', tipo: 'pesos' },
            ],
            filas: a.guias as unknown as Record<string, unknown>[],
            totales: [
              {
                etiqueta: 'Valor del flete',
                valor: a.totalNeto,
                tipo: 'pesos',
              },
            ],
          },
        ],
        observaciones: a.observaciones,
        firmas: ['Firma fletero', 'Recibido por'],
      },
      formato,
    );
  }
}

@ApiTags('Documentos')
@Controller('avisos-recepcion')
export class AvisosRecepcionController {
  constructor(private readonly servicio: AvisosRecepcionService) {}

  @Get() listar(@Query() f: FiltroAvisos) {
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

  @RequierePermiso('editarFinanzas')
  @Post()
  crear(@Body() dto: AvisoRecepcionDtoIn, @UsuarioActual() u: UsuarioSesion) {
    return this.servicio.crear(dto, u);
  }

  @RequierePermiso('editarFinanzas')
  @Put(':id')
  actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AvisoRecepcionDtoIn,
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
  controllers: [AvisosRecepcionController],
  providers: [AvisosRecepcionService],
})
export class AvisosRecepcionModule {}
