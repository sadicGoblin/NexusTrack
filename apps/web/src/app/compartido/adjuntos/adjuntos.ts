import {
  Component,
  computed,
  effect,
  inject,
  input,
  OnDestroy,
  signal,
  untracked,
} from '@angular/core';
import { MessageService } from 'primeng/api';
import { Button } from 'primeng/button';
import {
  DOCUMENTOS_ADJUNTOS,
  formatearFecha,
  MAX_BYTES_ADJUNTO,
  MIME_ADJUNTO,
  type AdjuntoDto,
  type EntidadAdjunto,
} from '@nexustrack/shared';
import { ApiService } from '../../nucleo/api.service';

/** Lado mayor de una foto al subirla: se lee bien un documento y pesa unos cientos de KB. */
const LADO_MAXIMO = 1800;
const CALIDAD_JPEG = 0.82;

interface Casilla {
  tipo: string;
  titulo: string;
  adjunto: AdjuntoDto | null;
  /** Dirección local de la miniatura (solo fotos). */
  miniatura: string | null;
}

/**
 * Achica una foto antes de subirla: las cámaras de teléfono entregan varios MB por imagen y los
 * adjuntos van a la base (y a su respaldo diario). Un PDF o una imagen que no se pueda leer se
 * sube tal cual.
 */
