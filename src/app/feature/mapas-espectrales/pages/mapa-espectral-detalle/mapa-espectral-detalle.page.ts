import { Component, OnInit, OnDestroy, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, Subscription, of } from 'rxjs';
import { catchError, filter, finalize, take, takeUntil } from 'rxjs/operators';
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
  IonProgressBar,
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
  chevronForwardOutline,
  close,
  cloudUploadOutline,
  createOutline,
  ellipsisVertical,
  eyeOffOutline,
  eyeOutline,
  informationCircleOutline,
  layersOutline,
  mapOutline,
  refreshOutline,
  trashOutline,
  warningOutline,
} from 'ionicons/icons';
import * as L from 'leaflet';

import { SpectralMapService } from '../../../../core/services/spectral-map.service';
import { FarmService } from '../../../../core/services/farm.service';
import { ContextService } from '../../../../core/services/context.service';
import { WebsocketService } from '../../../../core/services/websocket.service';
import { NetworkService } from '../../../../core/services/network.service';
import { SyncService } from '../../../../core/services/sync.service';
import { environment } from '../../../../../environments/environment';
import {
  SpectralMap,
  SpectralMapUpdateDto,
  getIndexDescription,
  getMapStatusLabel,
  resolveSpectralTilesUrl,
} from '../../../../core/models/spectral-map.model';
import { Finca } from '../../../../core/models/finca.model';

