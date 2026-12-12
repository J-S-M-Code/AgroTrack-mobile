import { Component, OnInit, OnDestroy, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Subject, Subscription } from 'rxjs';
import { filter, takeUntil } from 'rxjs/operators';
import {
  IonBadge,
  IonButton,
  IonButtons,
  IonCard,
  IonCardContent,
  IonChip,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonMenuButton,
  IonModal,
  IonProgressBar,
  IonRefresher,
  IonRefresherContent,
  IonSearchbar,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ViewWillEnter,
  ViewWillLeave,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  calendarOutline,
  chevronForwardOutline,
  close,
  closeCircle,
  cloudOutline,
  cloudUploadOutline,
  layersOutline,
  optionsOutline,
  refreshOutline,
  scanOutline,
  warningOutline,
} from 'ionicons/icons';

import { SpectralMapService } from '../../core/services/spectral-map.service';
import { ContextService } from '../../core/services/context.service';
import { WebsocketService } from '../../core/services/websocket.service';
import { SyncService } from '../../core/services/sync.service';
import { Finca } from '../../core/models/finca.model';
import {
  MapStatus,
  SPECTRAL_INDEX_OPTIONS,
  SpectralIndexType,
  SpectralMap,
  getIndexDescription,
  getMapStatusLabel,
} from '../../core/models/spectral-map.model';

