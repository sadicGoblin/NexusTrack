import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Button } from 'primeng/button';
import { InputNumber } from 'primeng/inputnumber';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { Select } from 'primeng/select';
import { SelectButton } from 'primeng/selectbutton';
import { Tooltip } from 'primeng/tooltip';
import {
  calcularRendicion,
  GRUPOS_MOVIL,
  hoyIso,
  ORIGEN_ESTADIA,
  sumarDias,
  TIPOS_REMOLQUE,
  totalViatico,
  type OrdenCargaDto,
  type OrdenRetiroDto,
  type RendicionDto,
  type ResumenRetiroDto,
  type SugerenciaAsignacionDto,
} from '@nexustrack/shared';
import { ApiService } from '../../nucleo/api.service';
import { DatosMaestrosService } from '../../nucleo/datos-maestros.service';
import { dateAIso, isoADate } from '../../nucleo/fechas';
import { CorrelativoPipe, FechaPipe, NumeroPipe, PesosPipe } from '../../nucleo/pipes';
import { SesionService } from '../../nucleo/sesion.service';
import { Cargando } from '../../compartido/cargando';
import { BarraDocumento } from '../../compartido/documentos/barra-documento';
import { CuentaConductor } from '../../compartido/documentos/cuenta-conductor';
import { Dato } from '../../compartido/documentos/dato';
import { RecorridoGps } from '../../compartido/documentos/recorrido-gps';
import { ResumenRetiro } from '../../compartido/documentos/resumen-retiro';
import { SelectorPadre } from '../../compartido/documentos/selector-padre';
import { CampoFecha } from '../../compartido/formulario/campo-fecha';
import { CamposFormulario } from '../../compartido/formulario/campos-formulario';
import { RutInput } from '../../compartido/formulario/rut';
import {
  aEntrada,
  construirFormulario,
  validadorRut,
  type CampoFormulario,
} from '../../compartido/formulario/formulario';
import type { ColumnaTabla } from '../../compartido/tabla/tabla-datos';
import { aResumen, COLUMNAS_RETIROS } from './comun';

type FormViatico = FormGroup<{
  fecha: FormControl<Date | null>;
  desayuno: FormControl<number | null>;
  almuerzo: FormControl<number | null>;
  comida: FormControl<number | null>;
}>;

type FormGasto = FormGroup<{
  tipoDocumentoId: FormControl<number | null>;
  numeroDocumento: FormControl<string | null>;
  rutProveedor: FormControl<string | null>;
  fecha: FormControl<Date | null>;
  monto: FormControl<number | null>;
  itemGastoId: FormControl<number | null>;
  observaciones: FormControl<string | null>;
}>;

/** En una estadía, salida y llegada son el inicio y el término de la estadía. */
const ETIQUETAS_ESTADIA: Record<string, Partial<CampoFormulario>> = {
  fechaSalida: { etiqueta: 'Inicio de la estadía', requerido: true },
  horaSalida: { etiqueta: 'Hora inicio' },
  fechaLlegada: { etiqueta: 'Término de la estadía' },
  horaLlegada: { etiqueta: 'Hora término' },
};

interface CabeceraCarga {
  id: number;
  numero: number;
  hojaRuta: number | null;
  tramo: string | null;
  fechaCarga: string;
  horaCarga: string | null;
  packingCarga: string | null;
  patenteCamion: string;
  patenteRemolque: string | null;
  totalNeto: number | null;
}

@Component({
  selector: 'nt-rendicion',
  imports: [
    BarraDocumento,
    Cargando,
    CuentaConductor,
    RecorridoGps,
    ResumenRetiro,
    SelectorPadre,
    CamposFormulario,
    Dato,
    ReactiveFormsModule,
    Button,
    CampoFecha,
    RutInput,
    InputNumber,
    InputText,
    Select,
    SelectButton,
    Message,
    Tooltip,
    RouterLink,
    PesosPipe,
    CorrelativoPipe,
    FechaPipe,
    NumeroPipe,
  ],
  templateUrl: './rendicion.html',
})
export class Rendicion {
  private readonly api = inject(ApiService);
  private readonly maestros = inject(DatosMaestrosService);
  private readonly sesion = inject(SesionService);
  private readonly mensajes = inject(MessageService);
  private readonly router = inject(Router);

