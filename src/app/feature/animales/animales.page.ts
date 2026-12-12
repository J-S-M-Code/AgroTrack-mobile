import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonHeader,
  IonToolbar,
  IonButtons,
  IonMenuButton,
  IonTitle,
  IonButton,
  IonIcon,
  IonBadge,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  IonLabel,
  IonContent,
  IonRefresher,
  IonRefresherContent,
  IonChip,
  IonSpinner,
  IonCard,
  IonCardContent,
  IonFab,
  IonFabButton,
  IonModal,
  IonList,
  IonItem,
  IonSelect,
  IonSelectOption,
  ViewWillEnter,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addOutline,
  checkmarkCircleOutline,
  chevronForwardOutline,
  closeCircle,
  cloudUploadOutline,
  documentTextOutline,
  hardwareChipOutline,
  locationOutline,
  optionsOutline,
  pawOutline,
  radioOutline,
  refreshOutline,
  scaleOutline,
  warningOutline,
} from 'ionicons/icons';
import { Subject, forkJoin, of } from 'rxjs';
import { catchError, takeUntil } from 'rxjs/operators';
import {
  ANIMAL_CATEGORY_OPTIONS,
  ANIMAL_SPECIES_OPTIONS,
  Animal,
} from '../../core/models/animal.model';
import { Finca } from '../../core/models/finca.model';
import { Novedad } from '../../core/models/novedad.model';
import { AlertService } from '../../core/services/alert.service';
import { AnimalService } from '../../core/services/animal.service';
import { ContextService } from '../../core/services/context.service';
import { SyncService } from '../../core/services/sync.service';

export type SegmentoAnimales = 'Todos' | 'Activos' | 'Sin Lote';

@Component({
  selector: 'app-animales',
  templateUrl: './animales.page.html',
  styleUrls: ['./animales.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonMenuButton,
    IonTitle,
    IonButton,
    IonIcon,
    IonBadge,
    IonSearchbar,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonContent,
    IonRefresher,
    IonRefresherContent,
    IonChip,
    IonSpinner,
    IonCard,
    IonCardContent,
    IonFab,
    IonFabButton,
    IonModal,
    IonList,
    IonItem,
    IonSelect,
    IonSelectOption,
  ],
})
export class AnimalesPage implements OnInit, OnDestroy, ViewWillEnter {
  private router = inject(Router);
  private animalService = inject(AnimalService);
  private alertService = inject(AlertService);
  private contextService = inject(ContextService);
  private syncService = inject(SyncService);
  private cdr = inject(ChangeDetectorRef);

  private destroy$ = new Subject<void>();
  private hasLoadedOnce = false;

  fincaActiva: Finca | null = null;
  userRole = '';

  animalesEnFinca: Animal[] = [];
  animalesSinAsignar: Animal[] = [];
  filteredAnimales: Animal[] = [];
  novedadesFinca: Novedad[] = [];

  alertasPorAnimal = new Map<string, number>();
  notasPorAnimal = new Map<string, number>();

  segmentoActual: SegmentoAnimales = 'Todos';
  searchTerm = '';
  selectedEspecie = '';
  selectedCategoria = '';
  selectedLote = '';
  selectedEstado: '' | 'ACTIVE' | 'INACTIVE' = '';

  isLoading = false;
  errorMessage = '';
  isFilterModalOpen = false;

  readonly especiesOpciones = ANIMAL_SPECIES_OPTIONS;
  readonly categoriasOpciones = ANIMAL_CATEGORY_OPTIONS;

