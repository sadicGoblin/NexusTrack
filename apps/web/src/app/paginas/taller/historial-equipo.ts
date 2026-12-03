import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Button } from 'primeng/button';
import { Select } from 'primeng/select';
import { Tag } from 'primeng/tag';
import {
  CodigoTipoMovil,
  ESTADO_MANTENCION_ETIQUETA,
  type HistorialEquipoDto,
} from '@nexustrack/shared';
import { ApiService } from '../../nucleo/api.service';
import { DatosMaestrosService } from '../../nucleo/datos-maestros.service';
import { FechaPipe, NumeroPipe } from '../../nucleo/pipes';
import { SesionService } from '../../nucleo/sesion.service';
import { Cargando } from '../../compartido/cargando';
import { Dato } from '../../compartido/documentos/dato';
import { TablaDatos, type ColumnaTabla } from '../../compartido/tabla/tabla-datos';
import { COLUMNAS_TRABAJOS, severidadMantencion, textoFaltan, totalesTrabajos } from './comun';

const TODOS_LOS_TIPOS = Object.values(CodigoTipoMovil);

/**
 * Historial de un equipo: todas sus órdenes de trabajo y, si es un camión de las empresas socias,
 * su mantención programada y las lecturas de kilometraje con que se calcula.
 */
@Component({
  selector: 'nt-historial-equipo',
  imports: [
    FormsModule,
    RouterLink,
    Button,
    Select,
    Tag,
    Cargando,
    Dato,
    TablaDatos,
    FechaPipe,
    NumeroPipe,
  ],
  template: `
    <div class="nt-encabezado">
      <div>
        <h1>Historial por equipo</h1>
        <p>Órdenes de trabajo del taller y mantenciones programadas de una unidad.</p>
      </div>
      <div class="nt-encabezado-acciones">
        <p-select
          class="selector"
          [options]="opciones()"
          [ngModel]="movilId()"
          (ngModelChange)="elegir($event)"
          optionLabel="label"
          optionValue="value"
          [filter]="true"
          filterBy="label,detalle"
          placeholder="Seleccione un equipo"
          appendTo="body"
          ariaLabel="Equipo"
        >
          <ng-template #item let-o>
            <div class="nt-fila" style="width: 100%">
              <span>{{ o.label }}</span>
              <span class="nt-opcion-detalle">{{ o.detalle }}</span>
            </div>
          </ng-template>
        </p-select>
      </div>
    </div>

    @if (cargando()) {
      <nt-cargando class="bloque" />
    } @else if (!historial()) {
      <section class="nt-tarjeta">
        <p class="nt-tenue vacio">
          <i class="pi pi-search"></i> Seleccione un equipo para ver sus órdenes de trabajo.
        </p>
      </section>
    }

    @if (historial(); as h) {
      <section class="nt-tarjeta">
        <div class="nt-tarjeta-titulo">
          <h2>{{ h.patente }}</h2>
          @if (!h.mantencion && puedeEditar()) {
            <p-button
              icon="pi pi-plus"
              label="Nuevo trabajo"
              size="small"
              routerLink="/taller/trabajos/nuevo"
              [queryParams]="{ movil: h.movilId }"
            />
          }
        </div>
        <div class="datos">
          <nt-dato etiqueta="Tipo" [valor]="h.tipo" />
          <nt-dato etiqueta="Marca y modelo" [valor]="marcaModelo()" />
          <nt-dato etiqueta="Año" [valor]="h.anio" />
          <nt-dato etiqueta="Empresa" [valor]="h.empresa" />
          <nt-dato etiqueta="Responsable (asignación vigente)" [valor]="h.responsable" />
        </div>
      </section>

      @if (h.mantencion; as m) {
        <section class="nt-tarjeta" [class]="'mantencion ' + m.estado">
          <div class="nt-tarjeta-titulo">
            <h2>
              Mantención programada
              <p-tag
                [value]="etiqueta(m.estado)"
                [severity]="severidad(m.estado)"
                [rounded]="true"
              />
            </h2>
            @if (puedeEditar()) {
              <div class="nt-fila">
                <p-button
                  icon="pi pi-plus"
                  label="Nuevo trabajo"
                  size="small"
                  severity="secondary"
                  [outlined]="true"
                  routerLink="/taller/trabajos/nuevo"
                  [queryParams]="{ movil: h.movilId }"
                />
                <p-button
                  icon="pi pi-wrench"
                  label="Registrar mantención programada"
                  size="small"
                  routerLink="/taller/trabajos/nuevo"
                  [queryParams]="{ movil: h.movilId, mantencion: 1 }"
                />
              </div>
            }
          </div>
          @if (m.alerta) {
            <p class="alerta"><i class="pi pi-exclamation-triangle"></i> {{ m.alerta }}</p>
          }
          @if (m.estado === 'SIN_REGISTRO') {
            <p class="nt-tenue nota">
              Aún no hay una mantención programada registrada para este camión. Regístrela con su
              kilometraje y desde ahí se contará la siguiente.
            </p>
          }
          <div class="nt-totales izquierda">
            <div class="total">
              <span>Km actual</span>
              <strong>{{ m.kmActual === null ? '—' : (m.kmActual | numero) }}</strong>
              <small>{{ m.origenKmActual }} {{ m.fechaKmActual | fecha }}</small>
            </div>
            <div class="total">
              <span>Última mantención</span>
              <strong>{{
                m.ultimaMantencionKm === null ? '—' : (m.ultimaMantencionKm | numero)
              }}</strong>
              <small>{{ m.ultimaMantencionFecha | fecha }}</small>
            </div>
            <div class="total">
              <span>Cada</span>
              <strong>{{ m.intervaloKm | numero }}</strong>
              <small>km</small>
            </div>
            <div class="total">
              <span>Próxima</span>
              <strong>{{ m.proximaKm === null ? '—' : (m.proximaKm | numero) }}</strong>
              <small>km</small>
            </div>
            <div class="total principal">
              <span>Situación</span>
              <strong>{{ faltan(m.faltanKm) || '—' }}</strong>
            </div>
          </div>
        </section>
      }

      <nt-tabla
        [filas]="h.trabajos"
        [columnas]="columnasTrabajos"
        [titulo]="'Trabajos de taller · ' + h.patente"
        claveEstado="taller-historial-trabajos"
        [totales]="totales"
        (seleccionar)="abrirTrabajo($event)"
      />

      @if (h.lecturas.length) {
        <h2 class="subtitulo">Lecturas de kilometraje</h2>
        <nt-tabla
          [filas]="h.lecturas"
          [columnas]="columnasLecturas"
          [titulo]="'Lecturas de kilometraje · ' + h.patente"
          claveEstado="taller-historial-lecturas"
          [clicable]="false"
        />
      }
    }
  `,
  styles: `
    .selector {
      min-width: 18rem;
    }
    .vacio {
      margin: 0;
    }
    .datos {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
      gap: 0.9rem 1.25rem;
    }
    .mantencion {
      border-left: 4px solid var(--p-content-border-color);
      h2 {
        display: flex;
        align-items: center;
        gap: 0.6rem;
      }
      &.VENCIDA {
        border-left-color: var(--p-red-500);
      }
      &.PROXIMA {
        border-left-color: var(--p-amber-500);
      }
      &.AL_DIA {
        border-left-color: var(--p-green-500);
      }
    }
    .alerta {
      margin: 0 0 0.5rem;
      font-weight: 600;
    }
    .VENCIDA .alerta {
      color: var(--p-red-500);
    }
    .PROXIMA .alerta {
      color: var(--p-amber-600);
    }
    .nota {
      margin: 0 0 0.5rem;
      font-size: 0.9rem;
    }
    .izquierda {
      justify-content: flex-start;
      .total {
        text-align: left;
      }
      small {
        display: block;
        font-size: 0.75rem;
        color: var(--p-text-muted-color);
      }
    }
    .subtitulo {
      font-size: 1rem;
      font-weight: 600;
      margin: 1.5rem 0 0.75rem;
    }
  `,
})
export class HistorialEquipo {
  private readonly api = inject(ApiService);
  private readonly maestros = inject(DatosMaestrosService);
  private readonly sesion = inject(SesionService);
  private readonly router = inject(Router);