  readonly id = input<string>();
  /** Parámetro de consulta: orden de retiro que se rinde. */
  readonly retiro = input<string>();
  /** Parámetro de consulta anterior: orden de carga cuya orden de retiro se rinde. */
  readonly carga = input<string>();
  /** Dato de la ruta: nueva rendición de estadía (sin orden de carga). */
  readonly estadia = input(false);

  readonly dto = signal<RendicionDto | null>(null);
  readonly cabecera = signal<CabeceraCarga | null>(null);
  readonly resumen = signal<ResumenRetiroDto | null>(null);
  readonly candidatos = signal<Record<string, unknown>[]>([]);
  readonly cargandoCandidatos = signal(false);
  readonly form = signal<FormGroup | null>(null);
  readonly viaticos = signal<FormArray<FormViatico> | null>(null);
  readonly gastos = signal<FormArray<FormGasto> | null>(null);
  readonly valores = signal<{ cabecera: Record<string, any>; viaticos: any[]; gastos: any[] }>({
    cabecera: {},
    viaticos: [],
    gastos: [],
  });
  readonly guardando = signal(false);
  readonly mostrarRecorrido = signal(false);
  readonly sugerencia = signal<string | null>(null);
  readonly origenEstadia = ORIGEN_ESTADIA;

  readonly esEstadia = computed(() =>
    this.dto() ? this.dto()!.tipo === 'ESTADIA' : this.estadia(),
  );
  /** Anticipo de la estadía ya emitida: vale de dinero que la apunta. */
  readonly puedeAnticipar = computed(
    () =>
      this.esEstadia() && this.dto()?.estado === 'EMITIDO' && this.sesion.puede('editarFinanzas'),
  );
  readonly listado = computed(() =>
    this.esEstadia() ? '/operacion/estadias' : '/operacion/rendiciones',
  );
  readonly hojaRuta = computed(() => this.dto()?.hojaRuta ?? this.cabecera()?.hojaRuta ?? null);
  /** Id de la hoja de ruta para su enlace: «C<orden de carga>», «R<rendición>» o «E<estadía>». */
  readonly idHojaRuta = computed(() => {
    const d = this.dto();
    if (d?.tipo === 'ESTADIA') return `E${d.id}`;
    const c = this.cabecera();
    if (c) return `C${c.id}`;
    return d ? `R${d.id}` : null;
  });
  readonly subtitulo = computed(() => {
    const r = this.resumen();
    if (r) return `${r.conductor} · ${r.cliente}`;
    const d = this.dto();
    return d ? `${d.conductor} · ${d.destino}` : '';
  });
  /** Patente para el recorrido GPS: la de la orden de carga o la elegida en la estadía. */
  readonly patenteGps = computed(() => {
    if (!this.esEstadia()) return this.cabecera()?.patenteCamion ?? this.resumen()?.camion ?? '';
    const id = this.valores().cabecera['camionId'];
    return this.maestros.moviles().find((m) => m.id === id)?.patente ?? '';
  });
  /** Cuenta del conductor: la estadía cuenta como un flete más (clave E<id>). */
  readonly conductorCuenta = computed<number | null>(() =>
    this.esEstadia()
      ? (this.valores().cabecera['conductorId'] ?? null)
      : (this.resumen()?.conductorId ?? null),
  );
  readonly claveCuenta = computed(() =>
    this.esEstadia() ? `E${this.dto()?.id ?? 0}` : `R${this.resumen()?.id ?? 0}`,
  );

