# Decisiones técnicas

Registro de las decisiones tomadas al construir NexusTrakk que se apartan del plan o que no
son evidentes leyendo el código. Fecha de referencia: 27-10-2026.

## 1. Web en Angular 21 + PrimeNG 21 (y no 22)

PrimeNG 22 (julio de 2026) cambió de licencia MIT a **PrimeUI License**: exige una clave,
gratuita solo para organizaciones con menos de 10 empleados, menos de 5 desarrolladores y
menos de US$ 1 millón de ingresos anuales, y pagada por desarrollador en los demás casos.
Sin clave muestra el aviso "Invalid PrimeUI License" en pantalla.

PrimeNG 21 sigue bajo MIT y requiere Angular 21, que tiene soporte de seguridad (LTS) hasta
mayo de 2027. Se eligió esa combinación para entregar una plataforma sin costos de licencia
ni avisos.

**Cómo pasar a Angular 22 + PrimeNG 22** (cuando se tenga la clave PrimeUI):

1. En `apps/web/package.json`: `@angular/*` a `^22`, `primeng` a `^22`, `@primeuix/themes` a `^3`,
   `typescript` a `~6.0`, `vitest` a `^5`.
2. En `apps/web/src/app/app.config.ts`, agregar la clave: `providePrimeNG({ ..., license: '<clave>' })`
   (leerla de una variable de entorno de build, no dejarla en el repositorio).
3. En `apps/web/src/app/compartido/tabla/tabla-datos.html`, `p-sortIcon` pasa a `p-sorticon`.
4. En PrimeNG 22, `p-table`, `p-avatar`, `p-multiselect` e `p-inputicon` ya no aceptan
   `styleClass`; el código ya usa `class`, que funciona en ambas versiones.

El código fue compilado contra ambas versiones durante la construcción.

## 2. La web es un proyecto npm independiente

La API (NestJS 12) exige TypeScript 6 y Vitest 5; Angular 21 exige TypeScript 5.9 y Vitest 4.
Con npm 10 en un solo workspace, ese conflicto de dependencias "peer" hace fallar la
instalación con un error interno (`Cannot read properties of null (reading 'edgesOut')`).

Por eso `apps/web` tiene su propio `package-lock.json` y consume `@nexustrack/shared` como
dependencia local (`file:../../packages/shared`). `npm run setup` instala ambos. La web usa
`legacy-peer-deps` (archivo `apps/web/.npmrc`) porque una dependencia opcional de Vite pide
Vitest 5; todas las dependencias peer que la web necesita están declaradas explícitamente.

## 3. NestJS 12 en ESM y Prisma 7 con adaptador de PostgreSQL

NestJS 12 genera proyectos ESM: los imports internos llevan extensión `.js`. Prisma 7 usa el
generador `prisma-client` (cliente TypeScript generado en `apps/api/src/generated`, fuera del
repositorio) y el adaptador `@prisma/adapter-pg`; la URL de conexión se configura en
`prisma.config.ts`.

## 4. Lint con oxlint

El proyecto NestJS 12 se genera con oxlint en lugar de ESLint. Se usa la misma herramienta para
todo el repositorio (`.oxlintrc.json`), con reglas ajustadas a los patrones de NestJS, Angular
y Prisma. Formato con Prettier.

## 5. Sesión

- Access token JWT de 15 minutos, solo en memoria del navegador.
- Refresh token en cookie `httpOnly`, `SameSite=Strict`, restringida a `/api/auth`; recargar la
  página no pide ingresar de nuevo.
- Cada usuario tiene `versionToken`: cambiar la contraseña, desactivarlo o cambiar su perfil
  invalida todas sus sesiones.
- Contraseñas con Argon2 (`@node-rs/argon2`, binarios precompilados; el paquete `argon2`
  original no trae binario para Mac Intel). Límite de 10 intentos de ingreso por minuto.

## 6. Reglas de integridad en la base de datos

- Correlativos en la tabla `Secuencia`, incrementados dentro de la misma transacción que crea
  el documento: sin saltos ni duplicados bajo concurrencia (cubierto por una prueba).
- Índices únicos parciales (en la migración inicial): una sola asignación vigente por camión,
  conductor y remolque; una sola orden de carga no anulada por orden de retiro; una sola
  rendición emitida por orden de carga.

