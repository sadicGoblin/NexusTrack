-- Taller de mantención: planilla de trabajos y mantenciones programadas por kilometraje
-- (ver docs/decisiones.md §22).

-- CreateEnum
CREATE TYPE "OrigenTrabajoTaller" AS ENUM ('FLOTA', 'EXTERNO', 'TALLER');

-- CreateEnum
CREATE TYPE "EstadoTrabajoTaller" AS ENUM ('PENDIENTE', 'EN_PROCESO', 'FINALIZADO');

-- CreateTable
CREATE TABLE "TrabajoTaller" (
    "id" SERIAL NOT NULL,
    "fecha" DATE NOT NULL,
    "numeroOt" INTEGER,
    "origen" "OrigenTrabajoTaller" NOT NULL,
    "movilId" INTEGER,
    "patenteExterna" TEXT,
    "tipoExternoId" INTEGER,
    "conceptoId" INTEGER,
    "responsable" TEXT,
    "kilometraje" INTEGER,
    "mecanicoId" INTEGER,
    "horaIngreso" TEXT,
    "horaSalida" TEXT,
    "horas" DOUBLE PRECISION,
    "fechaEntrega" DATE,
    "tipoServicioId" INTEGER,
    "detalle" TEXT,
    "estado" "EstadoTrabajoTaller" NOT NULL DEFAULT 'EN_PROCESO',
    "mantencionProgramada" BOOLEAN NOT NULL DEFAULT false,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,
    "creadoPorId" INTEGER,
    "actualizadoPorId" INTEGER,

    CONSTRAINT "TrabajoTaller_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TrabajoTaller_fecha_idx" ON "TrabajoTaller"("fecha");

-- CreateIndex
CREATE INDEX "TrabajoTaller_movilId_fecha_idx" ON "TrabajoTaller"("movilId", "fecha");

-- CreateIndex
CREATE INDEX "TrabajoTaller_numeroOt_idx" ON "TrabajoTaller"("numeroOt");

-- AddForeignKey
ALTER TABLE "TrabajoTaller" ADD CONSTRAINT "TrabajoTaller_movilId_fkey" FOREIGN KEY ("movilId") REFERENCES "Movil"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrabajoTaller" ADD CONSTRAINT "TrabajoTaller_tipoExternoId_fkey" FOREIGN KEY ("tipoExternoId") REFERENCES "CatalogoItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrabajoTaller" ADD CONSTRAINT "TrabajoTaller_conceptoId_fkey" FOREIGN KEY ("conceptoId") REFERENCES "CatalogoItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrabajoTaller" ADD CONSTRAINT "TrabajoTaller_mecanicoId_fkey" FOREIGN KEY ("mecanicoId") REFERENCES "CatalogoItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrabajoTaller" ADD CONSTRAINT "TrabajoTaller_tipoServicioId_fkey" FOREIGN KEY ("tipoServicioId") REFERENCES "CatalogoItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Cada origen lleva su dato: el equipo de Móviles, la patente externa o el concepto.
ALTER TABLE "TrabajoTaller" ADD CONSTRAINT "TrabajoTaller_origen_check" CHECK (
    ("origen" = 'FLOTA' AND "movilId" IS NOT NULL AND "patenteExterna" IS NULL AND "conceptoId" IS NULL)
    OR ("origen" = 'EXTERNO' AND "movilId" IS NULL AND "patenteExterna" IS NOT NULL AND "conceptoId" IS NULL)
    OR ("origen" = 'TALLER' AND "movilId" IS NULL AND "patenteExterna" IS NULL AND "conceptoId" IS NOT NULL)
);

-- La mantención programada es de un equipo de Móviles y lleva su kilometraje.
ALTER TABLE "TrabajoTaller" ADD CONSTRAINT "TrabajoTaller_mantencion_check" CHECK (
    NOT "mantencionProgramada" OR ("origen" = 'FLOTA' AND "kilometraje" IS NOT NULL)
);

ALTER TABLE "TrabajoTaller" ADD CONSTRAINT "TrabajoTaller_horas_check" CHECK ("horas" IS NULL OR "horas" >= 0);

-- Conceptos que no son trabajo mecánico (centro de costo TALLER).
INSERT INTO "CatalogoItem" ("tipo", "valor", "orden", "activo", "actualizadoEn") VALUES
    ('CONCEPTO_TALLER', 'LICENCIA MEDICA', 1, true, CURRENT_TIMESTAMP),
    ('CONCEPTO_TALLER', 'PERMISO', 2, true, CURRENT_TIMESTAMP),
    ('CONCEPTO_TALLER', 'FESTIVO', 3, true, CURRENT_TIMESTAMP),
    ('CONCEPTO_TALLER', 'SERVICIOS GENERALES', 4, true, CURRENT_TIMESTAMP),
    ('CONCEPTO_TALLER', 'VACACIONES', 5, true, CURRENT_TIMESTAMP)
ON CONFLICT ("tipo", "valor") DO NOTHING;

-- Mantención programada por kilometraje.
INSERT INTO "Parametro" ("clave", "valor", "descripcion", "actualizadoEn") VALUES
    ('MANTENCION_ANIO_CORTE', '2022', 'Mantención programada: los camiones de este año en adelante usan el intervalo largo de kilómetros.', CURRENT_TIMESTAMP),
    ('MANTENCION_KM_ANTERIORES', '19500', 'Mantención programada: kilómetros entre mantenciones de los camiones anteriores al año de corte.', CURRENT_TIMESTAMP),
    ('MANTENCION_KM_DESDE_CORTE', '39500', 'Mantención programada: kilómetros entre mantenciones de los camiones del año de corte en adelante.', CURRENT_TIMESTAMP),
    ('MANTENCION_KM_ALERTA', '500', 'Mantención programada: kilómetros de anticipación con que se muestra la alerta.', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
