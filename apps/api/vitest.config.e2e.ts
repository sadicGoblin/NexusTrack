import { config } from 'dotenv';
import { defineConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

config({ path: '../../.env', quiet: true });

/**
 * Los archivos comparten la base y corren siempre en orden alfabético: cada uno cuenta con lo
 * que dejaron los anteriores (por defecto Vitest los reordena según la corrida previa).
 */
class OrdenAlfabetico extends BaseSequencer {
  override async sort(
    archivos: TestSpecification[],
  ): Promise<TestSpecification[]> {
    return [...archivos].sort((a, b) => a.moduleId.localeCompare(b.moduleId));
  }
}

/**
 * Pruebas de integración: levantan la app completa contra la base DATABASE_URL_TEST,
 * que se vacía y se vuelve a cargar desde el Excel antes de cada corrida.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['test/preparar-bd.ts'],
    env: {
      DATABASE_URL: process.env['DATABASE_URL_TEST'] ?? '',
      NODE_ENV: 'test',
    },
    fileParallelism: false,
    sequence: { sequencer: OrdenAlfabetico },
    testTimeout: 60_000,
    hookTimeout: 180_000,
  },
});