  readonly columnasRetiros: ColumnaTabla[] = [
    ...COLUMNAS_RETIROS,
    { campo: 'ordenCargaNumero', titulo: 'Orden carga', tipo: 'correlativo' },
  ];
  readonly creando = computed(() => !this.id());
  readonly editable = computed(
    () => this.sesion.puede('editarFinanzas') && (!this.dto() || this.dto()!.estado === 'EMITIDO'),
  );
  readonly totales = computed(() => {
    const v = this.valores();
    return calcularRendicion({ ...v.cabecera, viaticos: v.viaticos, gastos: v.gastos });
  });

  /** Salida y llegada anotadas ("AAAA-MM-DDTHH:mm"), aunque no estén guardadas: el recorrido GPS
   *  se puede revisar mientras se ingresa la rendición. */
  readonly salidaGps = computed(() => this.momento('fechaSalida', 'horaSalida', '00:00'));
  readonly llegadaGps = computed(() => this.momento('fechaLlegada', 'horaLlegada', '23:59'));

  private momento(fecha: string, hora: string, horaPorDefecto: string): string | null {
    const c = this.valores().cabecera;
    const dia = dateAIso(c[fecha]);
    return dia ? `${dia}T${c[hora] || horaPorDefecto}` : null;
  }

  readonly camposEstadia: CampoFormulario[] = [
    {
      campo: 'conductorId',
      etiqueta: 'Conductor',
      tipo: 'select',
      requerido: true,
      ancho: 2,
      opciones: () => this.maestros.opcionesConductores(),
    },
    {
      campo: 'destinoId',
      etiqueta: 'Lugar de la estadía (destino)',
      tipo: 'select',
      requerido: true,
      opciones: (v) => this.maestros.opcionesCatalogo('CIUDAD', v['destinoId']),
    },
    {
      campo: 'camionId',
      etiqueta: 'Patente camión',
      tipo: 'select',
      requerido: true,
      opciones: () => this.maestros.opcionesMoviles(GRUPOS_MOVIL.camion),
    },
    {
      campo: 'remolqueId',
      etiqueta: 'Patente remolque',
      tipo: 'select',
      opciones: () => this.maestros.opcionesMoviles(TIPOS_REMOLQUE),
    },
  ];

  private readonly camposViajeBase: CampoFormulario[] = [
    { campo: 'fecha', etiqueta: 'Fecha de rendición', tipo: 'fecha', requerido: true },
    { campo: 'fechaSalida', etiqueta: 'Fecha salida', tipo: 'fecha' },
    { campo: 'horaSalida', etiqueta: 'Hora salida', tipo: 'hora' },
    { campo: 'odometroInicial', etiqueta: 'Odómetro inicial', tipo: 'entero', min: 0 },
    {
      campo: 'horometroInicial',
      etiqueta: 'Horómetro inicial',
      tipo: 'decimal',
      decimales: 1,
      min: 0,
    },
    { campo: 'fechaEntrega', etiqueta: 'Fecha de entrega', tipo: 'fecha' },
    { campo: 'fechaLlegada', etiqueta: 'Fecha llegada', tipo: 'fecha' },
    { campo: 'horaLlegada', etiqueta: 'Hora llegada', tipo: 'hora' },
    { campo: 'odometroFinal', etiqueta: 'Odómetro final', tipo: 'entero', min: 0 },
    { campo: 'horometroFinal', etiqueta: 'Horómetro final', tipo: 'decimal', decimales: 1, min: 0 },
    {
      campo: 'sitioEntregaId',
      etiqueta: 'Sitio de entrega',
      tipo: 'select',
      opciones: (v) => this.maestros.opcionesCatalogo('SITIO_ENTREGA', v['sitioEntregaId']),
    },
    { campo: 'observaciones', etiqueta: 'Observaciones', tipo: 'texto', ancho: 2, max: 1000 },
    {
      campo: 'kmRecorridos',
      etiqueta: 'Kilómetros recorridos',
      tipo: 'calculado',
      calcular: () =>
        this.totales().kmRecorridos !== null
          ? `${this.totales().kmRecorridos!.toLocaleString('es-CL')} km`
          : '',
    },
    {
      campo: 'horasMotor',
      etiqueta: 'Total horas',
      tipo: 'calculado',
      calcular: () =>
        this.totales().horasMotor !== null
          ? `${this.totales().horasMotor!.toLocaleString('es-CL')} h`
          : '',
      ayuda: 'Motor del remolque: horómetro final − inicial.',
    },
  ];