  readonly id = input<string>();

  readonly historial = signal<HistorialEquipoDto | null>(null);
  readonly cargando = signal(false);
  readonly movilId = computed(() => Number(this.id()) || null);
  readonly puedeEditar = computed(() => this.sesion.puede('editarTaller'));
  readonly opciones = computed(() => this.maestros.opcionesMoviles(TODOS_LOS_TIPOS));
  readonly marcaModelo = computed(() => {
    const h = this.historial();
    return h ? [h.marca, h.modelo].filter(Boolean).join(' ') : '';
  });

  readonly columnasTrabajos: ColumnaTabla[] = COLUMNAS_TRABAJOS.filter(
    (c) => !['centroCosto', 'equipo', 'cliente'].includes(c.campo),
  ).map((c) => (c.campo === 'mantencionProgramada' ? { ...c, oculta: false } : c));
  readonly columnasLecturas: ColumnaTabla[] = [
    { campo: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
    { campo: 'kilometraje', titulo: 'Kilometraje', tipo: 'numero' },
    { campo: 'origen', titulo: 'Origen', filtro: 'lista' },
  ];
  readonly totales = totalesTrabajos;
  readonly etiqueta = (estado: keyof typeof ESTADO_MANTENCION_ETIQUETA) =>
    ESTADO_MANTENCION_ETIQUETA[estado];
  readonly severidad = severidadMantencion;
  readonly faltan = textoFaltan;

  constructor() {
    void this.maestros.asegurar('moviles');
    effect(() => {
      const id = this.movilId();
      untracked(() => void this.cargar(id));
    });
  }

  private async cargar(id: number | null): Promise<void> {
    this.historial.set(null);
    if (!id) return;
    this.cargando.set(true);
    try {
      this.historial.set(await this.api.get<HistorialEquipoDto>(`taller/equipos/${id}`));
    } finally {
      this.cargando.set(false);
    }
  }

  elegir(id: number | null): void {
    void this.router.navigate(id ? ['/taller/equipos', id] : ['/taller/equipos']);
  }

  abrirTrabajo(fila: { id: number }): void {
    void this.router.navigate(['/taller/trabajos', fila.id]);
  }
}
