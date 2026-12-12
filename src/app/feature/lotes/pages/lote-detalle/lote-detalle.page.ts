import { Component, OnInit, OnDestroy, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, forkJoin, of } from 'rxjs';
import { catchError, filter, switchMap, take, takeUntil } from 'rxjs/operators';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonList,
  IonModal,
  IonRefresher,
  IonRefresherContent,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
  ToastController,
  ViewDidEnter,
  ViewWillLeave,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addOutline,
  chevronForwardOutline,
  close,
  cloudUploadOutline,
  createOutline,
  documentTextOutline,
  ellipsisVertical,
  gridOutline,
  layersOutline,
  leafOutline,
  mapOutline,
  pawOutline,
  refreshOutline,
  resizeOutline,
  trashOutline,
  warningOutline,
} from 'ionicons/icons';
import * as L from 'leaflet';

import { LotService } from '../../../../core/services/lot.service';
import { FarmService } from '../../../../core/services/farm.service';
import { CropService } from '../../../../core/services/crop.service';
import { AnimalService } from '../../../../core/services/animal.service';
import { SpectralMapService } from '../../../../core/services/spectral-map.service';
import { ContextService } from '../../../../core/services/context.service';
import { NetworkService } from '../../../../core/services/network.service';
import { SyncService } from '../../../../core/services/sync.service';
import { AreaUnitPipe } from '../../../../shared/pipes/area-unit.pipe';
import { environment } from '../../../../../environments/environment';
import {
  LIVESTOCK_LOT_TYPES,
  Lot,
  LotType,
  getLotColorByType,
  getLotTypeLabel,
  getSoilTypeLabel,
} from '../../../../core/models/lot.model';
import { Cultivo } from '../../../../core/models/cultivo.model';
import { Animal } from '../../../../core/models/animal.model';
import { SpectralMap } from '../../../../core/models/spectral-map.model';
import { Finca } from '../../../../core/models/finca.model';

@Component({
  selector: 'app-lote-detalle',
  templateUrl: './lote-detalle.page.html',
  styleUrls: ['./lote-detalle.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonButton,
    IonIcon,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonSpinner,
    IonCard,
    IonCardContent,
    IonModal,
    IonList,
    IonItem,
    IonInput,
    IonTextarea,
    AreaUnitPipe,
  ],
})
export class LoteDetallePage implements OnInit, ViewDidEnter, ViewWillLeave, OnDestroy {
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private lotService = inject(LotService);
  private farmService = inject(FarmService);
  private cropService = inject(CropService);
  private animalService = inject(AnimalService);
  private spectralMapService = inject(SpectralMapService);
  private contextService = inject(ContextService);
  private networkService = inject(NetworkService);
  private syncService = inject(SyncService);
  private toastCtrl = inject(ToastController);
  private cdr = inject(ChangeDetectorRef);

  private destroy$ = new Subject<void>();
  private accionPendienteMenu: (() => void) | null = null;
  private mapTimeout: ReturnType<typeof setTimeout> | null = null;
  private mapaLote: L.Map | undefined;
  private poligonoLayer: L.Polygon | undefined;
  private capaEspectralActual: L.TileLayer | null = null;
  private maskLayer: L.Polygon | null = null;

  lotId = '';
  lote: Lot | null = null;
  fincaActiva: Finca | null = null;
  fincaNombre = 'Cargando...';
  userRole = '';

  cultivoRelacionado: Cultivo | null = null;
  animalesRelacionados: Animal[] = [];

  mapasDisponibles: SpectralMap[] = [];
  indicesDisponibles: string[] = [];
  capaActiva = 'Normal';

  isLoading = true;
  errorMessage = '';

  isMenuAccionesOpen = false;
  isEliminarModalOpen = false;
  eliminando = false;
  deleteErrorMessage = '';

  deleteForm = this.fb.group({
    confirmName: this.fb.nonNullable.control('', [Validators.required]),
    reason: this.fb.nonNullable.control('', [
      Validators.required,
      Validators.pattern(/\S+/),
    ]),
  });

