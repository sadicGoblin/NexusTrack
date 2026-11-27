import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  Param,
  ParseIntPipe,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  ENTIDADES_ADJUNTO,
  MAX_BYTES_ADJUNTO,
  MIME_ADJUNTO,
  tituloAdjunto,
  type AdjuntoDto,
  type EntidadAdjunto,
  type UsuarioSesion,
} from '@nexustrack/shared';
import { RequierePermiso, UsuarioActual } from '../comun/decoradores.js';
import { invalido, noEncontrado } from '../comun/errores.js';
import { Id, Opcion } from '../comun/validacion.js';
import { AuditoriaService } from '../comun/auditoria.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';

/** Lo que entrega multer de un archivo subido (sin depender de sus tipos). */
interface ArchivoSubido {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

class FiltroAdjuntos {
  @Opcion('Entidad', ENTIDADES_ADJUNTO) entidad!: EntidadAdjunto;
  @Id('Registro') entidadId!: number;
}

const sinContenido = {
  id: true,
  entidad: true,
  entidadId: true,
  tipo: true,
  nombre: true,
  mime: true,
  tamano: true,
  creadoEn: true,
} as const;

function aDto(a: {
  id: number;
  entidad: string;
  entidadId: number;
  tipo: string;
  nombre: string;
  mime: string;
  tamano: number;
  creadoEn: Date;
}): AdjuntoDto {
  return {
    id: a.id,
    entidad: a.entidad as EntidadAdjunto,
    entidadId: a.entidadId,
    tipo: a.tipo,
    titulo: tituloAdjunto(a.entidad, a.tipo) ?? a.tipo,
    nombre: a.nombre,
    mime: a.mime,
    tamano: a.tamano,
    creadoEn: a.creadoEn.toISOString(),
  };
}

/** multer entrega el nombre en latin1: «Padrón.jpg» llegaría como «PadrÃ³n.jpg». */
function nombreLegible(original: string): string {
  const utf8 = Buffer.from(original, 'latin1').toString('utf8');
  const nombre = utf8.includes('�') ? original : utf8;
  // Sin separadores de ruta ni caracteres de control.
  const limpio = [...nombre]
    .map((c) => (c === '/' || c === '\\' || c.charCodeAt(0) < 32 ? '_' : c))
    .join('');
  return limpio.slice(-120) || 'documento';
}

/** Borra los adjuntos de un registro que se elimina (no hay llave foránea: sirven a dos tablas). */
export async function eliminarAdjuntos(
  tx: Tx,
  entidad: EntidadAdjunto,
  entidadId: number,
): Promise<void> {
  await tx.adjunto.deleteMany({ where: { entidad, entidadId } });
}

/**
 * Fotos o PDF de los documentos de conductores (carnet, licencia) y móviles (padrón, permiso de
 * circulación, revisión técnica, certificado de emisiones, SOAP). Se guardan en la base para que
 * entren en el respaldo diario; hay uno por tipo y subir otro lo reemplaza.
 */
@Injectable()
export class AdjuntosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  private async exigirRegistro(
    tx: Tx,
    entidad: EntidadAdjunto,
    id: number,
  ): Promise<void> {
    const existe =
      entidad === 'Conductor'
        ? await tx.conductor.findUnique({ where: { id }, select: { id: true } })
        : await tx.movil.findUnique({ where: { id }, select: { id: true } });
    if (!existe)
      throw noEncontrado(entidad === 'Conductor' ? 'El conductor' : 'El móvil');
  }

  async listar(f: FiltroAdjuntos): Promise<AdjuntoDto[]> {
    const filas = await this.prisma.adjunto.findMany({
      where: { entidad: f.entidad, entidadId: f.entidadId },
      select: sinContenido,
      orderBy: { tipo: 'asc' },
    });
    return filas.map(aDto);
  }

  async contenido(id: number): Promise<StreamableFile> {
    const a = await this.prisma.adjunto.findUnique({ where: { id } });
    if (!a) throw noEncontrado('El documento adjunto');
    return new StreamableFile(Buffer.from(a.contenido), {
      type: a.mime,
      disposition: `inline; filename="${encodeURIComponent(a.nombre)}"`,
      length: a.tamano,
    });
  }

