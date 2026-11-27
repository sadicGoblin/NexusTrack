-- Aviso de recepción de guías: el documento con que un fletero (conductor tercero) cierra el
-- flete, en lugar de la rendición (ver docs/decisiones.md §18).

-- AlterEnum
ALTER TYPE "TipoSecuencia" ADD VALUE 'AVISO_RECEPCION';

-- CreateTable
CREATE TABLE "AvisoRecepcion" (
    "id" SERIAL NOT NULL,
    "numero" INTEGER NOT NULL,
    "ordenRetiroId" INTEGER NOT NULL,
    "ordenCargaId" INTEGER,
    "fecha" DATE NOT NULL,
    "retiradoEn" TEXT,
    "conEstadia" BOOLEAN NOT NULL DEFAULT false,
    "productos" TEXT,
    "observaciones" TEXT,
    "estado" "EstadoDocumento" NOT NULL DEFAULT 'EMITIDO',
    "motivoAnulacion" TEXT,
    "anuladoEn" TIMESTAMP(3),
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,
    "creadoPorId" INTEGER,
    "actualizadoPorId" INTEGER,

    CONSTRAINT "AvisoRecepcion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AvisoRecepcion_numero_key" ON "AvisoRecepcion"("numero");

-- CreateIndex
CREATE INDEX "AvisoRecepcion_fecha_idx" ON "AvisoRecepcion"("fecha");

-- CreateIndex
CREATE INDEX "AvisoRecepcion_ordenRetiroId_idx" ON "AvisoRecepcion"("ordenRetiroId");

-- CreateIndex
CREATE INDEX "AvisoRecepcion_ordenCargaId_idx" ON "AvisoRecepcion"("ordenCargaId");

-- AddForeignKey
ALTER TABLE "AvisoRecepcion" ADD CONSTRAINT "AvisoRecepcion_ordenRetiroId_fkey" FOREIGN KEY ("ordenRetiroId") REFERENCES "OrdenRetiro"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvisoRecepcion" ADD CONSTRAINT "AvisoRecepcion_ordenCargaId_fkey" FOREIGN KEY ("ordenCargaId") REFERENCES "OrdenCarga"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Un solo aviso emitido por orden de retiro.
CREATE UNIQUE INDEX "AvisoRecepcion_retiro_emitido_key" ON "AvisoRecepcion"("ordenRetiroId") WHERE "estado" = 'EMITIDO';
