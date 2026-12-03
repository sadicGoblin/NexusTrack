import { Component, computed, inject, signal, type OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Tag } from 'primeng/tag';
import {
  configMantencion,
  ESTADO_MANTENCION_ETIQUETA,
  type EstadoMantencion,
  type MantencionProgramadaDto,
} from '@nexustrack/shared';
import { ApiService } from '../../nucleo/api.service';
import { DatosMaestrosService } from '../../nucleo/datos-maestros.service';
import { NumeroPipe } from '../../nucleo/pipes';
import { TablaDatos, type ColumnaTabla } from '../../compartido/tabla/tabla-datos';
import { severidadEtiquetaMantencion, severidadMantencion } from './comun';

const ORDEN: EstadoMantencion[] = ['VENCIDA', 'PROXIMA', 'AL_DIA', 'SIN_REGISTRO'];

/**
 * Mantenciones programadas por kilometraje de los camiones de las empresas socias: cuánto falta
 * para la próxima según el último kilometraje registrado al cargar combustible.
 */
@Component({
  selector: 'nt-mantenciones-programadas',
  imports: [TablaDatos, Tag, NumeroPipe],
  template: `
    <div class="nt-encabezado">
      <div>
        <h1>Mantenciones programadas</h1>
        <p>
          Camiones de las empresas socias. La mantención toca cada
          {{ config().kmAnteriores | numero }} km en los camiones anteriores a
          {{ config().anioCorte }} y cada {{ config().kmDesdeCorte | numero }} km desde
          {{ config().anioCorte }}; se avisa {{ config().kmAlerta | numero }} km antes. El
          kilometraje actual es el último anotado al cargar combustible.
        </p>
      </div>
      <div class="nt-encabezado-acciones resumen">
        @for (r of resumen(); track r.estado) {
          <p-tag [value]="r.texto" [severity]="r.severidad" [rounded]="true" />
        }
      </div>
    </div>
    <nt-tabla
      [filas]="filas()"
      [columnas]="columnas"
      titulo="Mantenciones programadas"
      [cargando]="cargando()"
      claveEstado="taller-mantenciones"
      (seleccionar)="abrir($event)"
    />
  `,
  styles: `
    .resumen {
      gap: 0.4rem;
    }
  `,
})
export class MantencionesProgramadas implements OnInit {
  private readonly api = inject(ApiService);
  private readonly maestros = inject(DatosMaestrosService);
  private readonly router = inject(Router);

  readonly mantenciones = signal<MantencionProgramadaDto[]>([]);
  readonly cargando = signal(true);

  readonly config = computed(() => configMantencion((clave) => this.maestros.parametro(clave)));

  /** Del más urgente al menos: vencidas, próximas, al día y sin registro. */
  readonly filas = computed(() =>
    [...this.mantenciones()]
      .sort(
        (a, b) =>
          ORDEN.indexOf(a.estado) - ORDEN.indexOf(b.estado) ||
          (a.faltanKm ?? 0) - (b.faltanKm ?? 0) ||
          a.patente.localeCompare(b.patente),
      )
      .map((m) => ({
        ...m,
        id: m.movilId,
        estadoTexto: ESTADO_MANTENCION_ETIQUETA[m.estado],
        equipo: [m.marca, m.modelo].filter(Boolean).join(' '),
      })),
  );

  readonly resumen = computed(() =>
    ORDEN.map((estado) => {
      const n = this.mantenciones().filter((m) => m.estado === estado).length;
      return {
        estado,
        n,
        texto: `${ESTADO_MANTENCION_ETIQUETA[estado]}: ${n}`,
        severidad: severidadMantencion(estado),
      };
    }).filter((r) => r.n > 0),
  );

  readonly columnas: ColumnaTabla[] = [
    {
      campo: 'estadoTexto',
      titulo: 'Estado',
      tipo: 'etiqueta',
      severidad: severidadEtiquetaMantencion,
      ancho: '8rem',
    },
    { campo: 'patente', titulo: 'Patente', ancho: '7rem' },
    { campo: 'tipo', titulo: 'Tipo', filtro: 'lista', oculta: true },
    { campo: 'equipo', titulo: 'Marca y modelo', oculta: true },
    { campo: 'anio', titulo: 'Año', filtro: 'numero' },
    { campo: 'empresa', titulo: 'Empresa', filtro: 'lista', ancho: '13rem' },
    { campo: 'responsable', titulo: 'Responsable', filtro: 'lista', ancho: '13rem' },
    { campo: 'kmActual', titulo: 'Km actual', tipo: 'numero' },
    { campo: 'fechaKmActual', titulo: 'Fecha km actual', tipo: 'fecha' },
    { campo: 'origenKmActual', titulo: 'Origen del km', oculta: true, ancho: '14rem' },
    { campo: 'ultimaMantencionKm', titulo: 'Última mantención (km)', tipo: 'numero' },
    { campo: 'ultimaMantencionFecha', titulo: 'Fecha última mantención', tipo: 'fecha' },
    { campo: 'intervaloKm', titulo: 'Cada (km)', tipo: 'numero' },
    { campo: 'proximaKm', titulo: 'Próxima (km)', tipo: 'numero' },
    { campo: 'faltanKm', titulo: 'Faltan (km)', tipo: 'numero' },
  ];

  async ngOnInit(): Promise<void> {
    try {
      const [mantenciones] = await Promise.all([
        this.api.get<MantencionProgramadaDto[]>('taller/mantenciones'),
        this.maestros.asegurar('parametros'),
      ]);
      this.mantenciones.set(mantenciones);
    } finally {
      this.cargando.set(false);
    }
  }

  abrir(fila: { movilId: number }): void {
    void this.router.navigate(['/taller/equipos', fila.movilId]);
  }
}