  readonly camposViaje = computed<CampoFormulario[]>(() =>
    this.esEstadia()
      ? this.camposViajeBase.map((c) => ({ ...c, ...ETIQUETAS_ESTADIA[c.campo] }))
      : this.camposViajeBase,
  );

  /** Lo indica el conductor: si el motor del remolque funcionó en el flete (se cobra aparte). */
  readonly opcionesMotor = [
    { label: 'Con motor', value: true },
    { label: 'Sin motor', value: false },
  ];

  readonly camposGastos: CampoFormulario[] = [
    { campo: 'peajes', etiqueta: 'Peajes', tipo: 'pesos' },
    { campo: 'carga', etiqueta: 'Carga', tipo: 'pesos' },
    { campo: 'descarga', etiqueta: 'Descarga', tipo: 'pesos' },
    {
      campo: 'petroleo',
      etiqueta: 'Petróleo',
      tipo: 'pesos',
      ayuda: 'Pagado en ruta con el anticipo.',
    },
  ];
  private readonly campos = computed(() => [
    ...(this.esEstadia() ? this.camposEstadia : []),
    ...this.camposViaje(),
    ...this.camposGastos,
  ]);

  opciones(tipo: 'TIPO_DOCUMENTO' | 'ITEM_GASTO') {
    return this.maestros.opcionesCatalogo(tipo);
  }

  constructor() {
    effect(() => {
      const id = this.id();
      const carga = this.carga();
      const retiro = this.retiro();
      this.estadia();
      untracked(() => void this.cargar(id, carga, retiro));
    });
  }

