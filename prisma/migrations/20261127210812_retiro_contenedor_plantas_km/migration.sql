-- Orden de retiro: N° de contenedor y de sello; plantas de carga (interplanta: hasta 5).
-- Vale de combustible: kilometraje del camión al cargar. Orden alfabético en español.

-- AlterTable
ALTER TABLE "OrdenRetiro" ADD COLUMN     "numeroContenedor" TEXT,
ADD COLUMN     "numeroSello" TEXT;

-- AlterTable
ALTER TABLE "ValeCombustible" ADD COLUMN     "kilometraje" INTEGER;

-- CreateTable
CREATE TABLE "OrdenRetiroPlanta" (
    "id" SERIAL NOT NULL,
    "ordenRetiroId" INTEGER NOT NULL,
    "linea" INTEGER NOT NULL,
    "packingId" INTEGER NOT NULL,

    CONSTRAINT "OrdenRetiroPlanta_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrdenRetiroPlanta_ordenRetiroId_linea_idx" ON "OrdenRetiroPlanta"("ordenRetiroId", "linea");

-- CreateIndex
CREATE UNIQUE INDEX "OrdenRetiroPlanta_ordenRetiroId_packingId_key" ON "OrdenRetiroPlanta"("ordenRetiroId", "packingId");

-- AddForeignKey
ALTER TABLE "OrdenRetiroPlanta" ADD CONSTRAINT "OrdenRetiroPlanta_ordenRetiroId_fkey" FOREIGN KEY ("ordenRetiroId") REFERENCES "OrdenRetiro"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrdenRetiroPlanta" ADD CONSTRAINT "OrdenRetiroPlanta_packingId_fkey" FOREIGN KEY ("packingId") REFERENCES "Packing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Las órdenes existentes conservan su packing de carga como primera (y única) planta.
INSERT INTO "OrdenRetiroPlanta" ("ordenRetiroId", "linea", "packingId")
SELECT id, 1, "packingCargaId" FROM "OrdenRetiro" WHERE "packingCargaId" IS NOT NULL;

-- MTB pasa a ser Sí/No: se normaliza lo que ya diga sí o no y el resto queda vacío.
UPDATE "OrdenRetiro" SET "mtb" = CASE
  WHEN upper(trim("mtb")) IN ('SI', 'SÍ', 'S', 'X', '1') THEN 'SI'
  WHEN upper(trim("mtb")) IN ('NO', 'N', '0') THEN 'NO'
  ELSE NULL END
WHERE "mtb" IS NOT NULL;
ALTER TABLE "OrdenRetiro" ADD CONSTRAINT "OrdenRetiro_mtb_check" CHECK ("mtb" IN ('SI', 'NO'));

-- Orden alfabético en español (Ñ después de N, tildes y mayúsculas sin efecto) para los nombres
-- que se listan: con la intercalación por defecto de la imagen Alpine, Ñ y las tildes quedaban
-- después de la Z.
ALTER TABLE "CatalogoItem" ALTER COLUMN "valor" TYPE TEXT COLLATE "es-x-icu";
ALTER TABLE "Cliente" ALTER COLUMN "nombre" TYPE TEXT COLLATE "es-x-icu";
ALTER TABLE "Conductor" ALTER COLUMN "nombre" TYPE TEXT COLLATE "es-x-icu";
ALTER TABLE "Empresa" ALTER COLUMN "razonSocial" TYPE TEXT COLLATE "es-x-icu";
ALTER TABLE "Packing" ALTER COLUMN "nombre" TYPE TEXT COLLATE "es-x-icu";
ALTER TABLE "RutaTarifa" ALTER COLUMN "tramo" TYPE TEXT COLLATE "es-x-icu";
ALTER TABLE "Usuario" ALTER COLUMN "nombre" TYPE TEXT COLLATE "es-x-icu";