  constructor() {
    addIcons({
      addOutline,
      chevronForwardOutline,
      close,
      cloudUploadOutline,
      createOutline,
      documentTextOutline,
      ellipsisVertical,
      gridOutline,
      layersOutline,
      leafOutline,
      mapOutline,
      pawOutline,
      refreshOutline,
      resizeOutline,
      trashOutline,
      warningOutline,
    });
  }

  get canEditLot(): boolean {
    if (!this.lote) return false;
    if (this.userRole === 'OWNER' || this.userRole === 'FOREMAN') return true;
    if (this.userRole === 'AGRONOMIST') {
      return this.lote.type === 'AGRICULTURAL' || this.lote.type === 'RESERVE';
    }
    if (this.userRole === 'VETERINARIAN') {
      return LIVESTOCK_LOT_TYPES.includes(this.lote.type as LotType);
    }
    return false;
  }

  get canDeleteLot(): boolean {
    return (
      this.userRole === 'OWNER' &&
      !!this.lote &&
      this.lote.state !== 'INACTIVE'
    );
  }

  get canManageCrops(): boolean {
    return ['OWNER', 'FOREMAN', 'AGRONOMIST'].includes(this.userRole);
  }

  get canViewAnimals(): boolean {
    return ['OWNER', 'FOREMAN', 'VETERINARIAN'].includes(this.userRole);
  }

  get canManageAnimals(): boolean {
    return ['OWNER', 'FOREMAN'].includes(this.userRole);
  }

  mostrarTodosAnimales = false;

  get animalesVisibles(): Animal[] {
    return this.mostrarTodosAnimales
      ? this.animalesRelacionados
      : this.animalesRelacionados.slice(0, 3);
  }

  toggleMostrarTodosAnimales(): void {
    this.mostrarTodosAnimales = !this.mostrarTodosAnimales;
  }

  get isLivestockLot(): boolean {
    return LIVESTOCK_LOT_TYPES.includes(this.lote?.type as LotType);
  }

  ngOnInit(): void {
    this.lotId = this.route.snapshot.paramMap.get('id') || '';

    this.contextService.userRole$
      .pipe(takeUntil(this.destroy$))
      .subscribe((role) => {
        this.userRole = role;
        this.cdr.detectChanges();
      });

    this.contextService.selectedFarm$
      .pipe(takeUntil(this.destroy$))
      .subscribe((farm) => {
        const previousFarmId = this.fincaActiva?.id;
        this.fincaActiva = farm;
        if (farm?.name) {
          this.fincaNombre = farm.name;
        }
        if (this.lotId && (!this.lote || farm?.id !== previousFarmId)) {
          this.cargarTodo();
        }
      });

    this.syncService.syncedEntity$
      .pipe(
        filter((ev) => ev.entity === 'LOT' || ev.entity === 'ANIMAL'),
        takeUntil(this.destroy$)
      )
      .subscribe(() => {
        if (this.lotId) {
          this.cargarTodo(true);
        }
      });
  }

  ionViewDidEnter(): void {
    if (this.lote?.polygon?.length) {
      this.scheduleMapInit();
    }
  }

  ionViewWillLeave(): void {
    this.accionPendienteMenu = null;
    this.isMenuAccionesOpen = false;
    this.isEliminarModalOpen = false;
  }

