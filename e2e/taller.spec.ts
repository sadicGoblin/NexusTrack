import { expect, test } from '@playwright/test';
import { elegir, escribirNumero, ingresar } from './ayudas';

test('el taller registra trabajos, cuenta los kilómetros y avisa la mantención programada', async ({
  page,
}) => {
  await ingresar(page);

  // 1. Mantención programada del tractocamión RHGC58 a los 100.000 km.
  await page.goto('/taller/trabajos/nuevo');
  await elegir(page, 'c-movilId', 'RHGC58');
  // Centro de costo, tipo de equipo y cliente salen del móvil.
  await expect(page.locator('#c-centroCosto')).toHaveValue('RHGC58');
  await expect(page.locator('#c-equipo')).toHaveValue('TRACTOCAMION');
  await expect(page.locator('#c-cliente')).toHaveValue('TRANSPORTES BRAVO SPA');
  await expect(page.getByText('aún no tiene una mantención programada registrada')).toBeVisible();
  await escribirNumero(page.locator('#c-numeroOt'), '5871');
  await page.locator('#c-responsable').fill('oscar perez');
  await page.locator('#c-responsable').press('Tab');
  await expect(page.locator('#c-responsable')).toHaveValue('OSCAR PEREZ');
  await escribirNumero(page.locator('#c-kilometraje'), '100000');
  await page.locator('p-toggleswitch').click();
  await page.locator('#c-horaIngreso').pressSequentially('800');
  await page.locator('#c-horaIngreso').press('Tab');
  await page.locator('#c-horaSalida').pressSequentially('1630');
  await page.locator('#c-horaSalida').press('Tab');
  await expect(page.locator('#c-totalHoras')).toHaveValue('8:30');
  await expect(page.locator('#c-horas')).toHaveValue('8,50');
  await elegir(page, 'c-estado', 'Finalizado');
  await page.locator('#c-detalle').fill('Cambio de aceite, filtros y revisión de niveles');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('heading', { name: /Trabajo de taller\s+OT 5871/ })).toBeVisible();
  await expect(page.getByText('Próxima a los 119.500 km')).toBeVisible();

  // 2. El trabajo sigue otro día: mismo N° de OT, con el kilometraje a 300 km de la mantención.
  await page.getByRole('button', { name: 'Nuevo ingreso (otro día)' }).click();
  await expect(page).toHaveURL(/trabajos\/nuevo\?copiar=/);
  await expect(page.locator('#c-numeroOt')).toHaveValue('5871');
  await expect(page.locator('#c-responsable')).toHaveValue('OSCAR PEREZ');
  await expect(page.locator('#c-horaIngreso')).toHaveValue('');
  await escribirNumero(page.locator('#c-kilometraje'), '119200');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('heading', { name: /Trabajo de taller\s+OT 5871/ })).toBeVisible();
  await expect(page.getByText('faltan 300 km')).toBeVisible();

  // 3. La alerta queda a la vista en Inicio y lleva al historial del equipo.
  await page.goto('/inicio');
  const alertas = page.locator('#alertas-mantencion');
  await expect(alertas).toContainText(
    'RHGC58: faltan 300 km para su mantención programada (a los 119.500 km).',
  );
  await alertas.getByRole('button', { name: 'Historial' }).click();
  await expect(page).toHaveURL(/taller\/equipos\/\d+/);
  await expect(page.getByRole('heading', { name: 'RHGC58' })).toBeVisible();
  await expect(page.getByText('Faltan 300 km', { exact: true })).toBeVisible();
  await expect(page.locator('nt-tabla').first().locator('tbody tr')).toHaveCount(2);
  await expect(page.getByRole('row', { name: /119\.200.*Taller · OT 5871/ })).toBeVisible();

  // 4. El listado de mantenciones muestra el camión como próximo.
  await page.goto('/taller/mantenciones');
  await expect(page.getByRole('row', { name: /Próxima.*RHGC58/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Sin registro.*DRXR59/ })).toBeVisible();

  // 5. Una licencia médica va al centro de costo TALLER, sin OT ni equipo.
  await page.goto('/taller/trabajos/nuevo');
  await elegir(page, 'c-origen', 'Taller (licencia');
  await expect(page.locator('#c-numeroOt')).toHaveCount(0);
  await expect(page.locator('#c-movilId')).toHaveCount(0);
  await elegir(page, 'c-conceptoId', 'LICENCIA MEDICA');
  await expect(page.locator('#c-centroCosto')).toHaveValue('TALLER');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('heading', { name: 'Trabajo de taller' })).toBeVisible();
  await expect(page).toHaveURL(/taller\/trabajos\/\d+$/);

  await page.goto('/taller/trabajos');
  await expect(page.getByRole('row', { name: /TALLER.*LICENCIA MEDICA/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /5871.*RHGC58.*TRANSPORTES BRAVO SPA/ })).toHaveCount(2);
});
