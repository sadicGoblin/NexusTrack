import { Component } from '@angular/core';
import {
  ListadoDocumentos,
  type ConfigListado,
} from '../../compartido/documentos/listado-documentos';
import { COLUMNAS_TRABAJOS, totalesTrabajos } from './comun';

@Component({
  selector: 'nt-lista-trabajos-taller',
  imports: [ListadoDocumentos],
  template: `<nt-listado-documentos [config]="config" />`,
})
export class ListaTrabajosTaller {
  readonly config: ConfigListado = {
    titulo: 'Trabajos de taller',
    descripcion:
      'Planilla del taller de mantención: un registro por cada ingreso de un equipo, más licencias, permisos, festivos y servicios generales. Se filtra por fecha de ingreso.',
    recurso: 'taller/trabajos',
    claveEstado: 'taller-trabajos',
    estados: ['PENDIENTE', 'EN_PROCESO', 'FINALIZADO'],
    todos: 'Todos',
    etiquetaNuevo: 'Nuevo trabajo',
    permisoNuevo: 'editarTaller',
    columnas: COLUMNAS_TRABAJOS,
    totales: totalesTrabajos,
  };
}