async function prepararArchivo(archivo: File): Promise<File> {
  if (!archivo.type.startsWith('image/')) return archivo;
  try {
    const imagen = await createImageBitmap(archivo);
    const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
    if (escala === 1 && archivo.size <= 600 * 1024) return archivo;
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(imagen.width * escala);
    lienzo.height = Math.round(imagen.height * escala);
    lienzo.getContext('2d')!.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    imagen.close();
    const blob = await new Promise<Blob | null>((ok) =>
      lienzo.toBlob(ok, 'image/jpeg', CALIDAD_JPEG),
    );
    if (!blob || blob.size >= archivo.size) return archivo;
    return new File([blob], archivo.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return archivo;
  }
}

/**
 * Documentos de un conductor o de un móvil: una casilla por tipo para subir la foto o el PDF,
 * verlo y reemplazarlo o quitarlo.
 */
@Component({
  selector: 'nt-adjuntos',
  imports: [Button],
  template: `
    <div class="casillas">
      @for (c of casillas(); track c.tipo) {
        <article class="casilla" [class.vacia]="!c.adjunto">
          <button
            type="button"
            class="vista"
            [disabled]="!c.adjunto"
            (click)="ver(c)"
            [attr.aria-label]="c.adjunto ? 'Ver ' + c.titulo : c.titulo + ': sin documento'"
          >
            @if (c.miniatura) {
              <img [src]="c.miniatura" [alt]="c.titulo" />
            } @else if (c.adjunto) {
              <i class="pi pi-file-pdf" aria-hidden="true"></i>
            } @else {
              <i class="pi pi-image" aria-hidden="true"></i>
            }
          </button>
          <div class="pie">
            <strong>{{ c.titulo }}</strong>
            <small class="nt-tenue">{{
              c.adjunto ? 'Subido el ' + fecha(c.adjunto.creadoEn) : 'Sin documento'
            }}</small>
            <div class="acciones">
              @if (!soloLectura()) {
                <p-button
                  [label]="c.adjunto ? 'Reemplazar' : 'Subir'"
                  icon="pi pi-upload"
                  size="small"
                  [outlined]="true"
                  [loading]="subiendo() === c.tipo"
                  (onClick)="entrada.click()"
                  [ariaLabel]="(c.adjunto ? 'Reemplazar ' : 'Subir ') + c.titulo"
                />
                <input
                  #entrada
                  type="file"
                  hidden
                  [accept]="aceptados"
                  (change)="subir(c, entrada)"
                />
                @if (c.adjunto) {
                  <p-button
                    icon="pi pi-trash"
                    size="small"
                    severity="danger"
                    [text]="true"
                    (onClick)="quitar(c)"
                    [ariaLabel]="'Quitar ' + c.titulo"
                  />
                }
              }
            </div>
          </div>
        </article>
      }
    </div>
  `,
  styles: `
    .casillas {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
      gap: 0.75rem;
    }
    .casilla {
      display: flex;
      flex-direction: column;
      border: 1px solid var(--p-content-border-color);
      border-radius: 10px;
      overflow: hidden;
    }
    .vista {
      display: grid;
      place-items: center;
      height: 7.5rem;
      padding: 0;
      border: none;
      background: var(--nt-tabla-encabezado);
      color: var(--p-text-muted-color);
      cursor: zoom-in;
    }
    .vista:disabled {
      cursor: default;
    }
    .vista img {
      width: 100%;
      height: 7.5rem;
      object-fit: cover;
    }
    .vista i {
      font-size: 2rem;
    }
    .vacia .vista i {
      opacity: 0.45;
    }
    .pie {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      padding: 0.6rem 0.7rem 0.7rem;
      font-size: 0.85rem;
    }
    .acciones {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      margin-top: 0.4rem;
      min-height: 2rem;
    }
  `,
})
export class Adjuntos implements OnDestroy {
  private readonly api = inject(ApiService);
  private readonly mensajes = inject(MessageService);

  readonly entidad = input.required<EntidadAdjunto>();
  readonly entidadId = input.required<number>();
  readonly soloLectura = input(false);

  private readonly adjuntos = signal<AdjuntoDto[]>([]);
  private readonly miniaturas = signal<Record<number, string>>({});
  readonly subiendo = signal<string | null>(null);
  readonly aceptados = MIME_ADJUNTO.join(',');
  readonly fecha = (iso: string) => formatearFecha(iso.slice(0, 10));

  readonly casillas = computed<Casilla[]>(() =>
    DOCUMENTOS_ADJUNTOS[this.entidad()].map((d) => {
      const adjunto = this.adjuntos().find((a) => a.tipo === d.tipo) ?? null;
      return {
        tipo: d.tipo,
        titulo: d.titulo,
        adjunto,
        miniatura: adjunto ? (this.miniaturas()[adjunto.id] ?? null) : null,
      };
    }),
  );

  constructor() {
    effect(() => {
      this.entidad();
      this.entidadId();
      untracked(() => void this.cargar());
    });
  }

  ngOnDestroy(): void {
    this.liberar();
  }

  private liberar(): void {
    for (const url of Object.values(this.miniaturas())) URL.revokeObjectURL(url);
    this.miniaturas.set({});
  }

  private async cargar(): Promise<void> {
    this.liberar();
    const lista = await this.api.get<AdjuntoDto[]>('adjuntos', {
      entidad: this.entidad(),
      entidadId: this.entidadId(),
    });
    this.adjuntos.set(lista);
    // Las fotos se piden con la sesión (no sirve un <img src> directo a la API).
    for (const a of lista.filter((x) => x.mime.startsWith('image/'))) {
      void this.api.blob(`adjuntos/${a.id}/contenido`).then((b) => {
        if (!this.adjuntos().some((x) => x.id === a.id)) return;
        this.miniaturas.update((m) => ({ ...m, [a.id]: URL.createObjectURL(b) }));
      });
    }
  }

  async ver(c: Casilla): Promise<void> {
    if (!c.adjunto) return;
    const blob = await this.api.blob(`adjuntos/${c.adjunto.id}/contenido`);
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async subir(c: Casilla, entrada: HTMLInputElement): Promise<void> {
    const elegido = entrada.files?.[0];
    entrada.value = '';
    if (!elegido) return;
    if (!(MIME_ADJUNTO as readonly string[]).includes(elegido.type)) {
      this.mensajes.add({
        severity: 'warn',
        summary: c.titulo,
        detail: 'Suba una foto (JPG, PNG o WebP) o un PDF.',
      });
      return;
    }
    this.subiendo.set(c.tipo);
    try {
      const archivo = await prepararArchivo(elegido);
      if (archivo.size > MAX_BYTES_ADJUNTO) {
        this.mensajes.add({
          severity: 'warn',
          summary: c.titulo,
          detail: `El archivo supera los ${MAX_BYTES_ADJUNTO / 1024 / 1024} MB.`,
        });
        return;
      }
      const cuerpo = new FormData();
      cuerpo.append('archivo', archivo, archivo.name);
      await this.api.subir(`adjuntos/${this.entidad()}/${this.entidadId()}/${c.tipo}`, cuerpo);
      this.mensajes.add({ severity: 'success', summary: 'Documento guardado', detail: c.titulo });
      await this.cargar();
    } finally {
      this.subiendo.set(null);
    }
  }

  async quitar(c: Casilla): Promise<void> {
    if (!c.adjunto) return;
    await this.api.eliminar(`adjuntos/${c.adjunto.id}`);
    this.mensajes.add({ severity: 'success', summary: 'Documento quitado', detail: c.titulo });
    await this.cargar();
  }
}
