-- Catálogos del taller de mantención (ver docs/decisiones.md §22). Van en una migración aparte:
-- PostgreSQL no deja usar un valor nuevo de un enum en la misma transacción que lo agrega.

-- AlterEnum
ALTER TYPE "TipoCatalogo" ADD VALUE 'MECANICO';
ALTER TYPE "TipoCatalogo" ADD VALUE 'TIPO_SERVICIO_TALLER';
ALTER TYPE "TipoCatalogo" ADD VALUE 'CONCEPTO_TALLER';