  private async cargar(id?: string, cargaId?: string, retiroId?: string): Promise<void> {
    await this.maestros.asegurar('catalogos', 'conductores', 'moviles');
    if (id) {
      const d = await this.api.get<RendicionDto>(`rendiciones/${id}`);
      this.dto.set(d);
      this.resumen.set(d.retiro);
      this.cabecera.set(
        d.ordenCargaId
          ? {
              id: d.ordenCargaId,
              numero: d.ordenCargaNumero!,
              hojaRuta: d.hojaRuta,
              tramo: d.tramo,
              fechaCarga: d.fechaCarga!,
              horaCarga: d.horaCarga,
              packingCarga: d.packingCarga,
              patenteCamion: d.patenteCamion,
              patenteRemolque: d.patenteRemolque,
              totalNeto: null,
            }
          : null,
      );
      this.construir();
    } else if (this.estadia()) {
      this.construir();
    } else if (retiroId) {
      // Se rinde la orden de retiro; si tiene orden de carga, se muestran sus datos.
      const o = await this.api.get<OrdenRetiroDto>(`ordenes-retiro/${retiroId}`);
      this.resumen.set(aResumen(o));
      this.cabecera.set(
        o.ordenCargaId
          ? await this.api.get<OrdenCargaDto>(`ordenes-carga/${o.ordenCargaId}`)
          : null,
      );
      this.construir();
    } else if (cargaId) {
      const oc = await this.api.get<OrdenCargaDto>(`ordenes-carga/${cargaId}`);
      this.resumen.set(oc.retiro);
      this.cabecera.set(oc);
      this.construir();
    } else {
      this.cargandoCandidatos.set(true);
      try {
        this.candidatos.set(
          (await this.api.get<OrdenRetiroDto[]>('ordenes-retiro', {
            porRendir: true,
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
    const form = construirFormulario(
      this.campos(),
      d ?? {
        fecha: hoyIso(),
        fechaSalida: this.cabecera()?.fechaCarga ?? this.resumen()?.fechaCarga ?? hoyIso(),
        peajes: 0,
        carga: 0,
        descarga: 0,
        petroleo: 0,
      },
      !!d,
    );
    form.addControl(
      'remolqueConMotor',
      new FormControl<boolean | null>(d?.remolqueConMotor ?? null),
    );
    const viaticos = new FormArray<FormViatico>(
      (d?.viaticos ?? []).map((v) => this.nuevoViatico({ ...v, fecha: isoADate(v.fecha) })),
    );
    const gastos = new FormArray<FormGasto>(
      (d?.gastos ?? []).map((g) => this.nuevoGasto({ ...g, fecha: isoADate(g.fecha) })),
    );
    if (!this.editable()) {
      form.disable();
      viaticos.disable();
      gastos.disable();
    }
    const actualizar = () =>
      this.valores.set({
        cabecera: form.getRawValue(),
        viaticos: viaticos.getRawValue(),
        gastos: gastos.getRawValue(),
      });
    form.valueChanges.subscribe(actualizar);
    viaticos.valueChanges.subscribe(actualizar);
    gastos.valueChanges.subscribe(actualizar);
    if (this.esEstadia())
      form.get('conductorId')!.valueChanges.subscribe((id) => void this.sugerirEquipo(id));
    this.sugerencia.set(null);
    this.form.set(form);
    this.viaticos.set(viaticos);
    this.gastos.set(gastos);
    actualizar();
  }

  /** Estadía: camión y remolque desde la asignación vigente del conductor. */
  private async sugerirEquipo(conductorId: number | null): Promise<void> {
    const form = this.form();
    if (!form || !conductorId) return;
    const s = await this.api.get<SugerenciaAsignacionDto>('asignaciones/sugerencia', {
      conductorId,
    });
    form.patchValue({
      camionId: s.camionId ?? form.value.camionId,
      remolqueId: s.camionId ? s.remolqueId : form.value.remolqueId,
    });
    this.sugerencia.set(
      s.camionId
        ? 'Camión y remolque completados desde la asignación vigente del conductor. Puede modificarlos.'
        : 'El conductor no tiene asignación vigente: complete camión y remolque.',
    );
  }

  private nuevoViatico(v: Record<string, unknown> = {}): FormViatico {
    return new FormGroup({
      fecha: new FormControl<Date | null>((v['fecha'] as Date) ?? null, Validators.required),
      desayuno: new FormControl<number | null>((v['desayuno'] as number) ?? 0, Validators.min(0)),
      almuerzo: new FormControl<number | null>((v['almuerzo'] as number) ?? 0, Validators.min(0)),
      comida: new FormControl<number | null>((v['comida'] as number) ?? 0, Validators.min(0)),
    });
  }

  private nuevoGasto(g: Record<string, unknown> = {}): FormGasto {
    return new FormGroup({
      tipoDocumentoId: new FormControl<number | null>((g['tipoDocumentoId'] as number) ?? null),
      numeroDocumento: new FormControl<string | null>(
        (g['numeroDocumento'] as string) ?? null,
        Validators.maxLength(40),
      ),
      rutProveedor: new FormControl<string | null>(
        (g['rutProveedor'] as string) ?? null,
        validadorRut((g['rutProveedor'] as string) ?? null),
      ),
      fecha: new FormControl<Date | null>((g['fecha'] as Date) ?? null),
      monto: new FormControl<number | null>((g['monto'] as number) ?? null, [
        Validators.required,
        Validators.min(1),
      ]),
      itemGastoId: new FormControl<number | null>((g['itemGastoId'] as number) ?? null),
      observaciones: new FormControl<string | null>(
        (g['observaciones'] as string) ?? null,
        Validators.maxLength(300),
      ),
    });
  }

  /** Nuevo día de viático: el siguiente al último registrado, o la fecha de salida. */
  agregarViatico(): void {
    const lista = this.viaticos();
    if (!lista) return;
    const ultimo = dateAIso(lista.at(lista.length - 1)?.controls.fecha.value);
    const base = ultimo
      ? sumarDias(ultimo, 1)
      : (dateAIso(this.form()?.get('fechaSalida')?.value) ?? hoyIso());
    lista.push(this.nuevoViatico({ fecha: isoADate(base) }));
  }

  agregarGasto(): void {
    this.gastos()?.push(this.nuevoGasto({ fecha: this.form()?.get('fechaSalida')?.value ?? null }));
  }

  totalDia(i: number): number {
    return totalViatico(this.valores().viaticos[i] ?? {});
  }

  async guardar(): Promise<void> {
    const form = this.form();
    const viaticos = this.viaticos();
    const gastos = this.gastos();
    const retiro = this.resumen();
    const estadia = this.esEstadia();
    if (!form || !viaticos || !gastos || (!estadia && !retiro)) return;
    if (form.invalid || viaticos.invalid || gastos.invalid) {
      for (const f of [form, viaticos, gastos]) f.markAllAsTouched();
      this.mensajes.add({
        severity: 'warn',
        summary: 'Revise los datos',
        detail: 'Hay campos obligatorios o con errores en la rendición.',
      });
      return;
    }
    const entrada = {
      ...aEntrada(this.campos(), form),
      tipo: estadia ? 'ESTADIA' : 'FLETE',
      remolqueConMotor: form.get('remolqueConMotor')!.value,
      ordenRetiroId: estadia ? null : retiro!.id,
      viaticos: viaticos.getRawValue().map((v) => ({ ...v, fecha: dateAIso(v.fecha) })),
      gastos: gastos
        .getRawValue()
        .map((g) => ({ ...g, fecha: dateAIso(g.fecha), rutProveedor: g.rutProveedor || null })),
    };
    this.guardando.set(true);
    try {
      const d = this.dto();
      const res = d
        ? await this.api.put<RendicionDto>(`rendiciones/${d.id}`, entrada)
        : await this.api.post<RendicionDto>('rendiciones', entrada);
      this.mensajes.add({
        severity: 'success',
        summary: d ? 'Cambios guardados' : estadia ? 'Estadía emitida' : 'Rendición emitida',
        detail: `N° ${String(res.numero).padStart(6, '0')}`,
      });
      if (d) {
        this.dto.set(res);
        this.construir();
      } else {
        await this.router.navigate([this.listado(), res.id], { replaceUrl: true });
      }
    } finally {
      this.guardando.set(false);
    }
  }

  /** Solo administradores (ver BarraDocumento). */
  readonly eliminarDocumento = async (): Promise<void> => {
    const d = this.dto();
    if (!d) return;
    await this.api.eliminar(`rendiciones/${d.id}`);
    this.mensajes.add({
      severity: 'success',
      summary: 'Rendición eliminada',
      detail: `N° ${String(d.numero).padStart(6, '0')}`,
    });
    await this.router.navigate([this.listado()], { replaceUrl: true });
  };

  async anular(motivo: string): Promise<void> {
    const d = this.dto();
    if (!d) return;
    this.dto.set(await this.api.post<RendicionDto>(`rendiciones/${d.id}/anular`, { motivo }));
    this.construir();
    this.mensajes.add({
      severity: 'success',
      summary: 'Rendición anulada',
      detail: this.esEstadia()
        ? 'La estadía sale de la numeración de hojas de ruta.'
        : 'La orden de retiro vuelve a quedar activa.',
    });
  }
}
