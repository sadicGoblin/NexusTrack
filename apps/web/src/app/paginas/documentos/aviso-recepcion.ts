import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { type FormGroup } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Message } from 'primeng/message';
import {
  hoyIso,
  type AvisoRecepcionDto,
  type GuiaFleteDto,
  type OrdenCargaDto,
  type OrdenRetiroDto,
  type ResumenRetiroDto,
} from '@nexustrack/shared';
import { ApiService } from '../../nucleo/api.service';
import { CorrelativoPipe, FechaPipe, NumeroPipe, PesosPipe } from '../../nucleo/pipes';
import { SesionService } from '../../nucleo/sesion.service';
import { Cargando } from '../../compartido/cargando';
import { BarraDocumento } from '../../compartido/documentos/barra-documento';
import { ResumenRetiro } from '../../compartido/documentos/resumen-retiro';
import { SelectorPadre } from '../../compartido/documentos/selector-padre';
import { CamposFormulario } from '../../compartido/formulario/campos-formulario';
import {
  aEntrada,
  construirFormulario,
  type CampoFormulario,
} from '../../compartido/formulario/formulario';
import type { ColumnaTabla } from '../../compartido/tabla/tabla-datos';
import { aResumen, COLUMNAS_RETIROS } from './comun';

/** Lo que el aviso muestra de la orden de carga: sus guías valorizan el flete. */
interface Carga {
  id: number;
  numero: number;
  tramo: string | null;
  fechaCarga: string | null;
  totalNeto: number;
  guias: GuiaFleteDto[];
}

/**
 * Aviso de recepción de guías: el documento con que un fletero (conductor tercero) cierra el
 * flete, en lugar de la rendición de los conductores de la casa. No lleva gastos.
 */