@Component({
  selector: 'app-mapa-espectral-detalle',
  templateUrl: './mapa-espectral-detalle.page.html',
  styleUrls: ['./mapa-espectral-detalle.page.scss'],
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
    IonProgressBar,
    IonModal,
    IonList,
    IonItem,
    IonInput,
    IonTextarea,
  ],
})
export class MapaEspectralDetallePage
  implements OnInit, ViewDidEnter, ViewWillLeave, OnDestroy
{
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private spectralMapService = inject(SpectralMapService);
  private farmService = inject(FarmService);
  private contextService = inject(ContextService);
  private websocketService = inject(WebsocketService);
  private networkService = inject(NetworkService);
  private syncService = inject(SyncService);
  private toastCtrl = inject(ToastController);
  private cdr = inject(ChangeDetectorRef);

  private destroy$ = new Subject<void>();
  private wsSub: Subscription | null = null;
  private mapTimeout: ReturnType<typeof setTimeout> | null = null;
  private accionPendienteMenu: (() => void) | null = null;

  private map: L.Map | undefined;
  private farmLayer: L.Polygon | undefined;
  private activeTileLayer: L.TileLayer | null = null;

  mapId = '';
  farmId = '';
  finca: Finca | null = null;
  fincaNombre = 'Cargando...';
  userRole = '';
  mapa: SpectralMap | null = null;

  isLoading = true;
  errorMessage = '';
  capaVisible = true;

  isMenuAccionesOpen = false;
  isEditarModalOpen = false;
  isEliminarModalOpen = false;

  guardandoEdicion = false;
  editErrorMessage = '';
  eliminando = false;
  deleteErrorMessage = '';
  reintentando = false;

  editForm = this.fb.group({
    description: this.fb.nonNullable.control(''),
    cloudCoverPercentage: this.fb.control<number | null>(0, [
      Validators.min(0),
      Validators.max(100),
    ]),
    resolutionGSD: this.fb.control<number | null>(null, [
      Validators.min(0.01),
    ]),
    meanIndexValue: this.fb.control<number | null>(null),
  });

  constructor() {
    addIcons({
      chevronForwardOutline,
      close,
      cloudUploadOutline,
      createOutline,
      ellipsisVertical,
      eyeOffOutline,
      eyeOutline,
      informationCircleOutline,
      layersOutline,
      mapOutline,
      refreshOutline,
      trashOutline,
      warningOutline,
    });
  }

  get canManageMap(): boolean {
    return ['OWNER', 'FOREMAN', 'AGRONOMIST'].includes(this.userRole);
  }

  ngOnInit(): void {
    this.mapId = this.route.snapshot.paramMap.get('id') || '';

    this.contextService.userRole$
      .pipe(takeUntil(this.destroy$))
      .subscribe((role) => {
        this.userRole = role;
        this.cdr.detectChanges();
      });

    this.contextService.selectedFarm$
      .pipe(takeUntil(this.destroy$))
      .subscribe((farm) => {
        if (farm?.id) {
          const changed = farm.id !== this.farmId;
          this.farmId = farm.id;
          this.finca = farm;
          this.fincaNombre = farm.name;
          if (changed || !this.mapa) {
            this.cargarTodo();
          }
        }
      });

    this.syncService.syncedEntity$
      .pipe(
        filter((ev) => ev.entity === 'SPECTRAL_MAP'),
        takeUntil(this.destroy$)
      )
      .subscribe(() => {
        if (this.farmId && this.mapId) {
          this.cargarTodo(true);
        }
      });
  }

  ionViewDidEnter(): void {
    if (this.mapa) {
      this.scheduleMapInit();
    }
  }

  ionViewWillLeave(): void {
    this.accionPendienteMenu = null;
    this.isMenuAccionesOpen = false;
    this.isEditarModalOpen = false;
    this.isEliminarModalOpen = false;
  }

  cargarTodo(silent = false, refresher?: any): void {
    if (!this.mapId || !this.farmId) {
      this.isLoading = false;
      this.errorMessage = 'No se pudo identificar el mapa o la finca activa.';
      refresher?.target?.complete();
      return;
    }

    if (!silent) {
      this.isLoading = true;
    }
    this.errorMessage = '';

    const farm$ = this.finca?.polygon?.length
      ? of(this.finca)
      : this.farmService
          .getFincaById(this.farmId)
          .pipe(take(1), catchError(() => of(this.finca)));

    farm$.pipe(takeUntil(this.destroy$)).subscribe((farm) => {
      if (farm) {
        this.finca = farm;
        this.fincaNombre = farm.name;
      }

      this.spectralMapService
        .getMapById(this.farmId, this.mapId)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (found) => {
            if (!found) {
              this.mapa = null;
              this.isLoading = false;
              this.errorMessage = 'No se encontró el mapa espectral solicitado.';
              this.cdr.detectChanges();
              refresher?.target?.complete();
              return;
            }

            this.mapa = found;
            this.isLoading = false;
            this.cdr.detectChanges();
            this.suscribirseAWebSocket(this.farmId);
            this.scheduleMapInit();
            refresher?.target?.complete();
          },
          error: () => {
            this.isLoading = false;
            this.errorMessage =
              'No se pudo obtener la información del mapa espectral.';
            this.cdr.detectChanges();
            refresher?.target?.complete();
          },
        });
    });
  }

  private suscribirseAWebSocket(farmId: string): void {
    this.wsSub?.unsubscribe();
    this.wsSub = this.websocketService
      .watchMapUpdates(farmId)
      .pipe(takeUntil(this.destroy$))
      .subscribe((update) => {
        if (this.mapa && this.mapa.idMap === update.mapId) {
          this.mapa = { ...this.mapa, mapStatus: update.status };
          this.cdr.detectChanges();
          if (update.status === 'READY') {
            this.cargarTodo(true);
          }
        }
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
    const container = document.getElementById('mapa-espectral-detalle');
    if (!container || !this.mapa) return;

    if (!this.map) {
      const lat = this.finca?.lat ?? -29.161;
      const lon = this.finca?.lon ?? -67.4983;

      this.map = L.map('mapa-espectral-detalle', {
        center: [lat, lon],
        zoom: 15,
        maxZoom: 22,
        zoomControl: false,
      });
      L.control.zoom({ position: 'topright' }).addTo(this.map);
      L.tileLayer('https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
        maxZoom: 22,
        maxNativeZoom: 20,
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      }).addTo(this.map);
    }

    if (this.farmLayer) {
      this.farmLayer.remove();
      this.farmLayer = undefined;
    }

    let baseBounds: L.LatLngBounds | undefined;
    if (this.finca?.polygon?.length) {
      this.farmLayer = L.polygon(this.finca.polygon as L.LatLngExpression[], {
        color: '#ffffff',
        fillColor: 'transparent',
        fillOpacity: 0,
        weight: 2.5,
      }).addTo(this.map);
      baseBounds = this.farmLayer.getBounds();
      if (baseBounds.isValid()) {
        this.map.fitBounds(baseBounds, { padding: [20, 20], maxZoom: 18 });
      }
    }

    if (this.activeTileLayer) {
      this.map.removeLayer(this.activeTileLayer);
      this.activeTileLayer = null;
    }

    if (this.mapa.mapStatus === 'READY' && this.mapa.tilesBaseUrl && this.capaVisible) {
      const tileUrl = resolveSpectralTilesUrl(
        environment.minioBaseUrl,
        this.mapa.tilesBaseUrl
      );
      this.activeTileLayer = L.tileLayer(tileUrl, {
        minZoom: 10,
        maxZoom: 22,
        minNativeZoom: 14,
        maxNativeZoom: 20,
        tms: true,
        opacity: 0.92,
        zIndex: 10,
        ...(baseBounds ? { bounds: baseBounds } : {}),
      }).addTo(this.map);
      this.activeTileLayer.bringToFront();
      this.farmLayer?.bringToFront();
    }

    this.map.invalidateSize();
  }

  toggleCapaEspectral(): void {
    this.capaVisible = !this.capaVisible;
    this.initMap();
    this.cdr.detectChanges();
  }

  abrirMenuAcciones(): void {
    if (!this.mapa || !this.canManageMap) return;
    this.accionPendienteMenu = null;
    this.isMenuAccionesOpen = true;
    this.cdr.detectChanges();
  }

  cerrarMenuAcciones(): void {
    this.accionPendienteMenu = null;
    this.isMenuAccionesOpen = false;
    this.cdr.detectChanges();
  }

  ejecutarAccionMenu(accion: 'editar' | 'reintentar' | 'eliminar'): void {
    this.accionPendienteMenu = () => {
      if (accion === 'editar') {
        this.abrirModalEditar();
      } else if (accion === 'reintentar') {
        void this.reintentarProcesamiento();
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
      const fn = this.accionPendienteMenu;
      this.accionPendienteMenu = null;
      fn();
    }
  }

  abrirModalEditar(): void {
    if (!this.mapa) return;
    this.editErrorMessage = '';
    this.editForm.reset({
      description: this.mapa.description || '',
      cloudCoverPercentage: this.mapa.cloudCoverPercentage ?? 0,
      resolutionGSD: this.mapa.resolutionGSD ?? null,
      meanIndexValue: this.mapa.meanIndexValue ?? null,
    });
    this.isEditarModalOpen = true;
    this.cdr.detectChanges();
  }

  cerrarModalEditar(): void {
    this.isEditarModalOpen = false;
    this.editErrorMessage = '';
    this.cdr.detectChanges();
  }

  guardarEdicion(): void {
    this.editErrorMessage = '';
    if (!this.mapa?.idMap || !this.farmId || this.guardandoEdicion) return;

    if (this.editForm.invalid) {
      this.editForm.markAllAsTouched();
      this.editErrorMessage =
        'Revisa que la nubosidad esté entre 0 y 100 y la resolución GSD sea mayor a 0.';
      return;
    }

    const raw = this.editForm.getRawValue();
    const payload: SpectralMapUpdateDto = {
      description: raw.description.trim(),
      cloudCoverPercentage: raw.cloudCoverPercentage ?? 0,
      resolutionGSD: raw.resolutionGSD,
      meanIndexValue: raw.meanIndexValue,
    };

    const isOffline = !this.networkService.isOnlineSnapshot;
    this.guardandoEdicion = true;

    this.spectralMapService
      .updateMap(this.farmId, this.mapa.idMap, payload)
      .pipe(
        finalize(() => {
          this.guardandoEdicion = false;
          this.cdr.detectChanges();
        }),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: async (updated) => {
          this.mapa = updated;
          this.isEditarModalOpen = false;
          const queued = isOffline || updated.isPendingSync;
          const toast = await this.toastCtrl.create({
            message: queued
              ? 'Cambios guardados sin conexión. Se sincronizarán automáticamente al recuperar señal.'
              : 'Metadatos del mapa actualizados.',
            duration: 2800,
            color: queued ? 'warning' : 'success',
          });
          await toast.present();
        },
        error: (err) => {
          this.editErrorMessage =
            err?.error?.message ||
            err?.error?.error ||
            'No se pudieron guardar los metadatos.';
        },
      });
  }

  async reintentarProcesamiento(): Promise<void> {
    if (!this.mapa?.idMap || !this.farmId || this.reintentando) return;

    if (!this.networkService.isOnlineSnapshot) {
      const toast = await this.toastCtrl.create({
        message:
          'Necesitas conexión a internet para reintentar el procesamiento en el servidor.',
        duration: 2800,
        color: 'warning',
      });
      await toast.present();
      return;
    }

    const targetMapId = this.mapa.idMap;
    this.reintentando = true;
    this.mapa = { ...this.mapa, mapStatus: 'PENDING' };
    this.cdr.detectChanges();

    this.spectralMapService
      .retryProcessing(this.farmId, targetMapId)
      .pipe(
        finalize(() => {
          this.reintentando = false;
          this.cdr.detectChanges();
        }),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: async (updated) => {
          this.mapa = updated;
          const toast = await this.toastCtrl.create({
            message: 'Reintento enviado al servidor de procesamiento.',
            duration: 2400,
            color: 'success',
          });
          await toast.present();
        },
        error: async () => {
          if (this.mapa) {
            this.mapa = { ...this.mapa, mapStatus: 'ERROR' };
          }
          const toast = await this.toastCtrl.create({
            message: 'No se pudo reintentar el procesamiento del mapa.',
            duration: 2600,
            color: 'danger',
          });
          await toast.present();
        },
      });
  }

  abrirModalEliminar(): void {
    this.deleteErrorMessage = '';
    this.isEliminarModalOpen = true;
    this.cdr.detectChanges();
  }

  cerrarModalEliminar(): void {
    this.isEliminarModalOpen = false;
    this.deleteErrorMessage = '';
    this.cdr.detectChanges();
  }

  confirmarEliminacion(): void {
    if (!this.mapa?.idMap || !this.farmId || this.eliminando) return;
    this.deleteErrorMessage = '';
    const isOffline = !this.networkService.isOnlineSnapshot;
    this.eliminando = true;

    this.spectralMapService
      .deleteMap(this.farmId, this.mapa.idMap)
      .pipe(
        finalize(() => {
          this.eliminando = false;
          this.cdr.detectChanges();
        }),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: async () => {
          this.isEliminarModalOpen = false;
          const toast = await this.toastCtrl.create({
            message: isOffline
              ? 'Eliminación registrada sin conexión. Se sincronizará automáticamente al recuperar señal.'
              : 'Mapa espectral eliminado.',
            duration: 2600,
            color: isOffline ? 'warning' : 'success',
          });
          await toast.present();
          this.router.navigate(['/mapas-espectrales']);
        },
        error: (err) => {
          this.deleteErrorMessage =
            err?.error?.message ||
            err?.error?.error ||
            'No se pudo eliminar el mapa espectral.';
        },
      });
  }

  traducirEstado(status?: string): string {
    return getMapStatusLabel(status);
  }

  getDescripcionIndice(index?: string): string {
    return getIndexDescription(index);
  }

  ngOnDestroy(): void {
    this.wsSub?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
    if (this.mapTimeout) clearTimeout(this.mapTimeout);
    if (this.map) {
      this.map.off();
      this.map.remove();
      this.map = undefined;
    }
  }
}