## 7. Reglas de negocio que resuelven dudas abiertas

Aplican los supuestos de la sección 2 del plan. Los que cambian el comportamiento visible:

- **Estados.** Orden de retiro: Abierta → Con carga → Cerrada (al rendir); Anulada.
  Orden de carga: Abierta → Rendida; Anulada. Vales y rendiciones: Emitido; Anulado.
  Anular exige anular antes los documentos hijos, y devuelve al padre a su estado anterior.
- **Hoja de ruta.** La tiene toda orden de carga con al menos una guía (no hay un paso de
  "confirmar"); su N° es correlativo por fecha (ver §16). Una rendición exige que la orden de
  carga tenga guías.
- **Herencia con copia.** La orden de carga copia las patentes y cada guía copia el texto del
  tramo y el valor unitario; cambios posteriores en mantenedores no alteran documentos emitidos.
- **Tarifas.** Se ofrecen las vigentes a la fecha de carga; las vencidas se pueden mostrar
  con una casilla (las cuatro tarifas de la planilla vencieron el 31-12-2022).
- **RUT.** Se valida el dígito verificador al crear o al cambiar el RUT. Los registros
  importados con RUT erróneo se pueden editar sin corregirlo en ese momento.
- **Tipo de conductor.** Se sugiere Trabajador si la empresa es Socio y Tercero en otro caso.
- **Códigos.** El de los packings lo asigna siempre el sistema (PK-001, PK-002…): el cliente
  no sabía qué código seguía. Las rutas sin código reciben RT-001…; con código, va con guion
  (COX-005). El correlativo salta los códigos que ya existen.

## 8. Tipos de datos

Montos en pesos como enteros. Litros, numerales de bomba, distancias y cantidades como
números de punto flotante redondeados a 2 decimales en los cálculos. % de comisión como
fracción (0,08 = 8 %). Fechas de negocio como `date` sin hora y horas como texto `HH:mm`.

## 9. Puertos de desarrollo

PostgreSQL en 5442 y API en 3100, porque 5432, 5433 y 3000 estaban ocupados en la máquina
donde se construyó. Se cambian en `.env` y `docker/compose.dev.yml`.

## 10. Web en Firebase Hosting y API en un VPS compartido

La web se publica en Firebase Hosting (proyecto `nexustrack-fletes`) y la API en un VPS que
ya tiene un Caddy de otro proyecto en los puertos 80 y 443. Por eso:

- `docker/compose.vps.yml` no publica puertos: la API se une a la red Docker de ese Caddy, que
  la expone con HTTPS. Base y respaldo quedan en su propia red, aislados del otro proyecto.
- La web recibe la dirección de la API al compilar (`NT_API_URL`, ver
  `apps/web/src/app/nucleo/config.ts`). Sin ella sigue llamando a `/api` en su mismo origen.
- La API habilita CORS para los orígenes de `CORS_ORIGIN`, con credenciales y exponiendo
  `Content-Disposition` para que las descargas conserven su nombre.
- La cookie de sesión acepta `COOKIE_SAMESITE=none` para web y API en sitios distintos.
  Safari bloquea esas cookies; con un subdominio propio para la web se vuelve a `strict`.
- La API confía en proxies de la red privada (`trust proxy`), para que el límite de intentos
  de ingreso se aplique por usuario y no a todos los que pasan por Caddy.
- La imagen de la API se compila en el computador de quien despliega y se sube con
  `docker save | ssh docker load`. El VPS tiene 1 CPU y atiende otro proyecto; compilar ahí lo
  frenaría varios minutos.
- La base se llama `nexustrack-db` en la red interna. La API está en dos redes y en la del Caddy
  ya existe un `db` del otro proyecto: con el nombre genérico podría conectarse a esa base.

## 11. Aviso de versión nueva e importación de listados

- La web compara su versión compilada (`NT_VERSION`) con `version.json`, que Firebase sirve sin
  caché. Para saber si hay cambios sin guardar mira la pantalla, no cada formulario: un formulario
  con cambios queda marcado por Angular (`ng-dirty`) y vuelve a estar limpio al guardar, porque
  las pantallas lo reconstruyen o navegan al documento guardado. Así ninguna pantalla tiene que
  registrarse, y las que editan de otra forma usan la clase `nt-sin-guardar`.
