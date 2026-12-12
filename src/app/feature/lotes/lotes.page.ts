import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectorRef,
  inject,
} from '@angular/core';

import { Router } from '@angular/router';
import { Subject, forkJoin, of } from 'rxjs';
import { catchError, filter, takeUntil } from 'rxjs/operators';
import {
  IonHeader,
  IonToolbar,
  IonButtons,
  IonMenuButton,
  IonTitle,
  IonButton,
  IonBadge,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  IonLabel,
  IonContent,
  IonRefresher,
  IonRefresherContent,
  IonCard,
  IonCardContent,
  IonIcon,
  IonSpinner,
  IonFab,
  IonFabButton,
  IonModal,
  IonList,
  IonItem,
  IonSelect,
  IonSelectOption,
  IonChip,
  ViewWillEnter,
  ViewWillLeave,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  add,
  chevronForwardOutline,
  close,
  closeCircle,
  cloudUploadOutline,
  gridOutline,
  leafOutline,
  optionsOutline,
  pawOutline,
  refreshOutline,
  resizeOutline,
  warningOutline,
} from 'ionicons/icons';

import { LotService } from '../../core/services/lot.service';
import { CropService } from '../../core/services/crop.service';
import { AnimalService } from '../../core/services/animal.service';
import { ContextService } from '../../core/services/context.service';
import { SyncService } from '../../core/services/sync.service';
import { AreaUnitPipe } from '../../shared/pipes/area-unit.pipe';
import { Finca } from '../../core/models/finca.model';
import { Cultivo } from '../../core/models/cultivo.model';
import { Animal } from '../../core/models/animal.model';
import {
  LIVESTOCK_LOT_TYPES,
  Lot,
  LotMainCategory,
  LotState,
  LotType,
  getLotColorByType,
  getLotTypeLabel,
  getSoilTypeLabel,
} from '../../core/models/lot.model';

type LotSegment = 'Todos' | 'Activos' | 'Sin Finca';

