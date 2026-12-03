import type { Routes } from '@angular/router';

export const rutasTaller: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'trabajos' },
  {
    path: 'trabajos',
    title: 'Trabajos de taller · NexusTrakk',
    loadComponent: () => import('./trabajos').then((m) => m.ListaTrabajosTaller),
  },
  {
    path: 'trabajos/nuevo',
    title: 'Nuevo trabajo de taller · NexusTrakk',
    loadComponent: () => import('./trabajo').then((m) => m.TrabajoTaller),
  },
  {
    path: 'trabajos/:id',
    title: 'Trabajo de taller · NexusTrakk',
    loadComponent: () => import('./trabajo').then((m) => m.TrabajoTaller),
  },
  {
    path: 'mantenciones',
    title: 'Mantenciones programadas · NexusTrakk',
    loadComponent: () => import('./mantenciones').then((m) => m.MantencionesProgramadas),
  },
  {
    path: 'equipos',
    title: 'Historial por equipo · NexusTrakk',
    loadComponent: () => import('./historial-equipo').then((m) => m.HistorialEquipo),
  },
  {
    path: 'equipos/:id',
    title: 'Historial del equipo · NexusTrakk',
    loadComponent: () => import('./historial-equipo').then((m) => m.HistorialEquipo),
  },
];
