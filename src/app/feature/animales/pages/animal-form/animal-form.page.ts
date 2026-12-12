import { CommonModule } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  inject,
} from '@angular/core';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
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
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ToastController,
  ViewDidEnter,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  checkmarkOutline,
  fitnessOutline,
  hardwareChipOutline,
  locationOutline,
  mapOutline,
  pawOutline,
  radioOutline,
  warningOutline,
} from 'ionicons/icons';
import * as L from 'leaflet';
import { Subject, forkJoin, of } from 'rxjs';
import { catchError, takeUntil } from 'rxjs/operators';
import {
  ANIMAL_CATEGORY_OPTIONS,
  ANIMAL_SEX_OPTIONS,
  ANIMAL_SPECIES_OPTIONS,
  AnimalUpsertDto,
  COMMON_BOVINE_RACES,
  CategoryAnimalBackend,
  SexBackend,
  SpeciesBackend,
  normalizeCategoryBackend,
  normalizeSpeciesBackend,
} from '../../../../core/models/animal.model';
import { Finca } from '../../../../core/models/finca.model';
import { Lot } from '../../../../core/models/lot.model';
import { AnimalService } from '../../../../core/services/animal.service';
import { Collar } from '../../../../core/models/collar.model';
import { CollarService } from '../../../../core/services/collar.service';
import { ContextService } from '../../../../core/services/context.service';
import { LotService } from '../../../../core/services/lot.service';
import { AreaUnitPipe } from '../../../../shared/pipes/area-unit.pipe';

@Component({
  selector: 'app-animal-form',
  templateUrl: './animal-form.page.html',
  styleUrls: ['./animal-form.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonContent,
    IonCard,
    IonCardContent,
    IonList,
    IonItem,
    IonInput,
    IonSelect,
    IonSelectOption,
    IonButton,
    IonIcon,
    IonSpinner,
    AreaUnitPipe,
  ],
})
export class AnimalFormPage implements OnInit, OnDestroy, ViewDidEnter {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private fb = inject(FormBuilder);
  private animalService = inject(AnimalService);
  private lotService = inject(LotService);
  private collarService = inject(CollarService);
  private contextService = inject(ContextService);
  private toastCtrl = inject(ToastController);
  private cdr = inject(ChangeDetectorRef);

  private destroy$ = new Subject<void>();
  private map?: L.Map;
  private lotPolygonLayer?: L.Polygon;

  esEdicion = false;
  animalId = '';
  preselectedLotId = '';

  fincaActiva: Finca | null = null;
  userRole = '';

  lotesDisponibles: Lot[] = [];
  loteSeleccionado: Lot | null = null;
  collaresDisponibles: Collar[] = [];
  collarActualEdicionId = '';
  collarActualEdicionRfid = '';

  activeStatus = true;
  isLoadingData = true;
  guardando = false;
  errorMessage = '';

  readonly especiesOpciones = ANIMAL_SPECIES_OPTIONS;
  readonly sexosOpciones = ANIMAL_SEX_OPTIONS;
  readonly categoriasOpciones = ANIMAL_CATEGORY_OPTIONS;
  readonly razasSugeridas = COMMON_BOVINE_RACES;

  animalForm = this.fb.nonNullable.group({
    visualCaravan: ['', [Validators.required, Validators.minLength(2)]],
    caravanSenasa: ['', [Validators.required, Validators.minLength(4)]],
    livestockKey: ['', [Validators.required, Validators.minLength(2)]],
    numRENSPA: ['', [Validators.required, Validators.minLength(3)]],
    internalManagementCaravan: [''],
    assignedCollarId: [''],
    species: ['BOVINE' as SpeciesBackend, Validators.required],
    race: ['', [Validators.required, Validators.minLength(2)]],
    sex: ['FEMALE' as SexBackend, Validators.required],
    category: ['COW' as CategoryAnimalBackend, Validators.required],
    birthdate: [this.getTodayDateInput(), Validators.required],
    currentWeight: [180, [Validators.required, Validators.min(1)]],
    assignedLotId: ['', Validators.required],
  });

  constructor() {
    addIcons({
      pawOutline,
      hardwareChipOutline,
      radioOutline,
      fitnessOutline,
      locationOutline,
      mapOutline,
      checkmarkOutline,
      warningOutline,
    });
  }

  ngOnInit(): void {
    this.animalId = this.route.snapshot.paramMap.get('id') || '';
    this.esEdicion = !!this.animalId;
    this.preselectedLotId =
      this.route.snapshot.queryParamMap.get('lotId') || '';

    this.animalForm.controls.sex.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe((sex) => {
        const currentCat = this.animalForm.controls.category.value;
        if (sex === 'MALE' && currentCat === 'CALF_FEMALE') {
          this.animalForm.controls.category.setValue('CALF_MALE');
        } else if (sex === 'FEMALE' && currentCat === 'CALF_MALE') {
          this.animalForm.controls.category.setValue('CALF_FEMALE');
        }
      });

    this.animalForm.controls.assignedLotId.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe((lotId) => {
        this.loteSeleccionado =
          this.lotesDisponibles.find((l) => l.id === lotId) || null;
        this.dibujarLoteSeleccionado();
      });

    this.contextService.userRole$
      .pipe(takeUntil(this.destroy$))
      .subscribe((role) => {
        this.userRole = role;
        this.cdr.detectChanges();
      });

    this.contextService.selectedFarm$
      .pipe(takeUntil(this.destroy$))
      .subscribe((farm) => {
        this.fincaActiva = farm;
        if (farm) {
          this.cargarDatosIniciales(farm.id);
        } else {
          this.isLoadingData = false;
          this.errorMessage =
            'Debes seleccionar una finca activa antes de registrar un animal.';
          this.cdr.detectChanges();
        }
      });
  }