- El aviso bloquea siempre; los cambios sin guardar solo dan un plazo de 10 minutos, una vez.
  Si tras recargar sigue llegando la versión anterior (un caché intermedio), no insiste en esa
  sesión para no dejar a la persona en un ciclo de recargas.
- El importador de listados nunca borra ni vacía datos: la planilla agrega y corrige, pero la
  ficha de la app sigue siendo la fuente para lo que la planilla no trae.

## 12. App móvil en Flutter, dentro del mismo repositorio

- Vive en `apps/movil`, aislada: no es workspace de npm, el lint y Docker la ignoran. Estar en el
  mismo repositorio deja cada cambio de la API junto al de sus pantallas.
- Solo consulta y usa la API tal como está. El token de acceso va en memoria; la cookie de
  renovación, que en la web guarda el navegador, la guarda la app en el almacén cifrado del
  teléfono y la envía al renovar. Así no hizo falta otro mecanismo de sesión en el backend.
- Riverpod para el estado, go_router para la navegación, Dio para la API. Sin reintentos
  automáticos: los errores se muestran con su botón «Reintentar».

## 13. Cuenta del conductor, corrección y eliminación

- El saldo del conductor se calcula al vuelo desde los documentos (`/cuentas-conductores`), sin
  tabla propia: no puede desalinearse de los vales y rendiciones. Por flete: anticipos = vales de
  dinero emitidos de la orden de retiro; rendido = total de la rendición emitida. Resultado =
  anticipos − rendido, como en las planillas del cliente: positivo a favor del conductor (le sobró
  anticipo), negativo en contra (puso dinero propio). Los fletes sin rendición no mueven el saldo;
  sus vales se muestran como anticipos por rendir.
- Los vales de combustible no entran: son combustible cargado, no dinero entregado al conductor.
- Sin movimientos de ajuste: el cliente confirmó (01-11-2026) que no hay devoluciones ni
  transferencias aparte; el saldo se arrastra y se compensa con los anticipos siguientes.
- Eliminar es solo del administrador y va del hijo al padre, como anular, sin borrados en
  cascada: el mensaje dice qué documento bloquea. La auditoría guarda la copia completa, con
  guías, viáticos y gastos. Los correlativos eliminados no se reutilizan.
- El administrador corrige órdenes de retiro cerradas y órdenes de carga rendidas. Los anulados
  no se editan: si sobran, se eliminan.
- La hora usa un campo propio de 24 horas. El `input type="time"` del navegador depende del
  sistema operativo: con formato de 12 horas muestra a. m./p. m. y en Safari no trae selector.
- Si la cabecera de la orden de carga queda sin tramo, se toma el de la primera guía; las órdenes
  emitidas antes sin tramo muestran el de sus guías.

## 14. Informes: control de fletes y órdenes por facturar

- Como la cuenta del conductor, se calculan al vuelo desde los documentos (`/informes/...`), sin
  tablas propias, y no entran los documentos anulados. Las fórmulas están en
  `packages/shared/src/informes.ts`, con sus pruebas.
- **Control de fletes**: una fila por orden de carga, filtrada por la fecha de la orden de retiro.
  Distancia = km de los odómetros de la rendición; litros y combustible = vales de combustible
  emitidos; comisiones = valor del flete × % de comisión actual del conductor (no se copia al
  emitir). Se agregó la columna **Petróleo**, que la planilla del cliente no tenía: es parte del
  total de la rendición, y sin ella el total de gastos y el saldo no calzarían con la rendición ni
  con la cuenta del conductor. Totales: sumas, y los rendimientos y la rentabilidad del conjunto.
- **Órdenes por facturar**: órdenes de carga con guías, rendidas o no, filtradas por fecha de
  carga. No hay marca de «facturada»: el informe es por período. Las guías de una orden con la
  misma tarifa (tramo, unidad y valor) van en una línea con sus números separados por guion,
  como pidió el cliente; con tarifas distintas, una línea por tarifa.
- La grilla acepta una fila de totales (`totales`) que se muestra al pie y se exporta. Los PDF
  con muchas columnas se achican hasta 60 % para caber en A4 horizontal.

## 15. Recorrido GPS en la rendición

- El GPS de los camiones es fm-track (Ruptela), el mismo de la plataforma de integraciones GPS
  (track-gps). La API lo consulta directamente con `FM_TRACK_API_KEY`: no depende de ese otro
  proyecto ni de su base, que guarda solo 15 días de posiciones, y las rendiciones se revisan
  semanas después del viaje.
