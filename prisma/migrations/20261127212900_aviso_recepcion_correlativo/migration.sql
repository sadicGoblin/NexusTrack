-- Correlativo de los avisos de recepción. Va en una migración aparte: PostgreSQL no deja usar un
-- valor nuevo de un enum en la misma transacción que lo agrega.
INSERT INTO "Secuencia" ("tipo", "ultimo") VALUES ('AVISO_RECEPCION', 0)
ON CONFLICT ("tipo") DO NOTHING;
