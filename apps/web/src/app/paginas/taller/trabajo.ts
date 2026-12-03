import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { type FormGroup } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { Button } from 'primeng/button';
import { Message } from 'primeng/message';
import {
  CENTRO_COSTO_TALLER,
  CLIENTE_TALLER_EXTERNO,
  CodigoTipoMovil,
  ESTADO_ETIQUETA,
  EstadoTrabajoTaller,
  formatearDuracion,
  formatearFecha,
  formatearNumero,
  GRUPOS_MOVIL,
  horasDecimales,
  hoyIso,
  minutosTaller,
  ORIGEN_TALLER_ETIQUETA,
  OrigenTrabajoTaller,
  type HistorialEquipoDto,
  type MovilDto,
  type TrabajoTallerDto,
} from '@nexustrack/shared';
import { ApiService } from '../../nucleo/api.service';
import { DatosMaestrosService } from '../../nucleo/datos-maestros.service';
import { SesionService } from '../../nucleo/sesion.service';
import { Cargando } from '../../compartido/cargando';
import { EstadoTag } from '../../compartido/estado-tag';
import { CamposFormulario } from '../../compartido/formulario/campos-formulario';
import {
  aEntrada,
  construirFormulario,
  type CampoFormulario,
} from '../../compartido/formulario/formulario';
import { severidadMantencion, textoFaltan } from './comun';

type Valores = Record<string, any>;

const TODOS_LOS_TIPOS = Object.values(CodigoTipoMovil);
const km = (n: number | null | undefined) => `${formatearNumero(n ?? 0)} km`;

/**
 * Un registro de la planilla del taller: el ingreso de un equipo en un día o un registro que no
 * es trabajo mecánico. Un trabajo de varios días se registra con un ingreso por día.
 */
@Component({
  selector: 'nt-trabajo-taller',
  imports: [Button, Message, RouterLink, Cargando, EstadoTag, CamposFormulario],
  template: `
    <div class="nt-encabezado">
      <div>
        <a class="volver" routerLink="/taller/trabajos"
          ><i class="pi pi-arrow-left"></i> Volver al listado</a
        >
        <h1>
          {{ dto() ? 'Trabajo de taller' : 'Nuevo trabajo de taller' }}
          @if (dto()?.numeroOt) {
            <span class="numero">OT {{ dto()!.numeroOt }}</span>
          }
          @if (dto(); as d) {
            <nt-estado [estado]="d.estado" />
          }
        </h1>
        <p>
          Un registro por cada ingreso a taller. Si el trabajo sigue otro día, registre un nuevo
          ingreso con el mismo N° de OT.
        </p>
      </div>
      <div class="nt-encabezado-acciones">
        @if (dto(); as d) {
          @if (d.movilId) {
            <p-button
              icon="pi pi-history"
              label="Historial del equipo"
              severity="secondary"
              [outlined]="true"
              [routerLink]="['/taller/equipos', d.movilId]"
            />
          }
          @if (puedeEditar()) {
            <p-button
              icon="pi pi-copy"
              label="Nuevo ingreso (otro día)"
              severity="secondary"
              [outlined]="true"
              routerLink="/taller/trabajos/nuevo"
              [queryParams]="{ copiar: d.id }"
            />
          }
          @if (puedeEliminar()) {
            <p-button
              icon="pi pi-trash"
              label="Eliminar"
              severity="danger"
              [text]="true"
              (onClick)="eliminar()"
            />
          }
        }
        @if (puedeEditar() && form()) {
          <p-button
            icon="pi pi-check"
            [label]="dto() ? 'Guardar cambios' : 'Guardar'"
            [loading]="guardando()"
            (onClick)="guardar()"
          />
        }
      </div>
    </div>

    @if (!form()) {
      <nt-cargando class="bloque" />
    }
    @if (form(); as f) {
      @if (faltanCatalogos()) {
        <p-message severity="info" class="aviso"
          >Aún no hay {{ faltanCatalogos() }} cargados. Agréguelos en Administración → Catálogos; se
          puede guardar el registro sin ellos y completarlo después.</p-message
        >
      }
      <section class="nt-tarjeta">
        <div class="nt-tarjeta-titulo"><h2>Registro</h2></div>
        <nt-campos [form]="f" [campos]="camposRegistro" [soloLectura]="!puedeEditar()" />
      </section>
      <section class="nt-tarjeta">
        <div class="nt-tarjeta-titulo">
          <h2>{{ valores()['origen'] === 'TALLER' ? 'Concepto' : 'Equipo' }}</h2>
          @if (valores()['origen'] === 'TALLER') {
            <small>Centro de costo TALLER: no es trabajo mecánico.</small>
          }
        </div>
        <nt-campos [form]="f" [campos]="camposEquipo" [soloLectura]="!puedeEditar()" />
        @if (avisoMantencion(); as a) {
          <p-message [severity]="a.severidad" class="aviso abajo">{{ a.texto }}</p-message>
        }
      </section>
      <section class="nt-tarjeta">
        <div class="nt-tarjeta-titulo">
          <h2>Trabajo</h2>
          <small>Las horas se calculan como hora de salida menos hora de ingreso.</small>
        </div>
        <nt-campos [form]="f" [campos]="camposTrabajo" [soloLectura]="!puedeEditar()" />
      </section>
    }
  `,
  styles: `
    .volver {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      font-size: 0.82rem;
      text-decoration: none;
      margin-bottom: 0.4rem;
      color: var(--p-text-muted-color);
      &:hover {
        color: var(--p-primary-color);
      }
    }
    h1 {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    .numero {
      color: var(--p-primary-color);
      font-variant-numeric: tabular-nums;
    }
    .aviso {
      display: block;
      margin-bottom: 1rem;
    }
    .aviso.abajo {
      margin: 1rem 0 0;
    }
  `,
})
export class TrabajoTaller {
  private readonly api = inject(ApiService);
  private readonly maestros = inject(DatosMaestrosService);
  private readonly sesion = inject(SesionService);
  private readonly mensajes = inject(MessageService);
  private readonly confirmacion = inject(ConfirmationService);
  private readonly router = inject(Router);