- Solo historial: `GET /recorridos?patente&desde&hasta` (hora de Chile) lee las posiciones del
  período (hasta 10 días, en páginas de 1.000) y las resume en viajes y paradas con el mismo
  análisis del mapa de track-gps (`apps/api/src/recorridos/analisis.ts`). Las consultas
  recientes quedan 5 minutos en memoria. Desde §17 las posiciones se guardan.
- El camión se busca por patente dentro del nombre del vehículo en fm-track («CDSP97, Luis
  Gaete»), porque en fm-track la patente oficial suele venir vacía.
- La rendición lo abre en un diálogo con los datos del formulario, aunque no estén guardados:
  así se revisa mientras se ingresa. Leaflet se carga recién al abrir el diálogo. El cliente lo
  llama **Trazabilidad**: el botón va en la barra del documento y hay una página del mismo nombre
  para cualquier unidad del grupo (`GET /recorridos?vehiculoId=`, hasta 31 días); ambas usan el
  componente `MapaRecorrido`, que encuadra sin animación (Leaflet queda a medias si cambia de
  tamaño mientras anima un zoom).

## 16. Hoja de ruta por fecha y estadías

- **N° de hoja de ruta = posición por fecha.** El cliente lo pidió correlativo por fecha de carga,
  también con lo que se ingresa tarde (confirmado el 03-11-2026: «siempre por fecha»). Entran las
  órdenes de carga no anuladas con guías (fecha y hora de carga) y las estadías emitidas (fecha y
  hora de inicio); en un mismo momento, por orden de ingreso. Ingresar uno con fecha anterior
  corre los siguientes; anular o eliminar los saca y cierra el hueco. Un N° ya impreso puede
  cambiar: es el costo de la regla.
- Se recalcula en la base (`renumerar_hojas_ruta()`, migración `20261103120000`) dentro de la
  misma transacción que guarda, anula o elimina. Esa transacción toma primero un bloqueo
  (`pg_advisory_xact_lock`) para que dos guardados a la vez no se crucen ni se bloqueen
  mutuamente. Por eso `OrdenCarga.hojaRuta` dejó de ser único. Los cambios de N° no se
  registran en la auditoría: no son ediciones del documento.
- La numeración parte de `HOJA_RUTA_INICIAL` (Parámetros), para continuar la planilla; al
  cambiarlo se renumera todo. Al migrar, las hojas existentes se renumeraron por fecha.
- **Estadía = rendición sin orden de carga** (`Rendicion.tipo = ESTADIA`), con el mismo
  correlativo, como pidió el cliente. Lleva conductor, camión, remolque y lugar (destino) propios;
  el origen es siempre «ESTADÍA» (en la planilla quedaba vacío). La fecha de salida es su inicio
  y es obligatoria. Restricciones CHECK en la base: un flete tiene orden de carga; una estadía,
  conductor, camión, lugar e inicio.
- **Anticipo de una estadía = vale de dinero** que apunta a ella (`ValeDinero.estadiaId`; CHECK:
  orden de retiro o estadía, nunca ambas). Entra a la cuenta del conductor como un flete más
  (clave «E<id>»; los fletes son «R<id de la orden de retiro>»). Anular o eliminar la estadía
  exige antes anular o eliminar sus vales, como entre los demás documentos.
- En el Control de fletes las estadías son filas sin cliente ni valor de flete (sus costos restan
  margen al período); al filtrar por cliente no aparecen. En Órdenes por facturar no entran.
- La app móvil lee estadías y vales de estadía (orden de retiro y orden de carga opcionales).

## 17. Historial GPS propio: captura cada minuto

- El cliente pidió un historial de al menos 30 días como el de la plataforma de integraciones.
  Igual que allá, la API consulta cada minuto las posiciones de los vehículos del grupo de
  fm-track (`FM_TRACK_GRUPO`, hoy «NexBrav»: `GET /object-groups` trae los ids de cada grupo) y
  las guarda en `PosicionGps` (clave vehículo + hora: lo repetido se ignora). Se borran pasados
  `GPS_RETENCION_DIAS` (40 por defecto, mínimo 31).