  constructor() {
    addIcons({
      optionsOutline,
      pawOutline,
      addOutline,
      chevronForwardOutline,
      hardwareChipOutline,
      locationOutline,
      radioOutline,
      scaleOutline,
      warningOutline,
      checkmarkCircleOutline,
      documentTextOutline,
      cloudUploadOutline,
      refreshOutline,
      closeCircle,
    });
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
        if (farm && farm.id !== previousId) {
          this.cargarDatos();
        } else if (!farm) {
          this.animalesEnFinca = [];
          this.animalesSinAsignar = [];
          this.filteredAnimales = [];
          this.cdr.detectChanges();
        }
      });

    this.syncService.syncedEntity$
      .pipe(takeUntil(this.destroy$))
      .subscribe((evt) => {
        if (
          this.fincaActiva &&
          (evt.entity === 'ANIMAL' || evt.entity === 'ALERT') &&
          evt.farmId === this.fincaActiva.id
        ) {
          this.cargarDatos();
        }
      });
  }

  ionViewWillEnter(): void {
    if (this.hasLoadedOnce && this.fincaActiva) {
      this.cargarDatos(undefined, true);
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get canManageAnimals(): boolean {
    return this.userRole === 'OWNER' || this.userRole === 'FOREMAN';
  }

  get animalesCombinados(): Animal[] {
    const map = new Map<string, Animal>();
    for (const a of this.animalesEnFinca) {
      map.set(a.id, a);
    }
    for (const u of this.animalesSinAsignar) {
      if (!map.has(u.id)) {
        map.set(u.id, u);
      }
    }
    return Array.from(map.values());
  }

  get animalesActivosEnFinca(): Animal[] {
    return this.animalesEnFinca.filter((a) => a.active !== false);
  }

  get animalesSinLote(): Animal[] {
    return this.animalesCombinados.filter(
      (a) => !a.loteId || a.loteAsignado === 'Sin Lote'
    );
  }

  get lotesDisponiblesFiltro(): string[] {
    const set = new Set<string>();
    for (const a of this.animalesEnFinca) {
      if (a.loteAsignado && a.loteAsignado !== 'Sin Lote') {
        set.add(a.loteAsignado);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  get cantidadFiltrosActivos(): number {
    let count = 0;
    if (this.selectedEspecie) count++;
    if (this.selectedCategoria) count++;
    if (this.selectedLote) count++;
    if (this.selectedEstado) count++;
    return count;
  }

  cargarDatos(refresherEvent?: any, silent = false): void {
    if (!this.fincaActiva) {
      if (refresherEvent) refresherEvent.target.complete();
      return;
    }

    if (!refresherEvent && !silent) {
      this.isLoading = true;
    }
    this.errorMessage = '';
    this.cdr.detectChanges();

    const farmId = this.fincaActiva.id;
    forkJoin({
      farmAnimals: this.animalService.getAnimalsByFarm(farmId),
      unassigned: this.animalService
        .getUnassignedAnimals()
        .pipe(catchError(() => of([] as Animal[]))),
      alerts: this.alertService
        .getAlertsByFarm(farmId)
        .pipe(catchError(() => of([] as Novedad[]))),
    })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ farmAnimals, unassigned, alerts }) => {
          this.hasLoadedOnce = true;
          this.animalesEnFinca = farmAnimals || [];
          this.animalesSinAsignar = unassigned || [];
          this.novedadesFinca = alerts || [];
          this.calcularResumenAlertas();
          this.aplicarFiltros();
          this.isLoading = false;
          if (refresherEvent) refresherEvent.target.complete();
          this.cdr.detectChanges();
        },
        error: (err) => {
          console.error('Error cargando animales:', err);
          this.errorMessage =
            'No se pudo obtener el padrón de animales de la finca.';
          this.isLoading = false;
          if (refresherEvent) refresherEvent.target.complete();
          this.cdr.detectChanges();
        },
      });
  }

  private calcularResumenAlertas(): void {
    this.alertasPorAnimal.clear();
    this.notasPorAnimal.clear();

    for (const animal of this.animalesCombinados) {
      let alertas = 0;
      let notas = 0;
      for (const nov of this.novedadesFinca) {
        const esDelAnimal =
          !!nov.relatedAnimalId && String(nov.relatedAnimalId) === String(animal.id);
        const esDelLote =
          !nov.relatedAnimalId &&
          !!animal.loteId &&
          !!nov.relatedLotId &&
          String(nov.relatedLotId) === String(animal.loteId);

        if (esDelAnimal || esDelLote) {
          if (nov.rawRecordType === 'NOTE' || nov.tipo === 'Nota') {
            notas++;
          } else {
            alertas++;
          }
        }
      }
      this.alertasPorAnimal.set(animal.id, alertas);
      this.notasPorAnimal.set(animal.id, notas);
    }
  }

  getAlertasCount(animalId: string): number {
    return this.alertasPorAnimal.get(animalId) || 0;
  }

  getNotasCount(animalId: string): number {
    return this.notasPorAnimal.get(animalId) || 0;
  }

  handleRefresh(event: any): void {
    this.cargarDatos(event);
  }

  onSearchInput(event: any): void {
    this.searchTerm = String(
      event?.detail?.value ?? event?.target?.value ?? ''
    ).trim();
    this.aplicarFiltros();
  }

  onSearchClear(): void {
    this.searchTerm = '';
    this.aplicarFiltros();
  }

  onSegmentChange(event: any): void {
    const val = event?.detail?.value as SegmentoAnimales;
    if (val) {
      this.segmentoActual = val;
      this.aplicarFiltros();
    }
  }

  abrirModalFiltros(): void {
    this.isFilterModalOpen = true;
  }

  cerrarModalFiltros(): void {
    this.isFilterModalOpen = false;
  }

  onEspecieChange(event: any): void {
    this.selectedEspecie = event?.detail?.value ?? '';
    this.aplicarFiltros();
  }

  onCategoriaChange(event: any): void {
    this.selectedCategoria = event?.detail?.value ?? '';
    this.aplicarFiltros();
  }

  onLoteFiltroChange(event: any): void {
    this.selectedLote = event?.detail?.value ?? '';
    this.aplicarFiltros();
  }

  onEstadoChange(event: any): void {
    this.selectedEstado = event?.detail?.value ?? '';
    this.aplicarFiltros();
  }

  quitarFiltroEspecie(): void {
    this.selectedEspecie = '';
    this.aplicarFiltros();
  }

  quitarFiltroCategoria(): void {
    this.selectedCategoria = '';
    this.aplicarFiltros();
  }

  quitarFiltroLote(): void {
    this.selectedLote = '';
    this.aplicarFiltros();
  }

  quitarFiltroEstado(): void {
    this.selectedEstado = '';
    this.aplicarFiltros();
  }

  limpiarFiltros(): void {
    this.selectedEspecie = '';
    this.selectedCategoria = '';
    this.selectedLote = '';
    this.selectedEstado = '';
    this.aplicarFiltros();
  }

  aplicarFiltros(): void {
    let base: Animal[] = [];
    if (this.segmentoActual === 'Activos') {
      base = [...this.animalesActivosEnFinca];
    } else if (this.segmentoActual === 'Sin Lote') {
      base = [...this.animalesSinLote];
    } else {
      base = [...this.animalesCombinados];
    }

    if (this.selectedEspecie) {
      base = base.filter((a) => a.especie === this.selectedEspecie);
    }

    if (this.selectedCategoria) {
      base = base.filter(
        (a) =>
          a.categoria === this.selectedCategoria ||
          (this.selectedCategoria === 'Torito (MEJ)' && a.categoria === 'Torito')
      );
    }

    if (this.selectedLote) {
      base = base.filter((a) => a.loteAsignado === this.selectedLote);
    }

    if (this.selectedEstado === 'ACTIVE') {
      base = base.filter((a) => a.active !== false);
    } else if (this.selectedEstado === 'INACTIVE') {
      base = base.filter((a) => a.active === false);
    }

    if (this.searchTerm) {
      const q = this.searchTerm.toLowerCase();
      base = base.filter(
        (a) =>
          (a.caravanaVisual || '').toLowerCase().includes(q) ||
          (a.caravanaSenasa || '').toLowerCase().includes(q) ||
          (a.rfid || '').toLowerCase().includes(q) ||
          (a.caravanaInterna || '').toLowerCase().includes(q) ||
          (a.cuig || '').toLowerCase().includes(q) ||
          (a.raza || '').toLowerCase().includes(q) ||
          (a.loteAsignado || '').toLowerCase().includes(q) ||
          (a.especie || '').toLowerCase().includes(q) ||
          (a.categoria || '').toLowerCase().includes(q)
      );
    }

    this.filteredAnimales = base;
    this.cdr.detectChanges();
  }

  verDetalle(animal: Animal): void {
    void this.router.navigate(['/animales', animal.id]);
  }

  irANuevoAnimal(): void {
    void this.router.navigate(['/animales/nuevo']);
  }

  irAMisFincas(): void {
    void this.router.navigate(['/home']);
  }
}
