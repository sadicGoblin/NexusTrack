import type { INestApplication } from '@nestjs/common';
import {
  catalogos,
  crearApp,
  iniciarSesion,
  type Cliente,
} from './utilidades.js';

describe('Taller de mantención', () => {
  let app: INestApplication;
  let c: Cliente;
  let id: Awaited<ReturnType<typeof catalogos>>;
  /** Camiones propios de la prueba: uno anterior a 2022, uno de 2023 y uno de un fletero. */
  let antiguo: { id: number; patente: string };
  let nuevo: { id: number; patente: string };
  let fletero: { id: number; patente: string };
  let remolque: { id: number; patente: string };
  let conductor: { id: number; nombre: string };
  let socia: { id: number; razonSocial: string };
  let mecanico: number;
  let servicio: number;

  beforeAll(async () => {
    app = await crearApp();
    c = (await iniciarSesion(app, 'admin@nexustrack.cl', 'Admin123!')).cliente;
    const empresas = (await c.get('/empresas').expect(200)).body as {
      id: number;
      razonSocial: string;
      categoria: string;
    }[];
    socia = empresas.find((e) => e.razonSocial === 'TRANSPORTES B&B LIMITADA')!;
    const deFletero = empresas.find((e) => e.categoria === 'FLETERO')!;
    for (const [tipo, valor] of [
      ['MECANICO', 'MECANICO DE PRUEBA'],
      ['TIPO_SERVICIO_TALLER', 'MANTENCION PREVENTIVA'],
    ]) {
      await c.post('/catalogos', { tipo, valor }).expect(201);
    }
    id = await catalogos(c);
    mecanico = id('MECANICO', 'MECANICO DE PRUEBA');
    servicio = id('TIPO_SERVICIO_TALLER', 'MANTENCION PREVENTIVA');
    const movil = async (patente: string, anio: number, empresaId: number) =>
      (
        await c
          .post('/moviles', {
            patente,
            anio,
            tipoId: id('TIPO_MOVIL', 'TRACTOCAMION'),
            empresaId,
          })
          .expect(201)
      ).body;
    antiguo = await movil('TLLR18', 2018, socia.id);
    nuevo = await movil('TLLR23', 2023, socia.id);
    fletero = await movil('TLLF19', 2019, deFletero.id);
    // Remolque y conductor propios: los de la planilla ya tienen asignaciones de otras pruebas.
    remolque = (
      await c
        .post('/moviles', {
          patente: 'TLLT01',
          tipoId: id('TIPO_MOVIL', 'THERMO'),
          empresaId: socia.id,
        })
        .expect(201)
    ).body;
    conductor = (
      await c
        .post('/conductores', {
          rut: '12.345.678-5',
          nombre: 'Conductor del Taller',
          tipo: 'TRABAJADOR',
          empresaId: socia.id,
        })
        .expect(201)
    ).body;
  });
  afterAll(() => app.close());

  const trabajo = (extra: object = {}) => ({
    origen: 'FLOTA',
    fecha: '2026-10-05',
    numeroOt: 5871,
    movilId: antiguo.id,
    mecanicoId: mecanico,
    tipoServicioId: servicio,
    horaIngreso: '08:00',
    horaSalida: '16:30',
    estado: 'EN_PROCESO',
    detalle: 'Cambio de aceite y filtros',
    ...extra,
  });

  it('trae los conceptos y los parámetros del taller', async () => {
    for (const concepto of [
      'LICENCIA MEDICA',
      'PERMISO',
      'FESTIVO',
      'SERVICIOS GENERALES',
      'VACACIONES',
    ]) {
      expect(() => id('CONCEPTO_TALLER', concepto)).not.toThrow();
    }
    const parametros = (await c.get('/parametros').expect(200)).body as {
      clave: string;
      valor: string;
    }[];
    const valor = (clave: string) =>
      parametros.find((p) => p.clave === clave)?.valor;
    expect(valor('MANTENCION_ANIO_CORTE')).toBe('2022');
    expect(valor('MANTENCION_KM_ANTERIORES')).toBe('19500');
    expect(valor('MANTENCION_KM_DESDE_CORTE')).toBe('39500');
    expect(valor('MANTENCION_KM_ALERTA')).toBe('500');
  });

  it('registra el ingreso de un equipo con sus horas y deriva centro de costo, equipo y cliente', async () => {
    const t = (
      await c
        .post('/taller/trabajos', trabajo({ responsable: ' oscar  perez ' }))
        .expect(201)
    ).body;
    expect(t).toMatchObject({
      origen: 'FLOTA',
      fecha: '2026-10-05',
      numeroOt: 5871,
      centroCosto: 'TLLR18',
      equipo: 'TRACTOCAMION',
      cliente: 'TRANSPORTES B&B LIMITADA',
      responsable: 'OSCAR PEREZ',
      mecanico: 'MECANICO DE PRUEBA',
      tipoServicio: 'MANTENCION PREVENTIVA',
      horaIngreso: '08:00',
      horaSalida: '16:30',
      totalHoras: '8:30',
      horas: 8.5,
      estado: 'EN_PROCESO',
      mantencionProgramada: false,
    });

    // El trabajo sigue al día siguiente: otro ingreso con el mismo N° de OT.
    await c
      .post(
        '/taller/trabajos',
        trabajo({
          fecha: '2026-10-06',
          horaIngreso: '09:00',
          horaSalida: '12:45',
          estado: 'FINALIZADO',
          fechaEntrega: '2026-10-06',
        }),
      )
      .expect(201);
    const deLaOt = (await c.get('/taller/trabajos?numeroOt=5871').expect(200))
      .body;
    expect(deLaOt.map((x: { fecha: string }) => x.fecha)).toEqual([
      '2026-10-06',
      '2026-10-05',
    ]);
    expect(deLaOt[0]).toMatchObject({
      horas: 3.75,
      totalHoras: '3:45',
      fechaEntrega: '2026-10-06',
    });
    expect(
      (
        await c
          .get('/taller/trabajos?desde=2026-10-06&hasta=2026-10-31')
          .expect(200)
      ).body,
    ).toHaveLength(1);
    expect(
      (await c.get('/taller/trabajos?estado=FINALIZADO').expect(200)).body,
    ).toHaveLength(1);
  });

  it('propone como responsable al conductor asignado al equipo', async () => {
    await c
      .post('/asignaciones', {
        camionId: nuevo.id,
        conductorId: conductor.id,
        thermoId: remolque.id,
        fechaAsignacion: '2026-10-01',
      })
      .expect(201);
    const delCamion = (
      await c
        .post(
          '/taller/trabajos',
          trabajo({ movilId: nuevo.id, numeroOt: 5872 }),
        )
        .expect(201)
    ).body;
    expect(delCamion.responsable).toBe(conductor.nombre);
    const delRemolque = (
      await c
        .post(
          '/taller/trabajos',
          trabajo({ movilId: remolque.id, numeroOt: null }),
        )
        .expect(201)
    ).body;
    expect(delRemolque).toMatchObject({
      centroCosto: 'TLLT01',
      numeroOt: null,
      responsable: conductor.nombre,
    });
    // Al editar se respeta lo que diga el usuario, incluso vacío.
    const editado = (
      await c
        .put(`/taller/trabajos/${delRemolque.id}`, {
          ...delRemolque,
          responsable: null,
        })
        .expect(200)
    ).body;
    expect(editado.responsable).toBeNull();
  });

  it('distingue equipos externos y registros que no son trabajo mecánico', async () => {
    const externo = (
      await c
        .post(
          '/taller/trabajos',
          trabajo({
            origen: 'EXTERNO',
            movilId: null,
            patenteExterna: 'xt-rn 01',
            tipoExternoId: id('TIPO_MOVIL', 'THERMO'),
            numeroOt: 5900,
          }),
        )
        .expect(201)
    ).body;
    expect(externo).toMatchObject({
      centroCosto: 'XTRN01',
      patenteExterna: 'XTRN01',
      equipo: 'THERMO',
      cliente: 'EXTERNO',
      movilId: null,
    });

    // Un camión de un fletero está en Móviles, pero su cliente es EXTERNO.
    const deFletero = (
      await c
        .post(
          '/taller/trabajos',
          trabajo({ movilId: fletero.id, numeroOt: 5901 }),
        )
        .expect(201)
    ).body;
    expect(deFletero).toMatchObject({
      centroCosto: 'TLLF19',
      cliente: 'EXTERNO',
    });

    // Licencia médica: centro de costo TALLER, sin OT, equipo ni kilometraje.
    const licencia = (
      await c
        .post(
          '/taller/trabajos',
          trabajo({
            origen: 'TALLER',
            movilId: antiguo.id,
            conceptoId: id('CONCEPTO_TALLER', 'LICENCIA MEDICA'),
            kilometraje: 1000,
            responsable: 'ALGUIEN',
            tipoServicioId: null,
            detalle: null,
          }),
        )
        .expect(201)
    ).body;
    expect(licencia).toMatchObject({
      origen: 'TALLER',
      centroCosto: 'TALLER',
      equipo: 'LICENCIA MEDICA',
      cliente: null,
      numeroOt: null,
      movilId: null,
      kilometraje: null,
      responsable: null,
      mecanico: 'MECANICO DE PRUEBA',
      horas: 8.5,
    });
  });

  it('valida los datos de un trabajo', async () => {
    const rechaza = async (extra: object, mensaje: RegExp) => {
      const r = await c.post('/taller/trabajos', trabajo(extra));
      expect(r.status).toBe(400);
      expect(String(r.body.message)).toMatch(mensaje);
    };
    await rechaza({ horaSalida: '08:00' }, /posterior a la de ingreso/);
    await rechaza({ horaSalida: '07:00' }, /mismo N° de OT/);
    await rechaza({ horaIngreso: null }, /hora de ingreso/);
    await rechaza({ fechaEntrega: '2026-10-04' }, /fecha real de entrega/);
    await rechaza({ movilId: null }, /Seleccione el equipo/);
    await rechaza({ estado: 'OTRO' }, /Estado/);
    await rechaza(
      { origen: 'EXTERNO', movilId: null, patenteExterna: null },
      /patente del equipo externo/,
    );
    await rechaza(
      { origen: 'EXTERNO', movilId: null, patenteExterna: 'TLLR18' },
      /registrada en Móviles/,
    );
    await rechaza({ origen: 'TALLER', conceptoId: null }, /concepto/);
    await rechaza(
      { origen: 'TALLER', conceptoId: id('TIPO_MOVIL', 'THERMO') },
      /Concepto/,
    );
    await rechaza({ mecanicoId: servicio }, /Mecánico/);
    // La mantención programada es de un camión y lleva kilometraje.
    await rechaza({ mantencionProgramada: true }, /kilometraje/);
    await rechaza(
      { movilId: remolque.id, mantencionProgramada: true, kilometraje: 1000 },
      /solo aplica a camiones/,
    );
  });

  it('calcula la mantención programada con el kilometraje de los vales de combustible', async () => {
    const mantencion = async (patente: string) =>
      (
        (await c.get('/taller/mantenciones').expect(200)).body as {
          patente: string;
        }[]
      ).find((m) => m.patente === patente);

    // Solo camiones de las empresas socias; sin mantención registrada no hay desde dónde contar.
    expect(await mantencion('TLLF19')).toBeUndefined();
    expect(await mantencion('TLLT01')).toBeUndefined();
    expect(await mantencion('TLLR18')).toMatchObject({
      estado: 'SIN_REGISTRO',
      intervaloKm: 19500,
      proximaKm: null,
      alerta: null,
    });
    expect(await mantencion('TLLR23')).toMatchObject({
      estado: 'SIN_REGISTRO',
      intervaloKm: 39500,
      responsable: conductor.nombre,
    });

    const hecha = (
      await c
        .post(
          '/taller/trabajos',
          trabajo({
            fecha: '2026-10-07',
            kilometraje: 100000,
            mantencionProgramada: true,
            estado: 'FINALIZADO',
          }),
        )
        .expect(201)
    ).body;
    expect(await mantencion('TLLR18')).toMatchObject({
      estado: 'AL_DIA',
      kmActual: 100000,
      fechaKmActual: '2026-10-07',
      origenKmActual: 'Mantención programada · OT 5871',
      ultimaMantencionId: hecha.id,
      ultimaMantencionKm: 100000,
      ultimaMantencionFecha: '2026-10-07',
      proximaKm: 119500,
      faltanKm: 19500,
      alerta: null,
    });

    // El kilometraje lo anota quien carga combustible al terminar el flete.
    const retiro = (
      await c
        .post('/ordenes-retiro', {
          fecha: '2026-10-20',
          trazabilidadId: id('TRAZABILIDAD', 'DEPÓSITO-PLANTA-PUERTO'),
          conductorId: conductor.id,
          camionId: antiguo.id,
          remolqueId: remolque.id,
          empresaId: socia.id,
          clienteId: (await c.get('/clientes').expect(200)).body[0].id,
          origenId: id('CIUDAD', 'TALCA'),
          destinoId: id('CIUDAD', 'VALPARAISO'),
          depositoRetiroId: id('DEPOSITO', 'MEDLOG SAN ANTONIO'),
          puertoEmbarqueId: id('PUERTO_EMBARQUE', 'PUERTO VALPARAISO'),
          fechaCarga: '2026-10-20',
          horaCarga: '08:00',
        })
        .expect(201)
    ).body;
    const vale = async (fechaEntrega: string, kilometraje: number | null) =>
      (
        await c
          .post('/vales-combustible', {
            ordenRetiroId: retiro.id,
            fechaEntrega,
            sitioEntregaId: id('SITIO_ENTREGA', 'CURICO'),
            camionId: antiguo.id,
            kilometraje,
            numeralInicialCamion: 10,
            numeralFinalCamion: 60,
            valorLitro: 1000,
          })
          .expect(201)
      ).body;

    expect((await vale('2026-10-21', 110000)).alertaMantencion).toBeNull();
    expect((await vale('2026-10-22', null)).alertaMantencion).toBeNull();
    const cerca = await vale('2026-10-25', 119100);
    expect(cerca.alertaMantencion).toBe(
      'TLLR18: faltan 400 km para su mantención programada (a los 119.500 km).',
    );
    expect(await mantencion('TLLR18')).toMatchObject({
      estado: 'PROXIMA',
      kmActual: 119100,
      fechaKmActual: '2026-10-25',
      faltanKm: 400,
    });
    expect(
      ((await mantencion('TLLR18')) as unknown as { origenKmActual: string })
        .origenKmActual,
    ).toMatch(/^Vale de combustible N° \d{6}$/);

    // Editar el vale sin tocar el kilometraje no repite el aviso; al cambiarlo, sí.
    expect(
      (
        await c
          .put(`/vales-combustible/${cerca.id}`, {
            ...cerca,
            observaciones: 'sin cambios de km',
          })
          .expect(200)
      ).body.alertaMantencion,
    ).toBeNull();
    expect(
      (
        await c
          .put(`/vales-combustible/${cerca.id}`, {
            ...cerca,
            kilometraje: 120700,
          })
          .expect(200)
      ).body.alertaMantencion,
    ).toBe(
      'TLLR18: mantención programada vencida, se pasó por 1.200 km (tocaba a los 119.500 km).',
    );

    // La alerta queda a la vista en Inicio, de la más urgente a la menos.
    const inicio = (await c.get('/inicio').expect(200)).body;
    expect(inicio.mantenciones.vencidas).toBeGreaterThanOrEqual(1);
    expect(
      inicio.mantenciones.camiones.find(
        (m: { patente: string }) => m.patente === 'TLLR18',
      ),
    ).toMatchObject({ estado: 'VENCIDA', faltanKm: -1200 });
    expect(
      inicio.mantenciones.camiones.every((m: { estado: string }) =>
        ['VENCIDA', 'PROXIMA'].includes(m.estado),
      ),
    ).toBe(true);

    // Al registrar la mantención, la cuenta parte de nuevo desde su kilometraje.
    await c
      .post(
        '/taller/trabajos',
        trabajo({
          fecha: '2026-10-28',
          numeroOt: 5910,
          kilometraje: 120800,
          mantencionProgramada: true,
          estado: 'FINALIZADO',
        }),
      )
      .expect(201);
    expect(await mantencion('TLLR18')).toMatchObject({
      estado: 'AL_DIA',
      kmActual: 120800,
      ultimaMantencionKm: 120800,
      proximaKm: 140300,
      faltanKm: 19500,
    });

    // Los intervalos y la anticipación salen de Parámetros.
    await c
      .put('/parametros/MANTENCION_KM_ANTERIORES', { valor: '500' })
      .expect(200);
    expect(await mantencion('TLLR18')).toMatchObject({
      estado: 'PROXIMA',
      intervaloKm: 500,
      proximaKm: 121300,
      faltanKm: 500,
    });
    await c
      .put('/parametros/MANTENCION_KM_ANTERIORES', { valor: '19500' })
      .expect(200);
  });

  it('muestra el historial de un equipo con sus trabajos y lecturas de kilometraje', async () => {
    const h = (await c.get(`/taller/equipos/${antiguo.id}`).expect(200)).body;
    expect(h).toMatchObject({
      patente: 'TLLR18',
      tipo: 'TRACTOCAMION',
      anio: 2018,
      empresa: 'TRANSPORTES B&B LIMITADA',
      mantencion: { estado: 'AL_DIA', ultimaMantencionKm: 120800 },
    });
    expect(h.trabajos.map((t: { fecha: string }) => t.fecha)).toEqual([
      '2026-10-28',
      '2026-10-07',
      '2026-10-06',
      '2026-10-05',
    ]);
    expect(
      h.lecturas.map((l: { kilometraje: number }) => l.kilometraje),
    ).toEqual([120800, 120700, 110000, 100000]);
    expect(h.lecturas[0].origen).toBe('Mantención programada · OT 5910');

    // Un remolque tiene historial, pero no mantención por kilometraje.
    const r = (await c.get(`/taller/equipos/${remolque.id}`).expect(200)).body;
    expect(r.mantencion).toBeNull();
    expect(r.trabajos).toHaveLength(1);
    await c.get('/taller/equipos/999999').expect(404);
  });

  it('respeta los permisos y deja auditoría', async () => {
    await c
      .post('/usuarios', {
        email: 'taller-lectura@test.cl',
        nombre: 'Lectura taller',
        rol: 'LECTURA',
        password: 'Lectura123',
      })
      .expect(201);
    const lectura = (
      await iniciarSesion(app, 'taller-lectura@test.cl', 'Lectura123')
    ).cliente;
    await lectura.get('/taller/trabajos').expect(200);
    await lectura.get('/taller/mantenciones').expect(200);
    await lectura.post('/taller/trabajos', trabajo()).expect(403);

    const t = (
      await c.post('/taller/trabajos', trabajo({ numeroOt: 6000 })).expect(201)
    ).body;
    await lectura.put(`/taller/trabajos/${t.id}`, t).expect(403);
    await c
      .put(`/taller/trabajos/${t.id}`, { ...t, estado: 'FINALIZADO' })
      .expect(200);

    // Un móvil con historial de taller no se puede eliminar.
    expect((await c.delete(`/moviles/${antiguo.id}`)).status).toBe(409);

    await c.delete(`/taller/trabajos/${t.id}`).expect(204);
    await c.get(`/taller/trabajos/${t.id}`).expect(404);
    const auditoria = (
      await c
        .get(`/auditoria?entidad=TrabajoTaller&entidadId=${t.id}`)
        .expect(200)
    ).body as { accion: string }[];
    expect(auditoria.map((a) => a.accion).sort()).toEqual([
      'CREAR',
      'EDITAR',
      'ELIMINAR',
    ]);
  });
});