- Cada vuelta pide a cada vehículo desde lo ya consultado menos 10 minutos (el equipo sube con
  atraso lo que guardó sin señal) y, una vez por hora, las últimas 6 horas. Tras una caída de la
  API se recupera hasta 7 días. Cuatro consultas simultáneas: más provoca respuestas 429. Si una
  vuelta no termina, la siguiente se salta.
- El recorrido sale de la base. Si se pide un período anterior a la primera posición guardada,
  esa parte se pide a fm-track una vez y se guarda (como el relleno de track-gps); así hay
  historial desde el primer día, aunque la captura recién empiece.
- No se hizo una carga masiva de 30 días al inicio: serían cerca de 1,5 millones de posiciones
  pedidas de golpe al GPS desde un VPS de 1 CPU compartido; se completan a pedido.
- Apagada en pruebas y con `GPS_CAPTURA=false` (útil en desarrollo). La API corre en un solo
  contenedor; con varias instancias habría que dejarla en una sola.

## 18. Cambios pedidos por el cliente el 27-11-2026

Antes de publicarlos se vació la operación de producción (órdenes, vales, rendiciones y su
auditoría; correlativos en cero) a pedido del cliente, con respaldo previo. Los mantenedores no se
tocaron. Por eso las migraciones de esta tanda no convierten datos antiguos más allá de lo mínimo.

- **Orden alfabético.** Los catálogos se entregan por `valor`; el campo `orden` y su edición en
  pantalla quedaron sin uso (la columna sigue en la base). Los mantenedores ya salían por nombre.
  La imagen `postgres:17-alpine` ordena por bytes (Ñ y tildes después de la Z): las columnas de
  nombre que se listan pasaron a la intercalación ICU `es-x-icu`.
- **Orden de retiro.** `numeroContenedor` y `numeroSello` se digitan ahí, en un ítem «Contenedor»
  junto al Booking. Las guías conservan su columna `numeroContenedor`, pero la API la copia de la
  orden de retiro (ignora lo que se envíe) y la actualiza si el contenedor se corrige. MTB es
  `SI`/`NO` (CHECK en la base).
- **Interplanta.** Las plantas de carga van en `OrdenRetiroPlanta` (en orden). `packingCargaId`
  sigue siendo la primera, para los documentos y la app que leen un solo packing. Más de una solo
  si la trazabilidad contiene «INTERPLANTA» (`esInterplanta`, por texto, como
  `remolqueSegunTrazabilidad`: el catálogo no tiene códigos); máximo 5. El cliente pidió «hasta 3»
  y luego «dejémoslo abierto, quizás hasta 5».
- **Porteo.** «El contenedor puede dejarse en otro depósito» ya se cubre con el depósito de
  entrega: no se agregó un campo.
- **Vale de combustible.** `kilometraje` (odómetro del camión al cargar), opcional.

## 19. Un flete se cierra por orden de retiro: rendición o aviso de recepción

- El cliente pidió que la rendición cuelgue de la **orden de retiro**, que no siempre tiene orden
  de carga. `Rendicion.ordenRetiroId` es obligatorio en un flete (CHECK) y hay una sola emitida
  por orden de retiro (índice único parcial). `ordenCargaId` se conserva y se llena solo con la
  orden de carga vigente al rendir: así el control de fletes, la facturación y las hojas de ruta
  de los fletes con carga no cambiaron. La API aún acepta crear con `ordenCargaId` (rinde su orden
  de retiro).
- Con orden de carga, sigue exigiendo guías. Sin ella, la rendición cierra igual la orden de
  retiro; al anularla vuelve a Abierta (o Con carga si tiene orden de carga).
- «Con guías» dejó de deducirse de «tiene hoja de ruta» (inicio, por rendir): ahora se pregunta
  por las guías, porque los fletes de terceros no llevan hoja de ruta.
- **Solo rinden los conductores de la casa** (tipo Trabajador). Los fleteros (Tercero) cierran el
  flete con el **aviso de recepción de guías** (`AvisoRecepcion`, correlativo propio
  `AVISO_RECEPCION`): sin gastos, con las guías de la orden de carga como valor del flete. Ambos
  documentos comparten las reglas y los cambios de estado en `cierre-flete.ts`. La orden de carga
  de un fletero también queda en estado «Rendida» al emitir el aviso: se prefirió no agregar otro
  estado.