  /** Parámetros de la ruta: el registro, uno a copiar, o un móvil para partir con él. */
  readonly id = input<string>();
  readonly copiar = input<string>();
  readonly movil = input<string>();
  readonly mantencion = input<string>();

  readonly dto = signal<TrabajoTallerDto | null>(null);
  readonly form = signal<FormGroup | null>(null);
  readonly valores = signal<Valores>({});
  readonly guardando = signal(false);
  /** Datos del móvil elegido: responsable, kilometraje actual y su mantención programada. */
  readonly equipo = signal<HistorialEquipoDto | null>(null);

  readonly puedeEditar = computed(() => this.sesion.puede('editarTaller'));
  readonly puedeEliminar = computed(() => !!this.dto() && this.sesion.puede('eliminar'));

  readonly faltanCatalogos = computed(() => {
    const hay = (tipo: 'MECANICO' | 'TIPO_SERVICIO_TALLER') =>
      this.maestros.catalogos().some((c) => c.tipo === tipo && c.activo);
    const faltan = [
      ...(hay('MECANICO') ? [] : ['mecánicos']),
      ...(hay('TIPO_SERVICIO_TALLER') ? [] : ['tipos de servicio']),
    ];
    return faltan.join(' ni ');
  });

  /** Estado de la mantención programada del camión elegido. */
  readonly avisoMantencion = computed(() => {
    const m = this.equipo()?.mantencion;
    if (!m || this.valores()['origen'] !== 'FLOTA' || m.movilId !== this.valores()['movilId'])
      return null;
    const actual =
      m.kmActual === null
        ? 'Sin lecturas de kilometraje.'
        : `Kilometraje actual: ${km(m.kmActual)} (${m.origenKmActual}, ${formatearFecha(m.fechaKmActual)}).`;
    if (m.estado === 'SIN_REGISTRO') {
      return {
        severidad: 'secondary' as const,
        texto: `${actual} Este camión aún no tiene una mantención programada registrada: marque «Es la mantención programada» en el registro que corresponda y desde su kilometraje se contará la siguiente (cada ${km(m.intervaloKm)}).`,
      };
    }
    return {
      severidad: severidadMantencion(m.estado),
      texto: `${actual} Última mantención programada: ${km(m.ultimaMantencionKm)} el ${formatearFecha(m.ultimaMantencionFecha)}. Próxima a los ${km(m.proximaKm)} (cada ${km(m.intervaloKm)}): ${textoFaltan(m.faltanKm).toLowerCase()}.`,
    };
  });