  cargarTodo(silent = false, refresher?: any): void {
    if (!this.lotId) {
      this.isLoading = false;
      this.errorMessage = 'Identificador de lote inválido.';
      refresher?.target?.complete();
      return;
    }

    if (!silent) {
      this.isLoading = true;
    }
    this.errorMessage = '';

    const activeFarmId = this.fincaActiva?.id;
    const resolveLot$ = activeFarmId
      ? this.lotService.getLotById(this.lotId, activeFarmId)
      : this.farmService.getFincas().pipe(
          take(1),
          switchMap((farms) => {
            const ids = farms.map((f) => f.id).filter(Boolean);
            return this.lotService.getAllLotsForAllFarms(ids).pipe(
              switchMap((farmLots) => {
                const match = farmLots.find((l) => l.id === this.lotId);
                if (match) return of(match);
                return this.lotService.getUnassignedLots().pipe(
                  switchMap((unassigned) =>
                    of(unassigned.find((l) => l.id === this.lotId) || null)
                  ),
                  catchError(() => of(null))
                );
              })
            );
          })
        );

    resolveLot$.pipe(takeUntil(this.destroy$)).subscribe({
      next: (found) => {
        if (!found) {
          this.lote = null;
          this.isLoading = false;
          this.errorMessage = 'No se encontró el lote solicitado.';
          this.cdr.detectChanges();
          refresher?.target?.complete();
          return;
        }

        this.lote = found;
        const targetFarmId = found.farmId || activeFarmId || '';

        if (this.fincaActiva && this.fincaActiva.id === targetFarmId) {
          this.fincaNombre = this.fincaActiva.name;
        } else if (targetFarmId) {
          this.farmService
            .getFincaById(targetFarmId)
            .pipe(
              take(1),
              catchError(() => of(null)),
              takeUntil(this.destroy$)
            )
            .subscribe((farm) => {
              this.fincaNombre = farm?.name || 'Finca no disponible / Inactiva';
              this.cdr.detectChanges();
            });
        } else {
          this.fincaNombre = 'Sin finca asignada';
        }

        this.cargarRelacionesYMapas(targetFarmId);
        this.isLoading = false;
        this.cdr.detectChanges();
        this.scheduleMapInit();
        refresher?.target?.complete();
      },
      error: () => {
        this.isLoading = false;
        this.errorMessage =
          'Ocurrió un error al obtener los datos del lote.';
        this.cdr.detectChanges();
        refresher?.target?.complete();
      },
    });
  }

  private cargarRelacionesYMapas(farmId: string): void {
    if (!farmId || !this.lote) return;

    forkJoin({
      crops:
        this.lote.type === 'AGRICULTURAL'
          ? this.cropService.getCropsByFarm(farmId).pipe(catchError(() => of([])))
          : of([] as Cultivo[]),
      animals: this.isLivestockLot
        ? this.animalService.getAnimalsByFarm(farmId).pipe(catchError(() => of([])))
        : of([] as Animal[]),
      maps: this.spectralMapService
        .getMapsByFarm(farmId)
        .pipe(catchError(() => of([]))),
    })
      .pipe(takeUntil(this.destroy$))
      .subscribe(({ crops, animals, maps }) => {
        this.cultivoRelacionado =
          crops.find((c) => c.loteId === this.lote?.id) || null;
        this.animalesRelacionados = animals.filter(
          (a) => a.loteId === this.lote?.id
        );
        this.mapasDisponibles = maps.filter(
          (m) => !m.mapStatus || m.mapStatus === 'READY'
        );
        this.indicesDisponibles = Array.from(
          new Set(this.mapasDisponibles.map((m) => m.indexType))
        );
        this.cdr.detectChanges();
      });
  }

  handleRefresh(event: any): void {
    this.cargarTodo(true, event);
  }

  private scheduleMapInit(): void {
    if (this.mapTimeout) clearTimeout(this.mapTimeout);
    this.mapTimeout = setTimeout(() => {
      this.initMap();
    }, 120);
  }

  private initMap(): void {
    const container = document.getElementById('mapa-lote-detalle');
    if (!container || !this.lote?.polygon?.length) return;

    if (!this.mapaLote) {
      this.mapaLote = L.map('mapa-lote-detalle', { zoomControl: false }).setView(
        [-29.161, -67.4983],
        15
      );
      L.control.zoom({ position: 'topright' }).addTo(this.mapaLote);
      L.tileLayer('https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
        maxZoom: 22,
        maxNativeZoom: 20,
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      }).addTo(this.mapaLote);
    }