@Component({
  selector: 'nt-aviso-recepcion',
  imports: [
    BarraDocumento,
    Cargando,
    ResumenRetiro,
    SelectorPadre,
    CamposFormulario,
    Message,
    RouterLink,
    CorrelativoPipe,
    FechaPipe,
    NumeroPipe,
    PesosPipe,
  ],
  template: `
    @if (creando() && !retiro()) {
      <nt-barra-documento
        titulo="Nuevo aviso de recepción de guías"
        volver="/operacion/avisos-recepcion"
      />
      <nt-selector-padre
        titulo="Órdenes de retiro de fleteros por cerrar"
        instrucciones="Seleccione la orden de retiro del flete. Aparecen las órdenes activas de conductores terceros que aún no tienen aviso; si tienen orden de carga, debe tener sus guías registradas."
        [filas]="candidatos()"
        [columnas]="columnasRetiros"
        [cargando]="cargandoCandidatos()"
        (elegir)="elegirRetiro($event)"
      />
    } @else {
      <nt-barra-documento
        titulo="Aviso de recepción de guías"
        [subtitulo]="resumen() ? resumen()!.conductor + ' · ' + resumen()!.cliente : ''"
        [numero]="dto()?.numero ?? null"
        [estado]="dto()?.estado ?? null"
        [recurso]="'avisos-recepcion/' + dto()?.id"
        volver="/operacion/avisos-recepcion"
        [editable]="editable() && !!form()"
        [anulable]="dto()?.estado === 'EMITIDO'"
        [eliminable]="!!dto()"
        [eliminar]="eliminarDocumento"
        [guardando]="guardando()"
        (guardar)="guardar()"
        (anular)="anular($event)"
      />
      @if (!form()) {
        <nt-cargando class="bloque" />
      }
      @if (dto()?.estado === 'ANULADO') {
        <p-message severity="error" class="aviso"
          >Aviso anulado. Motivo: {{ dto()?.motivoAnulacion }}</p-message
        >
      }
      @if (resumen(); as r) {
        <nt-resumen-retiro [retiro]="r" [completo]="true" />
      }
      @if (form(); as f) {
        <section class="nt-tarjeta">
          <div class="nt-tarjeta-titulo">
            <h2>Aviso</h2>
            <small>Los fleteros no rinden gastos: este documento cierra el flete.</small>
          </div>
          <nt-campos [form]="f" [campos]="campos" [soloLectura]="!editable()" />
        </section>

        <section class="nt-tarjeta">
          <div class="nt-tarjeta-titulo">
            <h2>
              Guías de despacho
              @if (carga(); as c) {
                <a [routerLink]="['/operacion/ordenes-carga', c.id]"
                  >Orden de carga N° {{ c.numero | correlativo }}</a
                >
              }
            </h2>
            @if (carga(); as c) {
              <strong>{{ c.totalNeto | pesos }}</strong>
            }
          </div>
          @if (carga(); as c) {
            <div class="tabla-lineas">
              <table>
                <thead>
                  <tr>
                    <th>G.D. N°</th>
                    <th>Fecha</th>
                    <th>Especie</th>
                    <th>N° contenedor</th>
                    <th>Tramo/Tarifa</th>
                    <th class="num">Cantidad</th>
                    <th class="num">Valor unitario</th>
                    <th class="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  @for (g of c.guias; track g.id) {
                    <tr>
                      <td>{{ g.numeroGuia }}</td>
                      <td>{{ g.fechaGuia | fecha }}</td>
                      <td>{{ g.especie }}</td>
                      <td>{{ g.numeroContenedor }}</td>
                      <td>{{ g.tramoTexto }}</td>
                      <td class="num">{{ g.cantidadTarifa | numero: 2 }}</td>
                      <td class="num">{{ g.valorUnitario | pesos }}</td>
                      <td class="num">{{ g.total | pesos }}</td>
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="7">Valor del flete</td>
                    <td class="num">{{ c.totalNeto | pesos }}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p class="nt-tenue nota">
              Las guías se registran y corrigen en la orden de carga; aquí se muestran para
              valorizar el flete.
            </p>
          } @else {
            <p class="nt-tenue nota">
              El flete no tiene orden de carga: el aviso se emite sin guías valorizadas.
            </p>
          }
        </section>
      }
    }
  `,
  styles: `
    .aviso {
      display: block;
      margin-bottom: 1rem;
    }
    .nt-tarjeta-titulo h2 a {
      margin-left: 0.5rem;
      font-size: 0.85rem;
      font-weight: 500;
    }
    .tabla-lineas {
      overflow-x: auto;
    }
    .tabla-lineas table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.88rem;
    }
    .tabla-lineas th,
    .tabla-lineas td {
      padding: 0.5rem 0.6rem;
      border-bottom: 1px solid var(--p-content-border-color);
      text-align: left;
      white-space: nowrap;
    }
    .tabla-lineas th {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--p-text-muted-color);
      background: var(--nt-tabla-encabezado);
    }
    .tabla-lineas .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .tabla-lineas tfoot td {
      font-weight: 600;
      border-bottom: none;
    }
    .nota {
      margin: 0.75rem 0 0;
      font-size: 0.85rem;
    }
  `,
})
export class AvisoRecepcion {
  private readonly api = inject(ApiService);
  private readonly sesion = inject(SesionService);
  private readonly mensajes = inject(MessageService);
  private readonly router = inject(Router);

  readonly id = input<string>();
  /** Parámetro de consulta: orden de retiro del flete. */
  readonly retiro = input<string>();

  readonly dto = signal<AvisoRecepcionDto | null>(null);
  readonly resumen = signal<ResumenRetiroDto | null>(null);
  readonly carga = signal<Carga | null>(null);
  readonly candidatos = signal<Record<string, unknown>[]>([]);
  readonly cargandoCandidatos = signal(false);
  readonly form = signal<FormGroup | null>(null);
  readonly guardando = signal(false);

  readonly columnasRetiros: ColumnaTabla[] = [
    ...COLUMNAS_RETIROS,
    { campo: 'empresa', titulo: 'Empresa', filtro: 'lista' },
    { campo: 'ordenCargaNumero', titulo: 'Orden carga', tipo: 'correlativo' },
  ];
  readonly creando = computed(() => !this.id());
  readonly editable = computed(
    () => this.sesion.puede('editarFinanzas') && (!this.dto() || this.dto()!.estado === 'EMITIDO'),
  );

  readonly campos: CampoFormulario[] = [
    { campo: 'fecha', etiqueta: 'Fecha del aviso', tipo: 'fecha', requerido: true },
    {
      campo: 'retiradoEn',
      etiqueta: 'Retirado en',
      tipo: 'texto',
      ancho: 2,
      mayusculas: true,
      max: 150,
      ayuda: 'Por defecto, el depósito de retiro de la orden.',
    },
    { campo: 'conEstadia', etiqueta: 'Estadía', tipo: 'booleano' },
    {
      campo: 'productos',
      etiqueta: 'Productos',
      tipo: 'texto',
      ancho: 2,
      mayusculas: true,
      max: 300,
      placeholder: '1 CONT. C/R',
    },
    { campo: 'observaciones', etiqueta: 'Observaciones', tipo: 'texto', ancho: 2, max: 1000 },
  ];

