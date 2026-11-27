-- La rendición de un flete se hace por orden de retiro, tenga o no orden de carga, y las hojas de
-- ruta son solo de los conductores de la casa (ver docs/decisiones.md §18).

-- AlterTable
ALTER TABLE "Rendicion" ADD COLUMN     "ordenRetiroId" INTEGER;

-- Las rendiciones de fletes existentes toman la orden de retiro de su orden de carga.
UPDATE "Rendicion" r SET "ordenRetiroId" = oc."ordenRetiroId"
  FROM "OrdenCarga" oc
 WHERE oc.id = r."ordenCargaId";

-- CreateIndex
CREATE INDEX "Rendicion_ordenRetiroId_idx" ON "Rendicion"("ordenRetiroId");

-- AddForeignKey
ALTER TABLE "Rendicion" ADD CONSTRAINT "Rendicion_ordenRetiroId_fkey" FOREIGN KEY ("ordenRetiroId") REFERENCES "OrdenRetiro"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un flete tiene orden de retiro (y, si existía al rendir, orden de carga); una estadía no tiene
-- ninguna de las dos y lleva conductor, camión, lugar y fecha de inicio propios.
ALTER TABLE "Rendicion" DROP CONSTRAINT "Rendicion_tipo_check";
ALTER TABLE "Rendicion" ADD CONSTRAINT "Rendicion_tipo_check" CHECK (
  ("tipo" = 'FLETE' AND "ordenRetiroId" IS NOT NULL)
  OR ("tipo" = 'ESTADIA' AND "ordenRetiroId" IS NULL AND "ordenCargaId" IS NULL
      AND "conductorId" IS NOT NULL AND "camionId" IS NOT NULL AND "destinoId" IS NOT NULL
      AND "fechaSalida" IS NOT NULL)
);

-- Una sola rendición emitida por orden de retiro.
CREATE UNIQUE INDEX "Rendicion_retiro_emitida_key" ON "Rendicion"("ordenRetiroId") WHERE "estado" = 'EMITIDO';

-- N° de hoja de ruta = posición por fecha entre los fletes y estadías de conductores de la casa
-- (tipo TRABAJADOR), a partir de HOJA_RUTA_INICIAL:
--   C: órdenes de carga no anuladas con guías (fecha y hora de carga);
--   E: estadías emitidas (fecha y hora de inicio);
--   R: fletes rendidos sin orden de carga (fecha y hora de salida; sin salida, fecha de rendición).
-- En un mismo día y hora, por orden de ingreso. Los demás documentos quedan sin número. Devuelve
-- cuántos cambiaron. La API la llama en la misma transacción que guarda, anula o elimina.
CREATE OR REPLACE FUNCTION renumerar_hojas_ruta() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  base integer;
  cambios integer;
BEGIN
  -- Serializa la renumeración entre transacciones (la API lo toma también al empezar).
  PERFORM pg_advisory_xact_lock(hashtext('hoja_ruta'));
  SELECT NULLIF(regexp_replace(valor, '\D', '', 'g'), '')::integer INTO base
    FROM "Parametro" WHERE clave = 'HOJA_RUTA_INICIAL';
  base := COALESCE(base, 1);

  WITH hojas AS (
    SELECT 'C' AS tipo, oc.id, oc."fechaCarga" AS fecha, oc."horaCarga" AS hora, oc."creadoEn"
      FROM "OrdenCarga" oc
      JOIN "OrdenRetiro" o ON o.id = oc."ordenRetiroId"
      JOIN "Conductor" c ON c.id = o."conductorId"
     WHERE oc.estado <> 'ANULADA' AND c.tipo = 'TRABAJADOR'
       AND EXISTS (SELECT 1 FROM "GuiaFlete" g WHERE g."ordenCargaId" = oc.id)
    UNION ALL
    SELECT 'E', r.id, r."fechaSalida", r."horaSalida", r."creadoEn"
      FROM "Rendicion" r
      JOIN "Conductor" c ON c.id = r."conductorId"
     WHERE r.tipo = 'ESTADIA' AND r.estado = 'EMITIDO' AND c.tipo = 'TRABAJADOR'
    UNION ALL
    SELECT 'R', r.id, COALESCE(r."fechaSalida", r.fecha), r."horaSalida", r."creadoEn"
      FROM "Rendicion" r
      JOIN "OrdenRetiro" o ON o.id = r."ordenRetiroId"
      JOIN "Conductor" c ON c.id = o."conductorId"
     WHERE r.tipo = 'FLETE' AND r.estado = 'EMITIDO' AND r."ordenCargaId" IS NULL
       AND c.tipo = 'TRABAJADOR'
  ), numeradas AS (
    SELECT tipo, id,
           (base - 1 + ROW_NUMBER() OVER (ORDER BY fecha, hora NULLS LAST, "creadoEn", tipo, id))::integer AS n
      FROM hojas
  ), cargas AS (
    UPDATE "OrdenCarga" oc SET "hojaRuta" = h.n
      FROM "OrdenCarga" o LEFT JOIN numeradas h ON h.tipo = 'C' AND h.id = o.id
     WHERE o.id = oc.id AND oc."hojaRuta" IS DISTINCT FROM h.n
    RETURNING 1
  ), rendiciones AS (
    UPDATE "Rendicion" r SET "hojaRuta" = h.n
      FROM "Rendicion" x LEFT JOIN numeradas h ON h.tipo IN ('E', 'R') AND h.id = x.id
     WHERE x.id = r.id AND r."hojaRuta" IS DISTINCT FROM h.n
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM cargas) + (SELECT count(*) FROM rendiciones) INTO cambios;
  RETURN cambios;
END $$;

-- Las hojas existentes de conductores terceros dejan de tener número.
SELECT renumerar_hojas_ruta();