@Component({
  selector: 'app-mapas-espectrales',
  templateUrl: './mapas-espectrales.page.html',
  styleUrls: ['./mapas-espectrales.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonMenuButton,
    IonTitle,
    IonButton,
    IonBadge,
    IonSearchbar,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonSpinner,
    IonCard,
    IonCardContent,
    IonIcon,
    IonChip,
    IonLabel,
    IonProgressBar,
    IonModal,
    IonList,
    IonItem,
    IonSelect,
    IonSelectOption,
  ],
})
export class MapasEspectralesPage
  implements OnInit, ViewWillEnter, ViewWillLeave, OnDestroy
{
  private spectralMapService = inject(SpectralMapService);
  private contextService = inject(ContextService);
  private websocketService = inject(WebsocketService);
  private syncService = inject(SyncService);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  private destroy$ = new Subject<void>();
  private wsSub: Subscription | null = null;
  private subscribedFarmId = '';
  private hasLoadedOnce = false;

  fincaActiva: Finca | null = null;
  userRole = '';

  mapas: SpectralMap[] = [];
  filteredMapas: SpectralMap[] = [];

  indicesDisponibles = SPECTRAL_INDEX_OPTIONS;
  searchTerm = '';
  selectedIndex: '' | SpectralIndexType = '';
  selectedStatus: '' | MapStatus = '';

  isLoading = true;
  errorMessage = '';
  isFiltrosOpen = false;

  constructor() {
    addIcons({
      calendarOutline,
      chevronForwardOutline,
      close,
      closeCircle,
      cloudOutline,
      cloudUploadOutline,
      layersOutline,
      optionsOutline,
      refreshOutline,
      scanOutline,
      warningOutline,
    });
  }

  get cantidadFiltrosActivos(): number {
    let count = 0;
    if (this.selectedIndex) count++;
    if (this.selectedStatus) count++;
    return count;
  }

  ngOnInit(): void {
    this.contextService.userRole$
      .pipe(takeUntil(this.destroy$))
      .subscribe((role) => {
        this.userRole = role;
        this.cdr.detectChanges();
      });

    this.contextService.selectedFarm$
      .pipe(takeUntil(this.destroy$))
      .subscribe((farm) => {
        const previousId = this.fincaActiva?.id;
        this.fincaActiva = farm;
        if (farm?.id) {
          if (farm.id !== previousId || !this.hasLoadedOnce) {
            this.cargarMapas();
          }
        } else {
          this.wsSub?.unsubscribe();
          this.subscribedFarmId = '';
          this.isLoading = false;
          this.mapas = [];
          this.filteredMapas = [];
          this.cdr.detectChanges();
        }
      });

    this.syncService.syncedEntity$
      .pipe(
        filter((ev) => ev.entity === 'SPECTRAL_MAP'),
        takeUntil(this.destroy$)
      )
      .subscribe(() => {
        if (this.fincaActiva?.id) {
          this.cargarMapas(true);
        }
      });
  }

  ionViewWillEnter(): void {
    if (this.hasLoadedOnce && this.fincaActiva?.id) {
      this.cargarMapas(true);
    }
  }

  ionViewWillLeave(): void {
    this.isFiltrosOpen = false;
  }

  cargarMapas(silent = false, refresher?: any): void {
    const farmId = this.fincaActiva?.id;
    if (!farmId) {
      this.isLoading = false;
      refresher?.target?.complete();
      return;
    }

    if (!silent) {
      this.isLoading = true;
    }
    this.errorMessage = '';

    this.spectralMapService
      .getMapsByFarm(farmId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (data) => {
          this.hasLoadedOnce = true;
          this.mapas = [...(data || [])].sort(
            (a, b) =>
              new Date(b.flightDate).getTime() -
              new Date(a.flightDate).getTime()
          );
          this.isLoading = false;
          this.aplicarFiltros();
          this.suscribirseAWebSocket(farmId);
          refresher?.target?.complete();
        },
        error: () => {
          this.isLoading = false;
          this.errorMessage =
            'No se pudieron cargar los mapas espectrales de la finca.';
          this.cdr.detectChanges();
          refresher?.target?.complete();
        },
      });
  }

  private suscribirseAWebSocket(farmId: string): void {
    if (this.subscribedFarmId === farmId && this.wsSub && !this.wsSub.closed) {
      return;
    }
    this.wsSub?.unsubscribe();
    this.subscribedFarmId = farmId;

    this.wsSub = this.websocketService
      .watchMapUpdates(farmId)
      .pipe(takeUntil(this.destroy$))
      .subscribe((update) => {
        const idx = this.mapas.findIndex((m) => m.idMap === update.mapId);
        if (idx > -1) {
          this.mapas[idx] = { ...this.mapas[idx], mapStatus: update.status };
          this.aplicarFiltros();
          if (update.status === 'READY') {
            this.cargarMapas(true);
          }
        } else {
          this.cargarMapas(true);
        }
      });
  }

  handleRefresh(event: any): void {
    this.cargarMapas(true, event);
  }

  onSearchInput(event: any): void {
    this.searchTerm = event?.detail?.value || '';
    this.aplicarFiltros();
  }

  onSearchClear(): void {
    this.searchTerm = '';
    this.aplicarFiltros();
  }

  seleccionarIndiceChip(index: '' | SpectralIndexType): void {
    this.selectedIndex = index;
    this.aplicarFiltros();
  }

  aplicarFiltros(): void {
    let result = [...this.mapas];
    const term = this.searchTerm.trim().toLowerCase();

    if (term) {
      result = result.filter(
        (m) =>
          (m.description || '').toLowerCase().includes(term) ||
          (m.indexType || '').toLowerCase().includes(term)
      );
    }

    if (this.selectedIndex) {
      result = result.filter((m) => m.indexType === this.selectedIndex);
    }

    if (this.selectedStatus) {
      result = result.filter((m) => m.mapStatus === this.selectedStatus);
    }

    this.filteredMapas = result;
    this.cdr.detectChanges();
  }

  abrirModalFiltros(): void {
    this.isFiltrosOpen = true;
  }

  cerrarModalFiltros(): void {
    this.isFiltrosOpen = false;
  }

  limpiarFiltros(): void {
    this.selectedIndex = '';
    this.selectedStatus = '';
    this.aplicarFiltros();
  }

  traducirEstado(status?: string): string {
    return getMapStatusLabel(status);
  }

  getDescripcionIndice(index?: string): string {
    return getIndexDescription(index);
  }

  verDetalle(mapa: SpectralMap): void {
    if (!mapa.idMap) return;
    this.router.navigate(['/mapas-espectrales', mapa.idMap]);
  }

  irAMisFincas(): void {
    this.router.navigate(['/home']);
  }

  ngOnDestroy(): void {
    this.wsSub?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  }
}