  private movilDe(v: Valores): MovilDto | undefined {
    return v['origen'] === 'FLOTA'
      ? this.maestros.moviles().find((m) => m.id === v['movilId'])
      : undefined;
  }

  private esCamion(v: Valores): boolean {
    const codigo = this.movilDe(v)?.tipoCodigo;
    return !!codigo && (GRUPOS_MOVIL.camion as readonly string[]).includes(codigo);
  }

  readonly camposRegistro: CampoFormulario[] = [
    {
      campo: 'origen',
      etiqueta: 'Qué se registra',
      tipo: 'select',
      requerido: true,
      ancho: 2,
      opciones: () =>
        Object.values(OrigenTrabajoTaller).map((o) => ({
          label: ORIGEN_TALLER_ETIQUETA[o],
          value: o,
        })),
    },
    {
      campo: 'fecha',
      etiqueta: 'Fecha de ingreso',
      tipo: 'fecha',
      requerido: true,
    },
    {
      campo: 'numeroOt',
      etiqueta: 'N° OT',
      tipo: 'entero',
      agrupar: false,
      min: 1,
      max: 99_999_999,
      ayuda: 'El de la orden de trabajo en papel; vacío si no tiene.',
      oculto: (v) => v['origen'] === 'TALLER',
    },
  ];

  readonly camposEquipo: CampoFormulario[] = [
    {
      campo: 'movilId',
      etiqueta: 'Equipo (patente)',
      tipo: 'select',
      ancho: 2,
      opciones: (v) =>
        this.maestros
          .opcionesMoviles(TODOS_LOS_TIPOS)
          .filter((o) => !o.inactivo || o.value === v['movilId']),
      oculto: (v) => v['origen'] !== 'FLOTA',
    },
    {
      campo: 'patenteExterna',
      etiqueta: 'Patente',
      tipo: 'texto',
      mayusculas: true,
      max: 10,
      oculto: (v) => v['origen'] !== 'EXTERNO',
    },
    {
      campo: 'tipoExternoId',
      etiqueta: 'Tipo de equipo',
      tipo: 'select',
      opciones: (v) => this.maestros.opcionesCatalogo('TIPO_MOVIL', v['tipoExternoId']),
      oculto: (v) => v['origen'] !== 'EXTERNO',
    },
    {
      campo: 'conceptoId',
      etiqueta: 'Concepto',
      tipo: 'select',
      ancho: 2,
      opciones: (v) => this.maestros.opcionesCatalogo('CONCEPTO_TALLER', v['conceptoId']),
      oculto: (v) => v['origen'] !== 'TALLER',
    },
    {
      campo: 'centroCosto',
      etiqueta: 'Centro de costo',
      tipo: 'calculado',
      calcular: (v) =>
        v['origen'] === 'TALLER'
          ? CENTRO_COSTO_TALLER
          : (this.movilDe(v)?.patente ??
            (v['origen'] === 'EXTERNO' ? v['patenteExterna'] : '') ??
            ''),
    },
    {
      campo: 'equipo',
      etiqueta: 'Tipo de equipo',
      tipo: 'calculado',
      calcular: (v) => this.movilDe(v)?.tipo ?? '',
      oculto: (v) => v['origen'] !== 'FLOTA',
    },
    {
      campo: 'cliente',
      etiqueta: 'Cliente',
      tipo: 'calculado',
      ancho: 2,
      calcular: (v) => {
        if (v['origen'] === 'EXTERNO') return CLIENTE_TALLER_EXTERNO;
        const m = this.movilDe(v);
        return m ? (m.tipoEmpresa === 'SOCIO' ? m.empresa : CLIENTE_TALLER_EXTERNO) : '';
      },
      ayuda: 'La empresa socia dueña del equipo; cualquier otro es EXTERNO.',
      oculto: (v) => v['origen'] === 'TALLER',
    },
    {
      campo: 'responsable',
      etiqueta: 'Responsable del equipo',
      tipo: 'texto',
      mayusculas: true,
      max: 120,
      ancho: 2,
      ayuda: 'Se propone el conductor asignado al equipo; se puede cambiar.',
      oculto: (v) => v['origen'] === 'TALLER',
    },
    {
      campo: 'kilometraje',
      etiqueta: 'Kilometraje',
      tipo: 'entero',
      min: 0,
      max: 9_999_999,
      ayuda: 'El que marca el tablero al hacer la mantención.',
      oculto: (v) => v['origen'] === 'TALLER',
    },
    {
      campo: 'mantencionProgramada',
      etiqueta: 'Es la mantención programada',
      tipo: 'booleano',
      ayuda: 'Desde este kilometraje se cuenta la próxima mantención del camión.',
      oculto: (v) => !this.esCamion(v),
    },
  ];

