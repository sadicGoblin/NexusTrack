import type { Routes } from '@angular/router';

export const rutasTaller: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'trabajos' },
  {
    path: 'trabajos',
    title: 'Trabajos de taller · NexusTrack',
    loadComponent: () => import('./trabajos').then((m) => m.ListaTrabajosTaller),
  },
  {
    path: 'trabajos/nuevo',
    title: 'Nuevo trabajo de taller · NexusTrack',
    loadComponent: () => import('./trabajo').then((m) => m.TrabajoTaller),
  },
  {
    path: 'trabajos/:id',
    title: 'Trabajo de taller · NexusTrack',
    loadComponent: () => import('./trabajo').then((m) => m.TrabajoTaller),
  },
  {
    path: 'mantenciones',
    title: 'Mantenciones programadas · NexusTrack',
    loadComponent: () => import('./mantenciones').then((m) => m.MantencionesProgramadas),
  },
  {
    path: 'equipos',
    title: 'Historial por equipo · NexusTrack',
    loadComponent: () => import('./historial-equipo').then((m) => m.HistorialEquipo),
  },
  {
    path: 'equipos/:id',
    title: 'Historial del equipo · NexusTrack',
    loadComponent: () => import('./historial-equipo').then((m) => m.HistorialEquipo),
  },
];