- El enum `TipoSecuencia` gana un valor y su fila de `Secuencia` se inserta en una migración
  aparte: PostgreSQL no deja usar un valor nuevo de un enum en la transacción que lo agrega.
- En el control de fletes, un flete rendido sin orden de carga es una fila «R<id>» con sus costos
  y sin valor de flete (no tiene guías).

## 20. Hojas de ruta solo de conductores de la casa

- `renumerar_hojas_ruta()` numera únicamente fletes y estadías de conductores Trabajador. Además
  de las órdenes de carga con guías («C») y las estadías («E»), entran los fletes rendidos sin
  orden de carga («R», número en `Rendicion.hojaRuta`, ordenados por fecha de salida).
- Se mantuvo la regla de numeración «siempre por fecha de carga» confirmada el 03-11-2026. Lo que
  cambió es la fecha que se **muestra**: la de llegada anotada en la rendición (vacía sin rendir).
  Si el cliente quiere que la numeración también siga la fecha de llegada, es otro cambio.
- El chofer se muestra como «Apellidos Nombres» con `apellidosNombres()`: toma los dos últimos
  términos como apellidos. El nombre se guarda en un solo campo; un apellido compuesto queda
  partido. Separar nombres y apellidos en la ficha sería la solución de fondo.
- El listado deja visibles solo las doce columnas de la planilla, en su orden; el resto queda
  oculto (no eliminado), para no perder los filtros por cliente o tramo.

## 21. Fotos de documentos de conductores y móviles

- Tabla `Adjunto` (entidad, id, tipo), uno por tipo de documento; los tipos están en
  `DOCUMENTOS_ADJUNTOS` (shared). Sin llave foránea, porque sirve a dos tablas: al eliminar el
  conductor o el móvil, la API borra sus adjuntos en la misma transacción.
- El contenido va **en la base** (`bytea`) y no en un volumen: entra en el `pg_dump` diario sin
  tocar `compose.vps.yml` ni los respaldos. Para que eso no pese, la web achica cada foto a 1.800
  px y JPEG antes de subirla (unos cientos de KB) y la API rechaza más de 5 MB. Con el parque
  actual (86 móviles × 5 y 37 conductores × 2) son como máximo ~500 archivos. Si el respaldo
  crece demasiado, el paso siguiente es moverlos a un volumen.
- Se suben con `multipart/form-data` (multer, que ya trae NestJS) y se leen con la sesión: la web
  pide el archivo con su token y lo muestra desde memoria, porque un `<img src>` directo a la API
  no lleva el token (y la web y la API están en dominios distintos).
- Cada alta, reemplazo o baja queda en la auditoría del conductor o del móvil.
- La app móvil no muestra aún los adjuntos ni los documentos nuevos.

## 22. Taller de mantención

Pedido el 03-12-2026 con el documento «Módulo de mantención de equipos» y la foto de una orden de
trabajo en papel. **No se tuvo a la vista la planilla Excel del taller** (la de octubre que cita
el documento): lo que sigue sale de la descripción de sus columnas y hay que contrastarlo con ella.

- **Una fila de la planilla = un registro `TrabajoTaller`.** No hay cabecera de OT con líneas: el
  documento dice que un servicio de dos días «se ingresa de nuevo con el mismo N° de OT», así que
  el N° de OT es un dato que agrupa, opcional y no único. El «historial de la OT» es la búsqueda
  por ese número. Si la planilla muestra que una OT tiene datos propios (por ejemplo, varios
  equipos o repuestos), el paso siguiente es separar cabecera y jornadas.
- **Origen** (`FLOTA`, `EXTERNO`, `TALLER`) decide qué lleva el registro: un móvil, una patente
  libre con su tipo o un concepto del catálogo `CONCEPTO_TALLER`. Un CHECK en la base impide
  combinaciones mezcladas. Centro de costo, equipo y cliente **se derivan**, no se digitan: la
  patente o TALLER; el tipo del móvil o el concepto; la empresa del móvil si es de categoría
  SOCIO y EXTERNO en cualquier otro caso (las dos socias son justamente los dos clientes que
  nombra el documento). Los registros TALLER quedan sin cliente.
- **Responsable** es texto: se propone el conductor de la asignación vigente (del camión o del
  remolque) y queda editable, como pidió el documento.