  readonly camposTrabajo: CampoFormulario[] = [
    {
      campo: 'mecanicoId',
      etiqueta: 'Mecánico',
      tipo: 'select',
      opciones: (v) => this.maestros.opcionesCatalogo('MECANICO', v['mecanicoId']),
    },
    {
      campo: 'tipoServicioId',
      etiqueta: 'Tipo de servicio',
      tipo: 'select',
      opciones: (v) => this.maestros.opcionesCatalogo('TIPO_SERVICIO_TALLER', v['tipoServicioId']),
    },
    {
      campo: 'estado',
      etiqueta: 'Status',
      tipo: 'select',
      requerido: true,
      opciones: () =>
        Object.values(EstadoTrabajoTaller).map((e) => ({ label: ESTADO_ETIQUETA[e], value: e })),
    },
    { campo: 'fechaEntrega', etiqueta: 'Fecha real de entrega', tipo: 'fecha' },
    { campo: 'horaIngreso', etiqueta: 'Hora de ingreso', tipo: 'hora' },
    { campo: 'horaSalida', etiqueta: 'Hora de salida', tipo: 'hora' },
    {
      campo: 'totalHoras',
      etiqueta: 'Total horas',
      tipo: 'calculado',
      calcular: (v) => formatearDuracion(this.horas(v)),
    },
    {
      campo: 'horas',
      etiqueta: 'Cantidad de horas',
      tipo: 'calculado',
      calcular: (v) => {
        const h = this.horas(v);
        return h === null ? '' : formatearNumero(h, 2);
      },
    },
    {
      campo: 'detalle',
      etiqueta: 'Detalle del servicio',
      tipo: 'textarea',
      ancho: 4,
      max: 4000,
    },
  ];
  private readonly campos = [...this.camposRegistro, ...this.camposEquipo, ...this.camposTrabajo];

  private horas(v: Valores): number | null {
    const minutos = minutosTaller(v['horaIngreso'], v['horaSalida']);
    return minutos !== null && minutos > 0 ? horasDecimales(minutos) : null;
  }

  constructor() {
    effect(() => {
      const id = this.id();
      const copiar = this.copiar();
      const movil = this.movil();
      const mantencion = this.mantencion();
      untracked(() => void this.cargar(id, copiar, movil, mantencion));
    });
  }

  private async cargar(
    id?: string,
    copiar?: string,
    movil?: string,
    mantencion?: string,
  ): Promise<void> {
    await this.maestros.asegurar('catalogos', 'moviles');
    if (id) {
      const d = await this.api.get<TrabajoTallerDto>(`taller/trabajos/${id}`);
      this.dto.set(d);
      this.construir(d);
      return;
    }
    const nuevo: Valores = {
      origen: 'FLOTA',
      fecha: hoyIso(),
      estado: 'EN_PROCESO',
      mantencionProgramada: false,
    };
    if (copiar) {
      // Otro día del mismo trabajo: mismos datos, con la fecha de hoy y sin horas.
      const o = await this.api.get<TrabajoTallerDto>(`taller/trabajos/${copiar}`);
      Object.assign(nuevo, {
        origen: o.origen,
        numeroOt: o.numeroOt,
        movilId: o.movilId,
        patenteExterna: o.patenteExterna,
        tipoExternoId: o.tipoExternoId,
        conceptoId: o.conceptoId,
        responsable: o.responsable,
        kilometraje: o.kilometraje,
        mecanicoId: o.mecanicoId,
        tipoServicioId: o.tipoServicioId,
        detalle: o.detalle,
      });
    } else if (movil && Number(movil) > 0) {
      Object.assign(nuevo, { movilId: Number(movil), mantencionProgramada: mantencion === '1' });
    }
    this.construir(nuevo);
  }