    if (this.poligonoLayer) {
      this.mapaLote.removeLayer(this.poligonoLayer);
    }

    const colors = getLotColorByType(this.lote.type);
    this.poligonoLayer = L.polygon(this.lote.polygon as L.LatLngExpression[], {
      color: colors.border,
      weight: 2.5,
      fillColor: colors.fill,
      fillOpacity: 0.4,
    }).addTo(this.mapaLote);

    this.mapaLote.invalidateSize();
    const bounds = this.poligonoLayer.getBounds();
    if (bounds.isValid()) {
      this.mapaLote.fitBounds(bounds, { padding: [20, 20], maxZoom: 18 });
    }

    if (this.capaActiva !== 'Normal') {
      this.cambiarCapa(this.capaActiva);
    }
  }

  cambiarCapa(tipo: string): void {
    this.capaActiva = tipo;
    if (!this.mapaLote || !this.poligonoLayer || !this.lote) return;

    if (this.capaEspectralActual) {
      this.mapaLote.removeLayer(this.capaEspectralActual);
      this.capaEspectralActual = null;
    }
    if (this.maskLayer) {
      this.mapaLote.removeLayer(this.maskLayer);
      this.maskLayer = null;
    }

    const baseColors = getLotColorByType(this.lote.type);
    if (tipo === 'Normal') {
      this.poligonoLayer.setStyle({
        fillColor: baseColors.fill,
        fillOpacity: 0.4,
        weight: 2.5,
        color: baseColors.border,
      });
      return;
    }

    const mapa = this.mapasDisponibles.find((m) => m.indexType === tipo);
    if (mapa?.tilesBaseUrl) {
      const cleanTileBase = (mapa.tilesBaseUrl || '')
        .replace(/^https?:\/\/[^/]+\/devstoreaccount1\/agrotrack-files\/?/i, '')
        .replace(/^\/+/, '');
      const baseMinio = environment.minioBaseUrl.endsWith('/')
        ? environment.minioBaseUrl
        : `${environment.minioBaseUrl}/`;
      let tileUrl = `${baseMinio}${cleanTileBase}{z}/{x}/{y}.png`;
      if (tileUrl.includes('azurite-azuretest')) {
        tileUrl = tileUrl.replace('azurite-azuretest', 'localhost');
      }

      this.capaEspectralActual = L.tileLayer(tileUrl, {
        minZoom: 10,
        maxZoom: 22,
        minNativeZoom: 14,
        maxNativeZoom: 20,
        tms: true,
        opacity: 1.0,
        zIndex: 10,
        bounds: this.poligonoLayer.getBounds(),
      }).addTo(this.mapaLote);

      const outerBounds: L.LatLngTuple[] = [
        [-90, -360],
        [90, -360],
        [90, 360],
        [-90, 360],
      ];
      const lotRings = this.poligonoLayer.getLatLngs() as any[];

      this.maskLayer = L.polygon([outerBounds, ...lotRings], {
        color: 'transparent',
        fillColor: '#000000',
        fillOpacity: 0.35,
        interactive: false,
      }).addTo(this.mapaLote);

      this.capaEspectralActual.bringToFront();
      this.maskLayer.bringToFront();

      this.poligonoLayer.setStyle({
        fillColor: '#ffffff',
        fillOpacity: 0,
        weight: 2.5,
        color: '#ffffff',
      });
      this.poligonoLayer.bringToFront();
    }
  }

  abrirMenuAcciones(): void {
    if (!this.lote || (!this.canEditLot && !this.canDeleteLot)) return;
    this.accionPendienteMenu = null;
    this.isMenuAccionesOpen = true;
    this.cdr.detectChanges();
  }

  cerrarMenuAcciones(): void {
    this.accionPendienteMenu = null;
    this.isMenuAccionesOpen = false;
    this.cdr.detectChanges();
  }

  ejecutarAccionMenu(accion: 'editar' | 'eliminar'): void {
    this.accionPendienteMenu = () => {
      if (accion === 'editar') {
        this.editarLote();
      } else {
        this.abrirModalEliminar();
      }
    };
    this.isMenuAccionesOpen = false;
    this.cdr.detectChanges();
  }

  onMenuAccionesDismiss(): void {
    this.isMenuAccionesOpen = false;
    if (this.accionPendienteMenu) {
      const ejecutar = this.accionPendienteMenu;
      this.accionPendienteMenu = null;
      ejecutar();
    }
  }

  editarLote(): void {
    if (!this.lote) return;
    this.router.navigate(['/lotes/editar', this.lote.id]);
  }

  abrirModalEliminar(): void {
    this.deleteErrorMessage = '';
    this.deleteForm.reset({ confirmName: '', reason: '' });
    this.isEliminarModalOpen = true;
    this.cdr.detectChanges();
  }

  cerrarModalEliminar(): void {
    this.isEliminarModalOpen = false;
    this.deleteErrorMessage = '';
    this.cdr.detectChanges();
  }

  confirmarEliminacion(): void {
    if (!this.lote || this.eliminando) return;
    this.deleteErrorMessage = '';

    const { confirmName, reason } = this.deleteForm.getRawValue();
    if (confirmName.trim() !== this.lote.name.trim()) {
      this.deleteErrorMessage = 'El nombre ingresado no coincide con el lote.';
      return;
    }
    if (!reason.trim()) {
      this.deleteErrorMessage = 'Debes indicar el motivo de la baja.';
      return;
    }

    const targetFarmId = this.lote.farmId || this.fincaActiva?.id || '';
    if (!targetFarmId) {
      this.deleteErrorMessage = 'No se pudo identificar la finca del lote.';
      return;
    }

    const isOffline = !this.networkService.isOnlineSnapshot;
    this.eliminando = true;
    this.lotService
      .deleteLot(this.lote.id, targetFarmId, reason.trim())
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: async () => {
          this.eliminando = false;
          this.isEliminarModalOpen = false;
          const toast = await this.toastCtrl.create({
            message: isOffline
              ? 'Baja registrada sin conexión. Se sincronizará automáticamente al recuperar señal.'
              : 'Lote dado de baja correctamente.',
            duration: 2800,
            color: isOffline ? 'warning' : 'success',
          });
          await toast.present();
          this.router.navigate(['/lotes']);
        },
        error: (err) => {
          this.eliminando = false;
          this.deleteErrorMessage =
            err?.error?.error ||
            err?.error?.message ||
            'No se pudo eliminar el lote. Verifica permisos de propietario.';
          this.cdr.detectChanges();
        },
      });
  }

  irADetalleCultivo(cultivoId: string): void {
    this.router.navigate(['/cultivos', cultivoId]);
  }

  irACrearCultivo(): void {
    if (!this.lote) return;
    this.router.navigate(['/cultivos/nuevo'], {
      queryParams: { lotId: this.lote.id },
    });
  }

  irADetalleAnimal(animalId: string): void {
    if (!animalId || !this.canViewAnimals) return;
    this.router.navigate(['/animales', animalId]);
  }

  irACrearAnimal(): void {
    if (!this.lote || !this.canManageAnimals) return;
    this.router.navigate(['/animales/nuevo'], {
      queryParams: { lotId: this.lote.id },
    });
  }

  getTypeLabel(type?: string): string {
    return getLotTypeLabel(type);
  }

  getSoilLabel(soil?: string): string {
    return getSoilTypeLabel(soil);
  }

  getTypeColor(type?: string): { border: string; fill: string } {
    return getLotColorByType(type);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.mapTimeout) clearTimeout(this.mapTimeout);
    if (this.mapaLote) {
      this.mapaLote.off();
      this.mapaLote.remove();
      this.mapaLote = undefined;
    }
  }
}
