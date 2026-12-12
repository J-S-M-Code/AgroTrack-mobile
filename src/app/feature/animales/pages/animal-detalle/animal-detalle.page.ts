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
  IonModal,
  IonRefresher,
  IonRefresherContent,
  IonSelect,
  IonSelectOption,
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
  checkmarkCircleOutline,
  chevronForwardOutline,
  close,
  closeCircle,
  cloudUploadOutline,
  createOutline,
  documentTextOutline,
  ellipsisVertical,
  fitnessOutline,
  hardwareChipOutline,
  locationOutline,
  mapOutline,
  medkitOutline,
  notificationsOutline,
  pawOutline,
  personOutline,
  radioOutline,
  refreshOutline,
  swapHorizontalOutline,
  trashOutline,
  warningOutline,
} from 'ionicons/icons';
import * as L from 'leaflet';
import { Subject, Subscription, forkJoin, from, of } from 'rxjs';
import { catchError, switchMap, takeUntil } from 'rxjs/operators';
import { AuthService } from '../../../../core/auth/services/auth.service';
import {
  Animal,
  HEALTH_EVENT_TYPE_OPTIONS,
  HealthEventRecord,
  HealthEventType,
} from '../../../../core/models/animal.model';
import { Lot } from '../../../../core/models/lot.model';
import { Novedad } from '../../../../core/models/novedad.model';
import { AlertService } from '../../../../core/services/alert.service';
import { AnimalService } from '../../../../core/services/animal.service';
import { Collar } from '../../../../core/models/collar.model';
import { CollarService } from '../../../../core/services/collar.service';
import { ContextService } from '../../../../core/services/context.service';
import { LotService } from '../../../../core/services/lot.service';
import { SyncService } from '../../../../core/services/sync.service';
import { UserService } from '../../../../core/services/user.service';
import {
  TelemetryEvent,
  WebsocketService,
} from '../../../../core/services/websocket.service';
import { AreaUnitPipe } from '../../../../shared/pipes/area-unit.pipe';

export type FiltroNovedadAnimal = 'Todas' | 'Alerta' | 'Nota';