@Component({
  selector: 'app-lotes',
  templateUrl: './lotes.page.html',
  styleUrls: ['./lotes.page.scss'],
  standalone: true,
  imports: [
    IonHeader,
    IonToolbar,
    IonButtons,
    IonMenuButton,
    IonTitle,
    IonButton,
    IonBadge,
    IonSearchbar,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonCard,
    IonCardContent,
    IonIcon,
    IonSpinner,
    IonFab,
    IonFabButton,
    IonModal,
    IonList,
    IonItem,
    IonSelect,
    IonSelectOption,
    IonChip,
    AreaUnitPipe,
  ],
})
export class LotesPage
  implements OnInit, ViewWillEnter, ViewWillLeave, OnDestroy
{
  private lotService = inject(LotService);
  private cropService = inject(CropService);
  private animalService = inject(AnimalService);
  private contextService = inject(ContextService);
  private syncService = inject(SyncService);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  private destroy$ = new Subject<void>();
  private hasLoadedOnce = false;

  fincaActiva: Finca | null = null;
  userRole = '';

  lotesActivos: Lot[] = [];
  lotesEnFincaActivos: Lot[] = [];
  lotesSinFinca: Lot[] = [];
  lotesCombinados: Lot[] = [];
  filteredLotes: Lot[] = [];

  cultivosFinca: Cultivo[] = [];
  animalesFinca: Animal[] = [];

  isLoading = true;
  errorMessage = '';

  searchTerm = '';
  segmentoActual: LotSegment = 'Todos';

  isFiltrosOpen = false;
  selectedMainCategory: '' | LotMainCategory = '';
  selectedSubType: '' | LotType = '';
  selectedState: '' | LotState = '';

  constructor() {
    addIcons({
      add,
      chevronForwardOutline,
      close,
      closeCircle,
      cloudUploadOutline,
      gridOutline,
      leafOutline,
      optionsOutline,
      pawOutline,
      refreshOutline,
      resizeOutline,
      warningOutline,
    });
  }

  get canManageLots(): boolean {
    return (
      !!this.userRole &&
      this.userRole !== 'WORKER' &&
      this.userRole !== 'APPLICATOR'
    );
  }

  get isAgronomist(): boolean {
    return this.userRole === 'AGRONOMIST';
  }

  get isVeterinarian(): boolean {
    return this.userRole === 'VETERINARIAN';
  }

  get cantidadFiltrosActivos(): number {
    let count = 0;
    if (this.selectedMainCategory) count++;
    if (this.selectedSubType) count++;
    if (this.selectedState) count++;
    return count;
  }

  ngOnInit(): void {
    this.contextService.userRole$
      .pipe(takeUntil(this.destroy$))
      .subscribe((role) => {
        this.userRole = role;
        this.aplicarFiltros();
      });

    this.contextService.selectedFarm$
      .pipe(takeUntil(this.destroy$))
      .subscribe((farm) => {
        const previousId = this.fincaActiva?.id;
        this.fincaActiva = farm;
        if (farm?.id) {
          if (farm.id !== previousId || !this.hasLoadedOnce) {
            this.cargarDatos();
          }
        } else {
          this.isLoading = false;
          this.lotesActivos = [];
          this.lotesEnFincaActivos = [];
          this.lotesSinFinca = [];
          this.lotesCombinados = [];
          this.filteredLotes = [];
          this.cdr.detectChanges();
        }
      });

    this.syncService.syncedEntity$
      .pipe(
        filter((ev) => ev.entity === 'LOT'),
        takeUntil(this.destroy$)
      )
      .subscribe(() => {
        if (this.fincaActiva?.id) {
          this.cargarDatos(true);
        }
      });
  }

  ionViewWillEnter(): void {
    if (this.hasLoadedOnce && this.fincaActiva?.id) {
      this.cargarDatos(true);
    }
  }

  ionViewWillLeave(): void {
    this.isFiltrosOpen = false;
  }

  cargarDatos(silent = false, refresher?: any): void {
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

    forkJoin({
      farmLots: this.lotService.getLotsByFarm(farmId),
      unassignedLots: this.lotService
        .getUnassignedLots()
        .pipe(catchError(() => of([] as Lot[]))),
      crops: this.cropService
        .getCropsByFarm(farmId)
        .pipe(catchError(() => of([] as Cultivo[]))),
      animals: this.animalService
        .getAnimalsByFarm(farmId)
        .pipe(catchError(() => of([] as Animal[]))),
    })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ farmLots, unassignedLots, crops, animals }) => {
          this.hasLoadedOnce = true;
          this.lotesActivos = this.filtrarPorRol(farmLots);
          this.lotesEnFincaActivos = this.lotesActivos.filter(
            (l) => l.state !== 'INACTIVE'
          );
          this.lotesSinFinca = this.filtrarPorRol(unassignedLots);

          const seen = new Set(this.lotesActivos.map((l) => l.id));
          this.lotesCombinados = [
            ...this.lotesActivos,
            ...this.lotesSinFinca.filter((l) => !seen.has(l.id)),
          ];

          this.cultivosFinca = crops;
          this.animalesFinca = animals;
          this.isLoading = false;
          this.aplicarFiltros();
          refresher?.target?.complete();
        },
        error: () => {
          this.isLoading = false;
          this.errorMessage =
            'No se pudieron cargar los lotes de la finca. Verifica tu conexión.';
          this.cdr.detectChanges();
          refresher?.target?.complete();
        },
      });
  }

  private filtrarPorRol(lots: Lot[]): Lot[] {
    if (this.userRole === 'VETERINARIAN') {
      return lots.filter((l) =>
        LIVESTOCK_LOT_TYPES.includes(l.type as LotType)
      );
    }
    if (this.userRole === 'AGRONOMIST') {
      return lots.filter(
        (l) =>
          l.type !== 'WATER_ZONE' &&
          l.type !== 'HANDLING_PEN' &&
          l.type !== 'FEEDING_ZONE'
      );
    }
    return lots;
  }

  handleRefresh(event: any): void {
    this.cargarDatos(true, event);
  }

  onSearchInput(event: any): void {
    this.searchTerm = event?.detail?.value || '';
    this.aplicarFiltros();
  }

  onSearchClear(): void {
    this.searchTerm = '';
    this.aplicarFiltros();
  }

  onSegmentChange(event: any): void {
    this.segmentoActual = (event?.detail?.value || 'Todos') as LotSegment;
    this.aplicarFiltros();
  }

  onMainCategoryChange(value: '' | LotMainCategory): void {
    this.selectedMainCategory = value;
    if (value !== 'LIVESTOCK') {
      this.selectedSubType = '';
    }
    this.aplicarFiltros();
  }

  aplicarFiltros(): void {
    let base: Lot[];
    if (this.segmentoActual === 'Activos') {
      base = this.lotesEnFincaActivos;
    } else if (this.segmentoActual === 'Sin Finca') {
      base = this.lotesSinFinca;
    } else {
      base = this.lotesCombinados;
    }

    let result = [...base];

    const term = this.searchTerm.trim().toLowerCase();
    if (term) {
      result = result.filter(
        (l) =>
          l.name?.toLowerCase().includes(term) ||
          l.description?.toLowerCase().includes(term) ||
          getLotTypeLabel(l.type).toLowerCase().includes(term)
      );
    }

    if (this.selectedMainCategory === 'LIVESTOCK') {
      if (this.selectedSubType) {
        result = result.filter((l) => l.type === this.selectedSubType);
      } else {
        result = result.filter((l) =>
          LIVESTOCK_LOT_TYPES.includes(l.type as LotType)
        );
      }
    } else if (this.selectedMainCategory) {
      result = result.filter((l) => l.type === this.selectedMainCategory);
    }

    if (this.selectedState) {
      result = result.filter(
        (l) => (l.state || 'ACTIVE') === this.selectedState
      );
    }

    this.filteredLotes = result;
    this.cdr.detectChanges();
  }

  abrirModalFiltros(): void {
    this.isFiltrosOpen = true;
  }

  cerrarModalFiltros(): void {
    this.isFiltrosOpen = false;
  }

  quitarFiltroCategoria(): void {
    this.selectedMainCategory = '';
    this.selectedSubType = '';
    this.aplicarFiltros();
  }

  quitarFiltroSubtipo(): void {
    this.selectedSubType = '';
    this.aplicarFiltros();
  }

  quitarFiltroEstado(): void {
    this.selectedState = '';
    this.aplicarFiltros();
  }

  limpiarFiltros(): void {
    this.selectedMainCategory = '';
    this.selectedSubType = '';
    this.selectedState = '';
    this.aplicarFiltros();
  }

  getMainCategoryLabel(cat: '' | LotMainCategory): string {
    if (cat === 'LIVESTOCK') return 'Ganadería';
    if (cat === 'AGRICULTURAL') return 'Agrícola';
    if (cat === 'RESERVE') return 'Reserva';
    return '';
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

  hasSoilMetric(type?: string): boolean {
    return (
      type !== 'WATER_ZONE' &&
      type !== 'HANDLING_PEN' &&
      type !== 'FEEDING_ZONE'
    );
  }

  getAsignacionResumen(lote: Lot): {
    icon: string;
    text: string;
    empty: boolean;
  } {
    if (lote.type === 'AGRICULTURAL') {
      const cultivo = this.cultivosFinca.find((c) => c.loteId === lote.id);
      return cultivo
        ? {
            icon: 'leaf-outline',
            text: `Cultivo: ${cultivo.especie} (${cultivo.variedad})`,
            empty: false,
          }
        : { icon: 'leaf-outline', text: 'Sin cultivo asignado', empty: true };
    }

    if (lote.type === 'RESERVE') {
      return {
        icon: 'grid-outline',
        text: 'Área de reserva / monte',
        empty: false,
      };
    }

    const count = this.animalesFinca.filter((a) => a.loteId === lote.id).length;
    return {
      icon: 'paw-outline',
      text:
        count > 0 ? `Animales: ${count} asignados` : 'Sin animales asignados',
      empty: count === 0,
    };
  }

  crearLote(): void {
    this.router.navigate(['/lotes/nuevo']);
  }

  verDetalle(lote: Lot): void {
    this.router.navigate(['/lotes', lote.id]);
  }

  irAMisFincas(): void {
    this.router.navigate(['/home']);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