- **Horas**: `horas` guarda el decimal; la duración (8:30) se formatea al mostrar. La salida debe
  ser posterior al ingreso del mismo día; un turno que cruza la medianoche va en dos registros.
- **Mecánicos y tipos de servicio** son catálogos (`MECANICO`, `TIPO_SERVICIO_TALLER`) que parten
  vacíos y son opcionales en el registro, hasta cargarlos desde la planilla. Status es un enum
  fijo (Pendiente, En proceso, Finalizado).
- **Mantención programada**: no es un tipo de servicio sino una marca (`mantencionProgramada`) en
  el registro, que exige kilometraje y que el equipo sea un camión. Se calcula solo para camiones
  activos de empresas SOCIO: próxima = kilometraje de la última marcada + intervalo según el año
  (parámetros `MANTENCION_*`; sin año, el intervalo corto). El kilometraje actual es la lectura
  de fecha más reciente entre vales de combustible emitidos y registros del taller (a igual
  fecha, el vale), como pidió el documento («el que pone quien carga combustible»). Sin una
  mantención marcada el estado es «Sin registro»: no se supone un punto de partida.
- **Alertas**: recuadro en Inicio (vencidas y próximas), página de mantenciones y aviso fijo al
  guardar un vale de combustible que deja al camión dentro del margen. No hay correo ni
  notificación al teléfono.
- Permiso `editarTaller` (Administrador y Operaciones); no se creó un perfil propio del taller.
  Eliminar es del Administrador y deja copia en Auditoría. Un móvil con registros de taller no se
  puede eliminar (se desactiva).
- Las pruebas de integración ahora corren en orden alfabético fijo (`vitest.config.e2e.ts`):
  comparten la base y Vitest las reordenaba según la corrida anterior.

## 23. Favoritos en la barra superior

- Accesos directos a pantallas del menú, elegidos por cada usuario con una estrella (junto al
  nombre de la pantalla abierta o al pasar por una opción del menú lateral).
- Se guardan en el navegador (`nt-favoritos-<id de usuario>`), como el resto de las preferencias
  de la interfaz: no viajan a otro computador. Guardarlos en la base sería el paso siguiente.
- Solo se muestran las pantallas que el perfil puede ver. En pantallas angostas quedan como íconos.
- El menú contraído ya no muestra barra de desplazamiento (ocupaba un cuarto de su ancho); el
  expandido usa una fina que aparece al pasar el mouse.

## 24. Pantalla de ingreso, logotipo y nombre NexusTrakk

- Diseño pedido el 03-12-2026 con una maqueta: imagen de un puerto de noche a pantalla completa,
  la marca a la izquierda sobre un velo oscuro y el formulario en un panel claro a la derecha.
- **Nombre**: el producto pasa a llamarse **NexusTrakk** (con dos k) en todo lo que ve el
  usuario: ingreso, menú, títulos de pestaña, avisos, documentación, autor de los Excel y la app
  móvil (en su código; la app instalada cambia cuando se vuelva a compilar). No cambian los
  nombres técnicos, porque cambiarlos rompe accesos o despliegues: repositorio, paquetes
  `@nexustrack/*`, base de datos, contenedores, dominios, proyecto de Firebase y correos de
  usuario. La planilla del cliente conserva su nombre de archivo, `NexusTrack.xlsx`. El
  encabezado de los PDF sale del parámetro `EMPRESA_NOMBRE`.
- **Logotipo**: `public/logo-nexustrakk.svg` (azul, para fondos claros) y
  `logo-nexustrakk-blanco.svg`. El símbolo son cuatro nodos enlazados en zigzag; el nombre usa la
  tipografía Orbitron ExtraBold (licencia SIL OFL) convertida a trazos; se descartó Zen Dots
  porque su «k» minúscula se lee como «R». Al ir en trazos, el SVG no depende de ninguna
  fuente instalada.
- **Fondo**: `public/login-fondo.webp`, una imagen generada con IA que entregó el cliente
  (camión blanco con franjas verdes en un puerto), recortada a 2202 × 1228 para dejar el camión
  en la mitad izquierda. Para cambiarla se reemplaza ese archivo; el velo oscuro del CSS
  mantiene legible el texto con cualquier imagen.
- «¿Olvidó su contraseña?» solo informa que la restablece un administrador: no hay recuperación
  por correo (la API no envía correos). No hay registro de cuentas: las crea el administrador.
