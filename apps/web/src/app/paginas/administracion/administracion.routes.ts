import type { Routes } from '@angular/router';

export const rutasAdministracion: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'catalogos' },
  {
    path: 'catalogos',
    title: 'Catálogos · NexusTrakk',
    loadComponent: () => import('./catalogos').then((m) => m.Catalogos),
  },
  {
    path: 'usuarios',
    title: 'Usuarios · NexusTrakk',
    loadComponent: () => import('./usuarios').then((m) => m.Usuarios),
  },
  {
    path: 'parametros',
    title: 'Parámetros · NexusTrakk',
    loadComponent: () => import('./parametros').then((m) => m.Parametros),
  },
  {
    path: 'auditoria',
    title: 'Auditoría · NexusTrakk',
    loadComponent: () => import('./auditoria').then((m) => m.Auditoria),
  },
];
