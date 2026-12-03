import type { Routes } from '@angular/router';

const listados = () => import('./listados');

export const rutasDocumentos: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'ordenes-retiro' },
  {
    path: 'ordenes-retiro',
    title: 'Órdenes de retiro · NexusTrakk',
    loadComponent: () => listados().then((m) => m.ListaOrdenesRetiro),
  },
  {
    path: 'ordenes-retiro/nuevo',
    title: 'Nueva orden de retiro · NexusTrakk',
    loadComponent: () => import('./orden-retiro').then((m) => m.OrdenRetiro),
  },
  {
    path: 'ordenes-retiro/:id',
    title: 'Orden de retiro · NexusTrakk',
    loadComponent: () => import('./orden-retiro').then((m) => m.OrdenRetiro),
  },
  {
    path: 'ordenes-carga',
    title: 'Órdenes de carga · NexusTrakk',
    loadComponent: () => listados().then((m) => m.ListaOrdenesCarga),
  },
  {
    path: 'ordenes-carga/nuevo',
    title: 'Nueva orden de carga · NexusTrakk',
    loadComponent: () => import('./orden-carga').then((m) => m.OrdenCarga),
  },
  {
    path: 'ordenes-carga/:id',
    title: 'Orden de carga · NexusTrakk',
    loadComponent: () => import('./orden-carga').then((m) => m.OrdenCarga),
  },
  {
    path: 'hojas-ruta',
    title: 'Hojas de ruta · NexusTrakk',
    loadComponent: () => listados().then((m) => m.ListaHojasRuta),
  },
  {
    path: 'hojas-ruta/:id',
    title: 'Hoja de ruta · NexusTrakk',
    loadComponent: () => import('./hoja-ruta').then((m) => m.HojaRuta),
  },
  {
    path: 'vales-dinero',
    title: 'Vales de dinero · NexusTrakk',
    loadComponent: () => listados().then((m) => m.ListaValesDinero),
  },
  {
    path: 'vales-dinero/nuevo',
    title: 'Nuevo vale de dinero · NexusTrakk',
    loadComponent: () => import('./vale-dinero').then((m) => m.ValeDinero),
  },
  {
    path: 'vales-dinero/:id',
    title: 'Vale de dinero · NexusTrakk',
    loadComponent: () => import('./vale-dinero').then((m) => m.ValeDinero),
  },
  {
    path: 'vales-combustible',
    title: 'Vales de combustible · NexusTrakk',
    loadComponent: () => listados().then((m) => m.ListaValesCombustible),
  },
  {
    path: 'vales-combustible/nuevo',
    title: 'Nuevo vale de combustible · NexusTrakk',
    loadComponent: () => import('./vale-combustible').then((m) => m.ValeCombustible),
  },
  {
    path: 'vales-combustible/:id',
    title: 'Vale de combustible · NexusTrakk',
    loadComponent: () => import('./vale-combustible').then((m) => m.ValeCombustible),
  },
  {
    path: 'rendiciones',
    title: 'Rendiciones · NexusTrakk',
    loadComponent: () => listados().then((m) => m.ListaRendiciones),
  },
  {
    path: 'rendiciones/nuevo',
    title: 'Nueva rendición · NexusTrakk',
    loadComponent: () => import('./rendicion').then((m) => m.Rendicion),
  },
  {
    path: 'rendiciones/:id',
    title: 'Rendición · NexusTrakk',
    loadComponent: () => import('./rendicion').then((m) => m.Rendicion),
  },
  {
    path: 'avisos-recepcion',
    title: 'Avisos de recepción de guías · NexusTrakk',
    loadComponent: () => listados().then((m) => m.ListaAvisosRecepcion),
  },
  {
    path: 'avisos-recepcion/nuevo',
    title: 'Nuevo aviso de recepción · NexusTrakk',
    loadComponent: () => import('./aviso-recepcion').then((m) => m.AvisoRecepcion),
  },
  {
    path: 'avisos-recepcion/:id',
    title: 'Aviso de recepción · NexusTrakk',
    loadComponent: () => import('./aviso-recepcion').then((m) => m.AvisoRecepcion),
  },
  {
    path: 'estadias',
    title: 'Estadías · NexusTrakk',
    loadComponent: () => listados().then((m) => m.ListaEstadias),
  },
  {
    path: 'estadias/nuevo',
    title: 'Nueva estadía · NexusTrakk',
    data: { estadia: true },
    loadComponent: () => import('./rendicion').then((m) => m.Rendicion),
  },
  {
    path: 'estadias/:id',
    title: 'Estadía · NexusTrakk',
    loadComponent: () => import('./rendicion').then((m) => m.Rendicion),
  },
  {
    path: 'cuentas-conductores',
    title: 'Cuentas de conductores · NexusTrakk',
    loadComponent: () => import('./cuentas').then((m) => m.CuentasConductores),
  },
  {
    path: 'cuentas-conductores/:id',
    title: 'Cuenta del conductor · NexusTrakk',
    loadComponent: () => import('./cuentas').then((m) => m.CuentaDeConductor),
  },
];