  constructor() {
    effect(() => {
      const id = this.id();
      const retiro = this.retiro();
      untracked(() => void this.cargar(id, retiro));
    });
  }

  private async cargar(id?: string, retiroId?: string): Promise<void> {
    if (id) {
      const d = await this.api.get<AvisoRecepcionDto>(`avisos-recepcion/${id}`);
      this.dto.set(d);
      this.resumen.set(d.retiro);
      this.carga.set(
        d.ordenCargaId
          ? {
              id: d.ordenCargaId,
              numero: d.ordenCargaNumero!,
              tramo: d.tramo,
              fechaCarga: d.fechaCarga,
              totalNeto: d.totalNeto,
              guias: d.guias,
            }
          : null,
      );
      this.construir();
    } else if (retiroId) {
      const o = await this.api.get<OrdenRetiroDto>(`ordenes-retiro/${retiroId}`);
      this.resumen.set(aResumen(o));
      this.carga.set(
        o.ordenCargaId
          ? await this.api.get<OrdenCargaDto>(`ordenes-carga/${o.ordenCargaId}`)
          : null,
      );
      this.construir();
    } else {
      this.cargandoCandidatos.set(true);
      try {
        this.candidatos.set(
          (await this.api.get<OrdenRetiroDto[]>('ordenes-retiro', {
            porAvisar: true,
          })) as unknown as Record<string, unknown>[],
        );
      } finally {
        this.cargandoCandidatos.set(false);
      }
    }
  }

  elegirRetiro(id: number): void {
    void this.router.navigate([], { queryParams: { retiro: id } });
  }

  private construir(): void {
    const d = this.dto();
    const r = this.resumen()!;
    const form = construirFormulario(
      this.campos,
      d ?? { fecha: hoyIso(), retiradoEn: r.depositoRetiro, conEstadia: false },
      !!d,
    );
    if (!this.editable()) form.disable();
    this.form.set(form);
  }

  async guardar(): Promise<void> {
    const form = this.form();
    const r = this.resumen();
    if (!form || !r) return;
    if (form.invalid) {
      form.markAllAsTouched();
      this.mensajes.add({
        severity: 'warn',
        summary: 'Revise los datos',
        detail: 'Hay campos obligatorios sin completar.',
      });
      return;
    }
    this.guardando.set(true);
    try {
      const entrada = { ...aEntrada(this.campos, form), ordenRetiroId: r.id };
      const d = this.dto();
      const res = d
        ? await this.api.put<AvisoRecepcionDto>(`avisos-recepcion/${d.id}`, entrada)
        : await this.api.post<AvisoRecepcionDto>('avisos-recepcion', entrada);
      this.mensajes.add({
        severity: 'success',
        summary: d ? 'Cambios guardados' : 'Aviso de recepción emitido',
        detail: `N° ${String(res.numero).padStart(6, '0')}`,
      });
      if (d) {
        this.dto.set(res);
        this.construir();
      } else {
        await this.router.navigate(['/operacion/avisos-recepcion', res.id], { replaceUrl: true });
      }
    } finally {
      this.guardando.set(false);
    }
  }

  /** Solo administradores (ver BarraDocumento). */
  readonly eliminarDocumento = async (): Promise<void> => {
    const d = this.dto();
    if (!d) return;
    await this.api.eliminar(`avisos-recepcion/${d.id}`);
    this.mensajes.add({
      severity: 'success',
      summary: 'Aviso de recepción eliminado',
      detail: `N° ${String(d.numero).padStart(6, '0')}`,
    });
    await this.router.navigate(['/operacion/avisos-recepcion'], { replaceUrl: true });
  };

  async anular(motivo: string): Promise<void> {
    const d = this.dto();
    if (!d) return;
    this.dto.set(
      await this.api.post<AvisoRecepcionDto>(`avisos-recepcion/${d.id}/anular`, { motivo }),
    );
    this.construir();
    this.mensajes.add({
      severity: 'success',
      summary: 'Aviso anulado',
      detail: 'La orden de retiro vuelve a quedar activa.',
    });
  }
}