  ionViewDidEnter(): void {
    setTimeout(() => {
      if (!this.map) {
        this.inicializarMapa();
      } else {
        this.map.invalidateSize();
      }
      this.dibujarLoteSeleccionado();
    }, 240);
  }

  ngOnDestroy(): void {
    this.destruirMapa();
    this.destroy$.next();
    this.destroy$.complete();
  }

  get mostrarRazasSugeridas(): boolean {
    return this.animalForm.controls.species.value === 'BOVINE';
  }

  get collarEdicionFueraDeLista(): boolean {
    if (!this.esEdicion || !this.collarActualEdicionId) return false;
    return !this.collaresDisponibles.some(
      (c) => c.id === this.collarActualEdicionId
    );
  }

  cargarDatosIniciales(farmId: string): void {
    this.isLoadingData = true;
    this.errorMessage = '';

    forkJoin({
      lots: this.lotService
        .getLotsByFarm(farmId)
        .pipe(catchError(() => of([] as Lot[]))),
      collars: this.collarService
        .getCollarsByFarm(farmId)
        .pipe(catchError(() => of([] as Collar[]))),
      animal: this.esEdicion
        ? this.animalService.getAnimalById(this.animalId, farmId)
        : of(null),
    })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ lots, collars, animal }) => {
          const currentLotId = animal?.loteId || '';
          this.lotesDisponibles = (lots || []).filter(
            (l) =>
              (l.type !== 'AGRICULTURAL' && l.state !== 'INACTIVE') ||
              (this.esEdicion && l.id === currentLotId)
          );

          this.collarActualEdicionId = animal?.collarId || '';
          this.collarActualEdicionRfid =
            animal?.collarRfid || 'Collar vinculado actual';

          this.collaresDisponibles = (collars || []).filter(
            (c) =>
              c.rawState === 'AVAILABLE' ||
              (this.esEdicion && c.id === this.collarActualEdicionId)
          );

          if (this.esEdicion && animal) {
            const rawSex: SexBackend =
              animal.rawSex || (animal.sexo === 'Macho' ? 'MALE' : 'FEMALE');
            const rawSpecies: SpeciesBackend =
              animal.rawSpecies || normalizeSpeciesBackend(animal.especie);
            const rawCategory: CategoryAnimalBackend =
              animal.rawCategory ||
              normalizeCategoryBackend(animal.categoria, rawSex);

            this.activeStatus = animal.active !== false;

            this.animalForm.patchValue({
              visualCaravan: animal.caravanaVisual || '',
              caravanSenasa: animal.caravanaSenasa || animal.rfid || '',
              livestockKey: animal.cuig || '',
              numRENSPA: animal.renspaActual || '',
              internalManagementCaravan: animal.caravanaInterna || '',
              assignedCollarId: animal.collarId || '',
              species: rawSpecies,
              race: animal.raza || '',
              sex: rawSex,
              category: rawCategory,
              birthdate: animal.fechaNacimiento
                ? this.formatDateForInput(animal.fechaNacimiento)
                : this.getTodayDateInput(),
              currentWeight: animal.pesoActual > 0 ? animal.pesoActual : 180,
              assignedLotId:
                animal.loteId || this.lotesDisponibles[0]?.id || '',
            });
          } else {
            const initialLotId =
              (this.preselectedLotId &&
              this.lotesDisponibles.some((l) => l.id === this.preselectedLotId)
                ? this.preselectedLotId
                : this.lotesDisponibles[0]?.id) || '';

            if (initialLotId) {
              this.animalForm.controls.assignedLotId.setValue(initialLotId);
            }
          }

          this.loteSeleccionado =
            this.lotesDisponibles.find(
              (l) => l.id === this.animalForm.controls.assignedLotId.value
            ) || null;

          this.isLoadingData = false;
          this.cdr.detectChanges();

          setTimeout(() => {
            if (!this.map) {
              this.inicializarMapa();
            }
            this.dibujarLoteSeleccionado();
          }, 180);
        },
        error: (err) => {
          console.error('Error cargando formulario de animal:', err);
          this.errorMessage =
            'No se pudieron cargar los datos necesarios para el formulario.';
          this.isLoadingData = false;
          this.cdr.detectChanges();
        },
      });
  }

  seleccionarRazaSugerida(raza: string): void {
    this.animalForm.controls.race.setValue(raza);
    this.animalForm.controls.race.markAsDirty();
  }

  guardarAnimal(): void {
    if (!this.fincaActiva) {
      this.errorMessage = 'Selecciona una finca activa antes de guardar.';
      return;
    }

    if (this.animalForm.invalid) {
      this.animalForm.markAllAsTouched();
      this.errorMessage =
        'Por favor completa todos los campos obligatorios marcados con (*).';
      return;
    }

    const raw = this.animalForm.getRawValue();
    const lotObj =
      this.lotesDisponibles.find((l) => l.id === raw.assignedLotId) || null;
    const collarObj =
      this.collaresDisponibles.find((c) => c.id === raw.assignedCollarId) ||
      null;

    const dto: AnimalUpsertDto = {
      visualCaravan: raw.visualCaravan.trim(),
      caravanSenasa: raw.caravanSenasa.trim(),
      livestockKey: raw.livestockKey.trim(),
      numRENSPA: raw.numRENSPA.trim(),
      internalManagementCaravan: raw.internalManagementCaravan.trim(),
      species: raw.species,
      race: raw.race.trim(),
      sex: raw.sex,
      category: raw.category,
      birthdate: raw.birthdate ? `${raw.birthdate}T00:00:00` : null,
      currentWeight: Number(raw.currentWeight) || 0,
      assignedLotId: raw.assignedLotId || null,
      assignedCollarId: raw.assignedCollarId || null,
      active: this.activeStatus,
    };

    const meta = {
      lotName: lotObj?.name || 'Sin Lote',
      farmName: this.fincaActiva.name,
      collarRfid:
        collarObj?.rfid ||
        (raw.assignedCollarId === this.collarActualEdicionId
          ? this.collarActualEdicionRfid
          : ''),
    };

    this.guardando = true;
    this.errorMessage = '';

    const request$ = this.esEdicion
      ? this.animalService.updateAnimal(
          this.animalId,
          this.fincaActiva.id,
          dto,
          meta
        )
      : this.animalService.createAnimal(this.fincaActiva.id, dto, meta);

    request$.pipe(takeUntil(this.destroy$)).subscribe({
      next: async (saved) => {
        this.guardando = false;
        await this.mostrarToast(
          saved.isPendingSync
            ? 'Guardado en cola local para sincronizar al recuperar conexión.'
            : this.esEdicion
              ? 'Datos del animal actualizados correctamente.'
              : 'Animal registrado exitosamente.',
          'success'
        );
        void this.router.navigate(['/animales', saved.id], {
          replaceUrl: true,
        });
      },
      error: (err) => {
        console.error('Error guardando animal:', err);
        this.guardando = false;
        this.errorMessage =
          err?.error?.message ||
          'No se pudo guardar el ejemplar. Verifica que el botón SENASA no esté duplicado.';
        this.cdr.detectChanges();
      },
    });
  }

  cancelar(): void {
    if (this.esEdicion && this.animalId) {
      void this.router.navigate(['/animales', this.animalId]);
    } else {
      void this.router.navigate(['/animales']);
    }
  }

  private inicializarMapa(): void {
    const container = document.getElementById('mapa-animal-form');
    if (!container || this.map) return;

    const defaultCenter: L.LatLngExpression = [-29.161, -67.4983];
    this.map = L.map(container, { zoomControl: false }).setView(
      defaultCenter,
      14
    );
    L.control.zoom({ position: 'topright' }).addTo(this.map);

    L.tileLayer('https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    }).addTo(this.map);

    if (this.fincaActiva?.polygon?.length) {
      const farmLayer = L.polygon(this.fincaActiva.polygon, {
        color: '#facc15',
        weight: 2,
        dashArray: '6, 6',
        fillOpacity: 0.04,
      }).addTo(this.map);
      this.map.fitBounds(farmLayer.getBounds(), { padding: [16, 16] });
    }
  }

  private dibujarLoteSeleccionado(): void {
    if (!this.map) return;
    if (this.lotPolygonLayer) {
      this.map.removeLayer(this.lotPolygonLayer);
      this.lotPolygonLayer = undefined;
    }

    if (this.loteSeleccionado && this.loteSeleccionado.polygon.length > 0) {
      this.lotPolygonLayer = L.polygon(this.loteSeleccionado.polygon, {
        color: '#ffffff',
        weight: 2,
        fillColor: '#0d8a5c',
        fillOpacity: 0.3,
      }).addTo(this.map);
      this.map.fitBounds(this.lotPolygonLayer.getBounds(), {
        padding: [18, 18],
      });
    }
  }

  private destruirMapa(): void {
    if (this.map) {
      this.map.remove();
      this.map = undefined;
      this.lotPolygonLayer = undefined;
    }
  }

  private formatDateForInput(date: Date): string {
    const d = new Date(date);
    if (isNaN(d.getTime())) return this.getTodayDateInput();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  private getTodayDateInput(): string {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  private async mostrarToast(
    message: string,
    color: 'success' | 'warning' | 'danger'
  ): Promise<void> {
    const toast = await this.toastCtrl.create({
      message,
      duration: 2400,
      color,
      position: 'bottom',
    });
    await toast.present();
  }
}