@Component({
  selector: 'app-animal-detalle',
  templateUrl: './animal-detalle.page.html',
  styleUrls: ['./animal-detalle.page.scss'],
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
    IonSelect,
    IonSelectOption,
    AreaUnitPipe,
  ],
})
export class AnimalDetallePage
  implements OnInit, OnDestroy, ViewDidEnter, ViewWillLeave
{
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private fb = inject(FormBuilder);
  private animalService = inject(AnimalService);
  private lotService = inject(LotService);
  private collarService = inject(CollarService);
  private alertService = inject(AlertService);
  private contextService = inject(ContextService);
  private authService = inject(AuthService);
  private userService = inject(UserService);
  private syncService = inject(SyncService);
  private websocketService = inject(WebsocketService);
  private toastCtrl = inject(ToastController);
  private cdr = inject(ChangeDetectorRef);

  private destroy$ = new Subject<void>();
  private wsSub?: Subscription;
  private map?: L.Map;
  private animalMarker?: L.Marker;
  private lotPolygonLayer?: L.Polygon;
  private pendingActionAfterDismiss:
    | 'editar'
    | 'mover'
    | 'sanidad'
    | 'eliminar'
    | null = null;

  animalId = '';
  farmId = '';
  farmName = '';
  userRole = '';
  currentUserId = '';
  currentUserName = 'Profesional actuante';

  animal: Animal | null = null;
  loteActual: Lot | null = null;
  lotesGanaderos: Lot[] = [];
  collarDetalle: Collar | null = null;

  novedadesAnimal: Novedad[] = [];
  novedadesFiltradas: Novedad[] = [];
  filtroNovedad: FiltroNovedadAnimal = 'Todas';
  mostrarTodasNovedades = false;

  eventosSanitarios: HealthEventRecord[] = [];
  mostrarTodosSanidad = false;
  ultimaTelemetria: TelemetryEvent | null = null;

  isLoading = true;
  errorMessage = '';

  isMenuAccionesOpen = false;
  isMoverModalOpen = false;
  isHealthModalOpen = false;
  isEliminarModalOpen = false;

  procesandoMovimiento = false;
  procesandoSanidad = false;
  eliminando = false;

  moveErrorMessage = '';
  healthErrorMessage = '';
  deleteErrorMessage = '';

  readonly healthTypes = HEALTH_EVENT_TYPE_OPTIONS;

  moveForm = this.fb.nonNullable.group({
    destinationLotId: ['', Validators.required],
  });

  healthForm = this.fb.nonNullable.group({
    type: ['VACCINATION' as HealthEventType, Validators.required],
    date: [this.getTodayDateInput(), Validators.required],
    treatment: ['', [Validators.required, Validators.minLength(2)]],
    numAct: ['', Validators.required],
    observation: [''],
  });

  deleteForm = this.fb.nonNullable.group({
    confirmCaravan: ['', Validators.required],
    reason: ['', [Validators.required, Validators.minLength(3)]],
  });

  constructor() {
    addIcons({
      ellipsisVertical,
      pawOutline,
      hardwareChipOutline,
      radioOutline,
      fitnessOutline,
      locationOutline,
      notificationsOutline,
      medkitOutline,
      swapHorizontalOutline,
      createOutline,
      trashOutline,
      warningOutline,
      checkmarkCircleOutline,
      documentTextOutline,
      chevronForwardOutline,
      cloudUploadOutline,
      personOutline,
      mapOutline,
      addOutline,
      refreshOutline,
      close,
      closeCircle,
    });
  }

  async ngOnInit(): Promise<void> {
    this.animalId = this.route.snapshot.paramMap.get('id') || '';
    this.currentUserId = (await this.authService.getUserId()) || '';

    this.userService
      .getCurrentUser()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (u) => {
          if (u?.id) this.currentUserId = u.id;
          if (u?.name) {
            this.currentUserName = u.lastName
              ? `${u.name} ${u.lastName}`
              : u.name;
          }
        },
        error: () => {},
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
        if (farm) {
          this.farmId = farm.id;
          this.farmName = farm.name;
          this.cargarDetalle();
        } else {
          this.isLoading = false;
          this.errorMessage = 'Selecciona una finca activa para ver el animal.';
          this.cdr.detectChanges();
        }
      });

    this.syncService.syncedEntity$
      .pipe(takeUntil(this.destroy$))
      .subscribe((evt) => {
        if (
          this.farmId &&
          (evt.entity === 'ANIMAL' || evt.entity === 'ALERT') &&
          evt.farmId === this.farmId
        ) {
          this.cargarDetalle();
        }
      });
  }

  ionViewDidEnter(): void {
    setTimeout(() => {
      if (this.map) {
        this.map.invalidateSize();
      } else if (this.animal && this.loteActual?.polygon?.length) {
        this.inicializarMapa();
      }
    }, 220);
  }

  ionViewWillLeave(): void {
    this.isMenuAccionesOpen = false;
    this.isMoverModalOpen = false;
    this.isHealthModalOpen = false;
    this.isEliminarModalOpen = false;
  }

  ngOnDestroy(): void {
    this.wsSub?.unsubscribe();
    this.destruirMapa();
    this.destroy$.next();
    this.destroy$.complete();
  }

  get canManageAnimal(): boolean {
    return this.userRole === 'OWNER' || this.userRole === 'FOREMAN';
  }

  get canRegisterHealthEvent(): boolean {
    return (
      this.userRole === 'OWNER' ||
      this.userRole === 'FOREMAN' ||
      this.userRole === 'VETERINARIAN'
    );
  }

  get hasDetailActions(): boolean {
    return this.canManageAnimal || this.canRegisterHealthEvent;
  }

  get alertasActivasCount(): number {
    return this.novedadesAnimal.filter((n) => n.tipo === 'Alerta').length;
  }

  get notasCount(): number {
    return this.novedadesAnimal.filter((n) => n.tipo === 'Nota').length;
  }

  get novedadesVisibles(): Novedad[] {
    return this.mostrarTodasNovedades
      ? this.novedadesFiltradas
      : this.novedadesFiltradas.slice(0, 3);
  }

  get eventosSanitariosVisibles(): HealthEventRecord[] {
    return this.mostrarTodosSanidad
      ? this.eventosSanitarios
      : this.eventosSanitarios.slice(0, 3);
  }

  toggleMostrarTodasNovedades(): void {
    this.mostrarTodasNovedades = !this.mostrarTodasNovedades;
  }

  toggleMostrarTodosSanidad(): void {
    this.mostrarTodosSanidad = !this.mostrarTodosSanidad;
  }

  get lotesDestinoMovimiento(): Lot[] {
    return this.lotesGanaderos.filter(
      (l) => l.id !== (this.animal?.loteId || '')
    );
  }

  cargarDetalle(refresherEvent?: any): void {
    if (!this.animalId || !this.farmId) {
      this.isLoading = false;
      if (refresherEvent) refresherEvent.target.complete();
      return;
    }

    if (!refresherEvent) {
      this.isLoading = true;
    }
    this.errorMessage = '';
    this.cdr.detectChanges();

    forkJoin({
      animal: this.animalService.getAnimalById(this.animalId, this.farmId),
      lots: this.lotService
        .getLotsByFarm(this.farmId)
        .pipe(catchError(() => of([] as Lot[]))),
      collars: this.collarService
        .getCollarsByFarm(this.farmId)
        .pipe(catchError(() => of([] as Collar[]))),
      alerts: this.alertService
        .getAlertsByFarm(this.farmId)
        .pipe(catchError(() => of([] as Novedad[]))),
      healthHistory: from(this.animalService.getLocalHealthHistory(this.animalId)),
    })
      .pipe(
        switchMap((res) =>
          (res.animal?.collarId
            ? this.collarService.getLatestGpsPosition(
                res.animal.collarId,
                this.farmId
              )
            : of(null)
          ).pipe(
            catchError(() => of(null)),
            switchMap((latestTelemetry) => of({ ...res, latestTelemetry }))
          )
        ),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: ({ animal, lots, collars, alerts, healthHistory, latestTelemetry }) => {
          this.animal = animal;
          this.ultimaTelemetria = latestTelemetry || null;
          this.lotesGanaderos = (lots || []).filter(
            (l) => l.type !== 'AGRICULTURAL' && l.state !== 'INACTIVE'
          );
          this.loteActual =
            (lots || []).find((l) => String(l.id) === String(animal.loteId)) ||
            null;
          if (this.loteActual && (!animal.loteAsignado || animal.loteAsignado === 'Lote asignado')) {
            this.animal = { ...animal, loteAsignado: this.loteActual.name };
          }

          this.collarDetalle = animal.collarId
            ? (collars || []).find((c) => c.id === animal.collarId) || null
            : null;

          this.novedadesAnimal = (alerts || [])
            .filter((nov) => {
              const esDelAnimal =
                !!nov.relatedAnimalId &&
                String(nov.relatedAnimalId) === String(animal.id);
              const esDelLote =
                !nov.relatedAnimalId &&
                !!animal.loteId &&
                !!nov.relatedLotId &&
                String(nov.relatedLotId) === String(animal.loteId);
              return esDelAnimal || esDelLote;
            })
            .sort(
              (a, b) =>
                new Date(b.fecha).getTime() - new Date(a.fecha).getTime()
            );
          this.aplicarFiltroNovedad(this.filtroNovedad);

          this.eventosSanitarios = healthHistory || [];
          this.isLoading = false;
          if (refresherEvent) refresherEvent.target.complete();
          this.suscribirseATiempoReal(this.farmId);
          this.cdr.detectChanges();

          setTimeout(() => {
            this.destruirMapa();
            if (this.loteActual?.polygon?.length || this.ultimaTelemetria) {
              this.inicializarMapa();
            }
          }, 180);
        },
        error: (err) => {
          console.error('Error al cargar detalle del animal:', err);
          this.errorMessage =
            'No se pudo obtener la ficha completa del ejemplar.';
          this.isLoading = false;
          if (refresherEvent) refresherEvent.target.complete();
          this.cdr.detectChanges();
        },
      });
  }

  handleRefresh(event: any): void {
    this.cargarDetalle(event);
  }

  calcularEdad(fecha?: Date): string {
    if (!fecha) return '';
    const nac = new Date(fecha);
    if (isNaN(nac.getTime())) return '';
    const hoy = new Date();
    let meses =
      (hoy.getFullYear() - nac.getFullYear()) * 12 +
      (hoy.getMonth() - nac.getMonth());
    if (meses < 0) meses = 0;
    if (meses < 12) {
      return `${meses} ${meses === 1 ? 'mes' : 'meses'}`;
    }
    const anios = Math.floor(meses / 12);
    const restoMeses = meses % 12;
    return restoMeses > 0
      ? `${anios}a ${restoMeses}m`
      : `${anios} ${anios === 1 ? 'año' : 'años'}`;
  }

  aplicarFiltroNovedad(filtro: FiltroNovedadAnimal): void {
    this.filtroNovedad = filtro;
    this.mostrarTodasNovedades = false;
    if (filtro === 'Todas') {
      this.novedadesFiltradas = [...this.novedadesAnimal];
    } else {
      this.novedadesFiltradas = this.novedadesAnimal.filter(
        (n) => n.tipo === filtro
      );
    }
  }

  getConteoNovedad(filtro: FiltroNovedadAnimal): number {
    if (filtro === 'Todas') return this.novedadesAnimal.length;
    return this.novedadesAnimal.filter((n) => n.tipo === filtro).length;
  }

  irARegistrarNovedad(): void {
    if (!this.animal) return;
    void this.router.navigate(['/novedades/nueva'], {
      queryParams: {
        animalId: this.animal.id,
        lotId: this.animal.loteId || undefined,
      },
    });
  }

  verDetalleNovedad(novedad: Novedad): void {
    if (!novedad.id) return;
    void this.router.navigate(['/novedades', novedad.id]);
  }

  irADetalleLote(): void {
    if (!this.animal?.loteId) return;
    void this.router.navigate(['/lotes', this.animal.loteId]);
  }

  abrirMenuAcciones(): void {
    this.pendingActionAfterDismiss = null;
    this.isMenuAccionesOpen = true;
  }

  cerrarMenuAcciones(): void {
    this.isMenuAccionesOpen = false;
  }

  ejecutarAccionMenu(
    accion: 'editar' | 'mover' | 'sanidad' | 'eliminar'
  ): void {
    this.pendingActionAfterDismiss = accion;
    this.isMenuAccionesOpen = false;
  }

  onMenuAccionesDismiss(): void {
    this.isMenuAccionesOpen = false;
    const accion = this.pendingActionAfterDismiss;
    this.pendingActionAfterDismiss = null;

    if (!accion || !this.animal) return;

    if (accion === 'editar') {
      void this.router.navigate(['/animales/editar', this.animal.id]);
    } else if (accion === 'mover') {
      this.abrirModalMover();
    } else if (accion === 'sanidad') {
      this.abrirModalSanidad();
    } else if (accion === 'eliminar') {
      this.abrirModalEliminar();
    }
  }

  abrirModalMover(): void {
    this.moveErrorMessage = '';
    const sugerido = this.lotesDestinoMovimiento[0]?.id || '';
    this.moveForm.reset({ destinationLotId: sugerido });
    this.isMoverModalOpen = true;
  }

  cerrarModalMover(): void {
    if (this.procesandoMovimiento) return;
    this.isMoverModalOpen = false;
  }

  async confirmarMovimiento(): Promise<void> {
    if (!this.animal) return;
    if (this.moveForm.invalid) {
      this.moveForm.markAllAsTouched();
      this.moveErrorMessage = 'Selecciona un potrero de destino válido.';
      return;
    }

    const userId =
      this.currentUserId || (await this.authService.getUserId()) || '';
    if (!userId) {
      this.moveErrorMessage =
        'No se pudo identificar al usuario autenticado para registrar el movimiento.';
      return;
    }

    const destId = this.moveForm.controls.destinationLotId.value;
    const destLot = this.lotesGanaderos.find((l) => l.id === destId);
    const targetFarmId = this.animal.fincaId || this.farmId;

    this.procesandoMovimiento = true;
    this.moveErrorMessage = '';

    this.animalService
      .moveAnimal(
        this.animal.id,
        targetFarmId,
        destId,
        userId,
        destLot?.name
      )
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: async () => {
          this.procesandoMovimiento = false;
          this.isMoverModalOpen = false;
          await this.mostrarToast(
            `Animal trasladado a ${destLot?.name || 'nuevo potrero'}.`,
            'success'
          );
          this.cargarDetalle();
        },
        error: (err) => {
          this.procesandoMovimiento = false;
          this.moveErrorMessage =
            err?.error?.message ||
            'No se pudo registrar el traslado del animal.';
          this.cdr.detectChanges();
        },
      });
  }

  abrirModalSanidad(): void {
    this.healthErrorMessage = '';
    this.healthForm.reset({
      type: 'VACCINATION',
      date: this.getTodayDateInput(),
      treatment: '',
      numAct: '',
      observation: '',
    });
    this.isHealthModalOpen = true;
  }

  cerrarModalSanidad(): void {
    if (this.procesandoSanidad) return;
    this.isHealthModalOpen = false;
  }

  async confirmarEventoSanitario(): Promise<void> {
    if (!this.animal) return;
    if (this.healthForm.invalid) {
      this.healthForm.markAllAsTouched();
      this.healthErrorMessage =
        'Completa tipo, fecha, tratamiento/vacuna y número de acta.';
      return;
    }

    const vetId =
      this.currentUserId || (await this.authService.getUserId()) || '';
    if (!vetId) {
      this.healthErrorMessage =
        'No se pudo identificar al profesional responsable.';
      return;
    }

    const raw = this.healthForm.getRawValue();
    const isoDate = raw.date.includes('T')
      ? raw.date
      : `${raw.date}T09:00:00`;
    const targetFarmId = this.animal.fincaId || this.farmId;

    this.procesandoSanidad = true;
    this.healthErrorMessage = '';

    this.animalService
      .registerHealthEvent(
        this.animal.id,
        targetFarmId,
        {
          date: isoDate,
          type: raw.type,
          treatment: raw.treatment.trim(),
          numAct: raw.numAct.trim(),
          observation: raw.observation.trim(),
          veterinarianId: vetId,
        },
        this.currentUserName
      )
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: async (record) => {
          this.procesandoSanidad = false;
          this.isHealthModalOpen = false;
          this.eventosSanitarios = [record, ...this.eventosSanitarios];
          this.cdr.detectChanges();
          await this.mostrarToast(
            record.isPendingSync
              ? 'Evento sanitario guardado offline para sincronizar.'
              : 'Evento sanitario registrado correctamente.',
            'success'
          );
        },
        error: (err) => {
          this.procesandoSanidad = false;
          this.healthErrorMessage =
            err?.error?.message ||
            'No se pudo registrar el evento sanitario.';
          this.cdr.detectChanges();
        },
      });
  }

  abrirModalEliminar(): void {
    this.deleteErrorMessage = '';
    this.deleteForm.reset({ confirmCaravan: '', reason: '' });
    this.isEliminarModalOpen = true;
  }

  cerrarModalEliminar(): void {
    if (this.eliminando) return;
    this.isEliminarModalOpen = false;
  }

  confirmarEliminacion(): void {
    if (!this.animal) return;
    const expected = (
      this.animal.caravanaSenasa ||
      this.animal.caravanaVisual ||
      ''
    ).trim();
    const typed = this.deleteForm.controls.confirmCaravan.value.trim();
    const reason = this.deleteForm.controls.reason.value.trim();

    if (typed !== expected) {
      this.deleteErrorMessage = `Debes escribir exactamente "${expected}" para confirmar la baja.`;
      return;
    }
    if (reason.length < 3) {
      this.deleteErrorMessage =
        'Ingresa un motivo válido de baja (ej. Venta, Muerte, Traslado).';
      return;
    }

    const targetFarmId = this.animal.fincaId || this.farmId;
    this.eliminando = true;
    this.deleteErrorMessage = '';

    this.animalService
      .deleteAnimal(this.animal.id, targetFarmId, reason)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: async () => {
          this.eliminando = false;
          this.isEliminarModalOpen = false;
          await this.mostrarToast('Animal dado de baja correctamente.', 'success');
          void this.router.navigate(['/animales']);
        },
        error: (err) => {
          this.eliminando = false;
          this.deleteErrorMessage =
            err?.error?.message ||
            'Ocurrió un error al intentar dar de baja el animal.';
          this.cdr.detectChanges();
        },
      });
  }

  private suscribirseATiempoReal(farmId: string): void {
    this.wsSub?.unsubscribe();
    this.wsSub = new Subscription();

    this.wsSub.add(
      this.websocketService
        .watchTelemetry(farmId)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (evt) => {
            if (!this.animal) return;
            const matchByAnimal =
              !!evt.animalId && String(evt.animalId) === String(this.animal.id);
            const matchByCollar =
              !!this.animal.collarId &&
              String(evt.collarId) === String(this.animal.collarId);
            if (!matchByAnimal && !matchByCollar) return;

            this.ultimaTelemetria = evt;
            this.actualizarMarcadorEnVivo(evt);
            this.cdr.detectChanges();
          },
          error: () => {},
        })
    );

    this.wsSub.add(
      this.websocketService
        .watchAlerts(farmId)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (rawAlert) => {
            if (!this.animal || !rawAlert) return;
            const mapped = this.alertService.mapAlert(rawAlert);
            const esDelAnimal =
              !!mapped.relatedAnimalId &&
              String(mapped.relatedAnimalId) === String(this.animal.id);
            const esDelLote =
              !mapped.relatedAnimalId &&
              !!this.animal.loteId &&
              !!mapped.relatedLotId &&
              String(mapped.relatedLotId) === String(this.animal.loteId);

            if (!esDelAnimal && !esDelLote) return;
            if (this.novedadesAnimal.some((n) => n.id === mapped.id)) return;

            this.novedadesAnimal = [mapped, ...this.novedadesAnimal];
            this.aplicarFiltroNovedad(this.filtroNovedad);
            this.cdr.detectChanges();
          },
          error: () => {},
        })
    );
  }

  private buildAnimalMarkerIcon(outOfBounds: boolean): L.DivIcon {
    const color = outOfBounds ? '#dc2626' : '#0d8a5c';
    const ring = outOfBounds
      ? '0 0 0 6px rgba(220,38,38,0.28), 0 0 12px rgba(0,0,0,.45)'
      : '0 0 10px rgba(0,0,0,.45)';
    return L.divIcon({
      className: '',
      html: `<div style="background:${color};border:2.5px solid #fff;width:18px;height:18px;border-radius:50%;box-shadow:${ring};"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
  }

  private actualizarMarcadorEnVivo(evt: TelemetryEvent): void {
    if (evt.latitude == null || evt.longitude == null) return;
    if (!this.map) {
      this.inicializarMapa();
      return;
    }

    const pos: L.LatLngExpression = [evt.latitude, evt.longitude];
    const popupHtml = `<b>${this.animal?.caravanaVisual || this.animal?.caravanaSenasa || 'Animal'}</b><br>${evt.outOfBounds ? '¡Fuera de geocerca!' : this.loteActual?.name || 'Dentro del potrero'}`;

    if (this.animalMarker) {
      this.animalMarker.setLatLng(pos);
      this.animalMarker.setIcon(this.buildAnimalMarkerIcon(evt.outOfBounds));
      this.animalMarker.setPopupContent(popupHtml);
    } else {
      this.animalMarker = L.marker(pos, {
        icon: this.buildAnimalMarkerIcon(evt.outOfBounds),
      })
        .addTo(this.map)
        .bindPopup(popupHtml);
    }

    if (this.lotPolygonLayer) {
      const bounds = this.lotPolygonLayer.getBounds().extend(pos);
      this.map.fitBounds(bounds, { padding: [22, 22], maxZoom: 18 });
    } else {
      this.map.panTo(pos);
    }
  }

  private inicializarMapa(): void {
    const container = document.getElementById('mapa-animal-detalle');
    if (
      !container ||
      !this.animal ||
      (!this.loteActual?.polygon?.length && !this.ultimaTelemetria)
    ) {
      return;
    }
    this.destruirMapa();

    const defaultCenter: L.LatLngExpression = this.ultimaTelemetria
      ? [this.ultimaTelemetria.latitude, this.ultimaTelemetria.longitude]
      : [-29.161, -67.4983];
    this.map = L.map(container, { zoomControl: false }).setView(
      defaultCenter,
      15
    );
    L.control.zoom({ position: 'topright' }).addTo(this.map);

    L.tileLayer('https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    }).addTo(this.map);

    let markerPos: L.LatLngExpression = defaultCenter;
    if (this.loteActual?.polygon?.length) {
      this.lotPolygonLayer = L.polygon(this.loteActual.polygon, {
        color: '#ffffff',
        weight: 2,
        fillColor: '#0d8a5c',
        fillOpacity: 0.25,
      }).addTo(this.map);

      const bounds = this.lotPolygonLayer.getBounds();
      if (this.ultimaTelemetria) {
        markerPos = [
          this.ultimaTelemetria.latitude,
          this.ultimaTelemetria.longitude,
        ];
        bounds.extend(markerPos);
      } else {
        markerPos = bounds.getCenter();
      }
      this.map.fitBounds(bounds, { padding: [22, 22], maxZoom: 18 });
    }

    const outOfBounds = !!this.ultimaTelemetria?.outOfBounds;
    this.animalMarker = L.marker(markerPos, {
      icon: this.buildAnimalMarkerIcon(outOfBounds),
    })
      .addTo(this.map)
      .bindPopup(
        `<b>${this.animal.caravanaVisual || this.animal.caravanaSenasa}</b><br>${outOfBounds ? '¡Fuera de geocerca!' : this.loteActual?.name || 'Ubicación GPS'}`
      );
  }

  private destruirMapa(): void {
    if (this.map) {
      this.map.remove();
      this.map = undefined;
      this.animalMarker = undefined;
      this.lotPolygonLayer = undefined;
    }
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
