import type { Routes } from '@angular/router';

export const rutasMantenedores: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'asignaciones' },
  {
    path: 'empresas',
    title: 'Empresas · NexusTrakk',
    loadComponent: () => import('./empresas').then((m) => m.Empresas),
  },
  {
    path: 'clientes',
    title: 'Clientes · NexusTrakk',
    loadComponent: () => import('./clientes').then((m) => m.Clientes),
  },
  {
    path: 'packings',
    title: 'Packings · NexusTrakk',
    loadComponent: () => import('./packings').then((m) => m.Packings),
  },
  {
    path: 'moviles',
    title: 'Móviles · NexusTrakk',
    loadComponent: () => import('./moviles').then((m) => m.Moviles),
  },
  {
    path: 'conductores',
    title: 'Conductores · NexusTrakk',
    loadComponent: () => import('./conductores').then((m) => m.Conductores),
  },
  {
    path: 'rutas-tarifas',
    title: 'Rutas y tarifas · NexusTrakk',
    loadComponent: () => import('./rutas-tarifas').then((m) => m.RutasTarifas),
  },
  {
    path: 'asignaciones',
    title: 'Asignaciones · NexusTrakk',
    loadComponent: () => import('./asignaciones/asignaciones').then((m) => m.Asignaciones),
  },
];