  private construir(datos: Valores): void {
    const form = construirFormulario(this.campos, datos, !!this.dto());
    if (!this.puedeEditar()) form.disable();
    form.valueChanges.subscribe(() => this.valores.set(form.getRawValue()));
    form.get('movilId')!.valueChanges.subscribe((id) => void this.alElegirMovil(form, id));
    this.valores.set(form.getRawValue());
    this.form.set(form);
    // Al abrir: trae los datos del equipo y, si falta el responsable, lo propone.
    void this.cargarEquipo(form, datos['movilId'], !datos['responsable'] && !this.dto());
  }

  private async alElegirMovil(form: FormGroup, id: number | null): Promise<void> {
    if (!this.esCamion(form.getRawValue())) {
      form.get('mantencionProgramada')!.setValue(false, { emitEvent: false });
    }
    await this.cargarEquipo(form, id, true);
  }

  private async cargarEquipo(
    form: FormGroup,
    id: number | null | undefined,
    proponerResponsable: boolean,
  ): Promise<void> {
    if (!id) {
      this.equipo.set(null);
      return;
    }
    const h = await this.api.get<HistorialEquipoDto>(`taller/equipos/${id}`);
    // Si mientras tanto se eligió otro equipo, esta respuesta ya no sirve.
    if (form !== this.form() || form.get('movilId')!.value !== id) return;
    this.equipo.set(h);
    if (proponerResponsable && this.puedeEditar()) {
      form.get('responsable')!.setValue(h.responsable);
    }
  }

  async guardar(): Promise<void> {
    const form = this.form();
    if (!form) return;
    const v = form.getRawValue() as Valores;
    const falta =
      v['origen'] === 'FLOTA' && !v['movilId']
        ? 'Seleccione el equipo.'
        : v['origen'] === 'EXTERNO' && !String(v['patenteExterna'] ?? '').trim()
          ? 'Indique la patente del equipo externo.'
          : v['origen'] === 'TALLER' && !v['conceptoId']
            ? 'Seleccione el concepto.'
            : null;
    if (form.invalid || falta) {
      form.markAllAsTouched();
      this.mensajes.add({
        severity: 'warn',
        summary: 'Revise los datos',
        detail: falta ?? 'Hay campos obligatorios sin completar.',
      });
      return;
    }
    this.guardando.set(true);
    try {
      const entrada = aEntrada(this.campos, form);
      const d = this.dto();
      const res = d
        ? await this.api.put<TrabajoTallerDto>(`taller/trabajos/${d.id}`, entrada)
        : await this.api.post<TrabajoTallerDto>('taller/trabajos', entrada);
      this.mensajes.add({
        severity: 'success',
        summary: d ? 'Cambios guardados' : 'Trabajo registrado',
        detail: [res.centroCosto, res.numeroOt ? `OT ${res.numeroOt}` : null]
          .filter(Boolean)
          .join(' · '),
      });
      if (d) {
        this.dto.set(res);
        this.construir(res);
      } else {
        await this.router.navigate(['/taller/trabajos', res.id], { replaceUrl: true });
      }
    } finally {
      this.guardando.set(false);
    }
  }

  eliminar(): void {
    const d = this.dto();
    if (!d) return;
    this.confirmacion.confirm({
      header: 'Eliminar trabajo de taller',
      message:
        '¿Eliminar este registro de forma permanente? En Auditoría queda una copia con todos sus datos.',
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Eliminar',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: 'p-button-danger',
      accept: async () => {
        await this.api.eliminar(`taller/trabajos/${d.id}`);
        this.mensajes.add({ severity: 'success', summary: 'Trabajo de taller eliminado' });
        await this.router.navigate(['/taller/trabajos'], { replaceUrl: true });
      },
    });
  }
}