  async guardar(
    entidad: string,
    entidadId: number,
    tipo: string,
    archivo: ArchivoSubido | undefined,
    u: UsuarioSesion,
  ): Promise<AdjuntoDto> {
    if (!(ENTIDADES_ADJUNTO as string[]).includes(entidad))
      throw invalido('Tipo de registro no válido para adjuntar documentos.');
    const titulo = tituloAdjunto(entidad, tipo);
    if (!titulo)
      throw invalido('Ese tipo de documento no corresponde a este registro.');
    if (!archivo?.buffer?.length)
      throw invalido('Seleccione el archivo a subir.');
    if (!(MIME_ADJUNTO as readonly string[]).includes(archivo.mimetype))
      throw invalido(`${titulo}: suba una foto (JPG, PNG o WebP) o un PDF.`);
    if (archivo.size > MAX_BYTES_ADJUNTO)
      throw invalido(
        `${titulo}: el archivo supera los ${MAX_BYTES_ADJUNTO / 1024 / 1024} MB.`,
      );
    const ent = entidad as EntidadAdjunto;
    return this.prisma.$transaction(async (tx) => {
      await this.exigirRegistro(tx, ent, entidadId);
      const clave = { entidad_entidadId_tipo: { entidad, entidadId, tipo } };
      const antes = await tx.adjunto.findUnique({
        where: clave,
        select: { nombre: true },
      });
      const datos = {
        nombre: nombreLegible(archivo.originalname),
        mime: archivo.mimetype,
        tamano: archivo.size,
        contenido: new Uint8Array(archivo.buffer),
        creadoEn: new Date(),
        creadoPorId: u.id,
      };
      const a = await tx.adjunto.upsert({
        where: clave,
        create: { entidad, entidadId, tipo, ...datos },
        update: datos,
        select: sinContenido,
      });
      await this.auditoria.registrar(tx, {
        entidad,
        entidadId,
        accion: 'EDITAR',
        usuarioId: u.id,
        cambios: {
          [`Documento: ${titulo}`]: {
            antes: antes?.nombre ?? null,
            despues: a.nombre,
          },
        },
      });
      return aDto(a);
    });
  }

  async eliminar(id: number, u: UsuarioSesion): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const a = await tx.adjunto.findUnique({
        where: { id },
        select: sinContenido,
      });
      if (!a) throw noEncontrado('El documento adjunto');
      await tx.adjunto.delete({ where: { id } });
      await this.auditoria.registrar(tx, {
        entidad: a.entidad,
        entidadId: a.entidadId,
        accion: 'EDITAR',
        usuarioId: u.id,
        cambios: {
          [`Documento: ${tituloAdjunto(a.entidad, a.tipo) ?? a.tipo}`]: {
            antes: a.nombre,
            despues: null,
          },
        },
      });
    });
  }
}

@ApiTags('Mantenedores')
@Controller('adjuntos')
export class AdjuntosController {
  constructor(private readonly servicio: AdjuntosService) {}

  @Get() listar(@Query() f: FiltroAdjuntos) {
    return this.servicio.listar(f);
  }

  @Get(':id/contenido') contenido(@Param('id', ParseIntPipe) id: number) {
    return this.servicio.contenido(id);
  }

  /** Sube (o reemplaza) el documento de ese tipo. Formulario multipart con el campo «archivo». */
  @RequierePermiso('editarMantenedores')
  @Put(':entidad/:entidadId/:tipo')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('archivo', {
      // Margen sobre el máximo: el servicio responde con un mensaje claro si se excede.
      limits: { fileSize: MAX_BYTES_ADJUNTO + 1024 * 1024, files: 1 },
    }),
  )
  guardar(
    @Param('entidad') entidad: string,
    @Param('entidadId', ParseIntPipe) entidadId: number,
    @Param('tipo') tipo: string,
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @UsuarioActual() u: UsuarioSesion,
  ) {
    return this.servicio.guardar(entidad, entidadId, tipo, archivo, u);
  }

  @RequierePermiso('editarMantenedores')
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
  controllers: [AdjuntosController],
  providers: [AdjuntosService],
})
export class AdjuntosModule {}
