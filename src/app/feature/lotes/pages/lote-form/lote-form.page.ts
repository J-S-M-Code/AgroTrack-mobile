import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectorRef,
  inject,
} from '@angular/core';
import { Location } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, forkJoin, of } from 'rxjs';
import { catchError, finalize, take, takeUntil } from 'rxjs/operators';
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
  IonTextarea,
  IonTitle,
  IonToolbar,
  ToastController,
  ViewDidEnter,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  arrowUndoOutline,
  checkmarkOutline,
  createOutline,
  gridOutline,
  mapOutline,
  radioButtonOffOutline,
  refreshOutline,
  shapesOutline,
  squareOutline,
  trashOutline,
  warningOutline,
} from 'ionicons/icons';
import * as L from 'leaflet';
import '@geoman-io/leaflet-geoman-free';

import { LotService } from '../../../../core/services/lot.service';
import { FarmService } from '../../../../core/services/farm.service';
import { ContextService } from '../../../../core/services/context.service';
import { NetworkService } from '../../../../core/services/network.service';
import { Finca } from '../../../../core/models/finca.model';
import {
  LIVESTOCK_LOT_TYPES,
  Lot,
  LotMainCategory,
  LotState,
  LotType,
  LotUpsertDto,
  SOIL_TYPE_OPTIONS,
  SoilType,
  calculatePolygonHectares,
  createCirclePolygonCoords,
  getLotColorByType,
} from '../../../../core/models/lot.model';

@Component({
  selector: 'app-lote-form',
  templateUrl: './lote-form.page.html',
  styleUrls: ['./lote-form.page.scss'],
  standalone: true,
  imports: [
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
    IonTextarea,
    IonButton,
    IonIcon,
    IonSpinner,
  ],
})
export class LoteFormPage implements OnInit, ViewDidEnter, OnDestroy {
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private location = inject(Location);
  private lotService = inject(LotService);
  private farmService = inject(FarmService);
  private contextService = inject(ContextService);
  private networkService = inject(NetworkService);
  private toastCtrl = inject(ToastController);
  private cdr = inject(ChangeDetectorRef);

  private destroy$ = new Subject<void>();
  private mapTimeout: ReturnType<typeof setTimeout> | null = null;
  private map: L.Map | undefined;
  private farmPolygonLayer: L.Polygon | undefined;
  private referenceLotsGroup = new L.FeatureGroup();
  private drawnPolygon: L.Polygon | L.Circle | null = null;

  esEdicion = false;
  loteId = '';
  farmId = '';
  farmName = '';
  userRole = '';

  isLoading = true;
  guardando = false;
  mensajeError = '';

  fincaActiva: Finca | null = null;
  otrosLotes: Lot[] = [];
  originalPolygonCoords: [number, number][] = [];
  existingLotState: LotState | string = 'ACTIVE';

  drawingShape: 'Polygon' | 'Rectangle' | 'Circle' | null = null;
  puntosDibujados: L.LatLng[] = [];
  poligonoListo = false;
  esCirculoDibujado = false;

  soilOptions = SOIL_TYPE_OPTIONS;

  loteForm = this.fb.group({
    name: this.fb.nonNullable.control('', [
      Validators.required,
      Validators.minLength(2),
      Validators.pattern(/\S+/),
    ]),
    mainType: this.fb.nonNullable.control<LotMainCategory>('LIVESTOCK', [
      Validators.required,
    ]),
    type: this.fb.nonNullable.control<LotType>('PASTURE', [
      Validators.required,
    ]),
    soilType: this.fb.nonNullable.control<SoilType>('UNKNOWN', [
      Validators.required,
    ]),
    hectares: this.fb.control<number | null>({ value: null, disabled: true }),
    description: this.fb.nonNullable.control(''),
  });

  constructor() {
    addIcons({
      arrowUndoOutline,
      checkmarkOutline,
      createOutline,
      gridOutline,
      mapOutline,
      radioButtonOffOutline,
      refreshOutline,
      shapesOutline,
      squareOutline,
      trashOutline,
      warningOutline,
    });
  }

  get isAgronomist(): boolean {
    return this.userRole === 'AGRONOMIST';
  }

  get isVeterinarian(): boolean {
    return this.userRole === 'VETERINARIAN';
  }

  get showSoilSelector(): boolean {
    const t = this.loteForm.controls.type.value;
    return !['WATER_ZONE', 'HANDLING_PEN', 'FEEDING_ZONE'].includes(t);
  }

  ngOnInit(): void {
    const idParam = this.route.snapshot.paramMap.get('id');
    if (idParam) {
      this.esEdicion = true;
      this.loteId = idParam;
    }

    this.contextService.userRole$
      .pipe(takeUntil(this.destroy$))
      .subscribe((role) => {
        this.userRole = role;
        if (!this.esEdicion) {
          this.applyRoleDefaults();
        }
      });

    this.loteForm.controls.mainType.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe((cat) => {
        if (cat === 'LIVESTOCK') {
          const current = this.loteForm.controls.type.value;
          if (!LIVESTOCK_LOT_TYPES.includes(current)) {
            this.loteForm.controls.type.setValue('PASTURE');
          }
        } else {
          this.loteForm.controls.type.setValue(cat);
        }
      });

    this.contextService.selectedFarm$
      .pipe(take(1), takeUntil(this.destroy$))
      .subscribe((farm) => {
        if (!farm?.id) {
          this.isLoading = false;
          this.mensajeError =
            'Debes seleccionar una finca antes de gestionar lotes.';
          this.cdr.detectChanges();
          return;
        }
        this.fincaActiva = farm;
        this.farmId = farm.id;
        this.farmName = farm.name;
        this.cargarDatosIniciales();
      });
  }

  ionViewDidEnter(): void {
    if (!this.isLoading && this.fincaActiva) {
      this.scheduleMapInit();
    }
  }

  private applyRoleDefaults(): void {
    if (this.isAgronomist) {
      this.loteForm.patchValue({
        mainType: 'AGRICULTURAL',
        type: 'AGRICULTURAL',
      });
    } else if (this.isVeterinarian) {
      this.loteForm.patchValue({
        mainType: 'LIVESTOCK',
        type: 'PASTURE',
      });
    }
  }

  private cargarDatosIniciales(): void {
    this.isLoading = true;
    const farm$ = this.fincaActiva?.polygon?.length
      ? of(this.fincaActiva)
      : this.farmService
          .getFincaById(this.farmId)
          .pipe(catchError(() => of(this.fincaActiva)));

    forkJoin({
      farm: farm$,
      lots: this.lotService
        .getLotsByFarm(this.farmId)
        .pipe(catchError(() => of([] as Lot[]))),
      editTarget: this.esEdicion
        ? this.lotService
            .getLotById(this.loteId, this.farmId)
            .pipe(catchError(() => of(null)))
        : of(null),
    })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: ({ farm, lots, editTarget }) => {
          if (farm) {
            this.fincaActiva = farm;
            this.farmName = farm.name;
          }

          if (this.esEdicion) {
            const target =
              editTarget || lots.find((l) => l.id === this.loteId) || null;
            if (!target) {
              this.isLoading = false;
              this.mensajeError = 'No se encontró el lote a editar.';
              this.cdr.detectChanges();
              return;
            }
            if (target.farmId) {
              this.farmId = target.farmId;
            }
            this.otrosLotes = lots.filter((l) => l.id !== this.loteId);
            this.precargarLote(target);
          } else {
            this.otrosLotes = lots;
            this.applyRoleDefaults();
          }

          this.isLoading = false;
          this.cdr.detectChanges();
          this.scheduleMapInit();
        },
        error: () => {
          this.isLoading = false;
          this.mensajeError =
            'Error al cargar los datos geográficos de la finca.';
          this.cdr.detectChanges();
        },
      });
  }

  private precargarLote(lote: Lot): void {
    const lotType = (lote.type || 'PASTURE') as LotType;
    const mainType: LotMainCategory = LIVESTOCK_LOT_TYPES.includes(lotType)
      ? 'LIVESTOCK'
      : lotType === 'RESERVE'
      ? 'RESERVE'
      : 'AGRICULTURAL';

    this.existingLotState = lote.state || 'ACTIVE';
    this.loteForm.patchValue({
      name: lote.name || '',
      mainType,
      type: lotType,
      soilType: (lote.soilType || 'UNKNOWN') as SoilType,
      hectares: lote.hectares ?? lote.area ?? null,
      description: lote.description || '',
    });

    if (Array.isArray(lote.polygon) && lote.polygon.length > 0) {
      this.originalPolygonCoords = lote.polygon.map((c: any) => [
        Number(c[0]),
        Number(c[1]),
      ]);
      this.poligonoListo = true;
    }
  }

  private scheduleMapInit(): void {
    if (this.mapTimeout) clearTimeout(this.mapTimeout);
    this.mapTimeout = setTimeout(() => {
      this.initMap();
    }, 150);
  }

  private initMap(): void {
    const container = document.getElementById('mapa-lote-form');
    if (!container || !this.fincaActiva) return;

    if (!this.map) {
      const centerLat = this.fincaActiva.lat ?? -29.161;
      const centerLon = this.fincaActiva.lon ?? -67.4983;

      this.map = L.map('mapa-lote-form', {
        center: [centerLat, centerLon],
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

      this.referenceLotsGroup.addTo(this.map);

      this.map.pm.setLang('es');
      this.map.pm.addControls({
        drawMarker: false,
        drawPolyline: false,
        drawCircleMarker: false,
        drawCircle: true,
        editMode: true,
        dragMode: false,
        cutPolygon: false,
        removalMode: true,
      });
      this.map.pm.removeControls();

      this.map.on('pm:create', (e: any) => {
        const layer = e.layer as L.Polygon | L.Circle;
        this.habilitarPoligonoEditable(layer);
      });
    }

    this.dibujarReferenciaFincaYLotes();

    if (
      this.esEdicion &&
      this.originalPolygonCoords.length > 0 &&
      !this.drawnPolygon
    ) {
      const editPoly = L.polygon(this.originalPolygonCoords, {
        color: '#fbd350',
        weight: 3,
        fillColor: '#0d8a5c',
        fillOpacity: 0.45,
      }).addTo(this.map);
      this.habilitarPoligonoEditable(editPoly);
    }

    this.map.invalidateSize();
    this.centrarMinimapa();
  }

  private dibujarReferenciaFincaYLotes(): void {
    if (!this.map || !this.fincaActiva) return;

    if (this.farmPolygonLayer) {
      this.farmPolygonLayer.remove();
      this.farmPolygonLayer = undefined;
    }

    if (this.fincaActiva.polygon?.length) {
      this.farmPolygonLayer = L.polygon(
        this.fincaActiva.polygon as L.LatLngExpression[],
        {
          color: '#ffffff',
          weight: 2.5,
          dashArray: '6, 4',
          fill: false,
          interactive: false,
        }
      ).addTo(this.map);
    }

    this.referenceLotsGroup.clearLayers();
    this.otrosLotes.forEach((lote) => {
      if (lote.polygon?.length) {
        const colors = getLotColorByType(lote.type);
        const refLayer = L.polygon(lote.polygon as L.LatLngExpression[], {
          color: colors.border,
          weight: 1.5,
          fillColor: colors.fill,
          fillOpacity: 0.25,
          interactive: false,
        });
        this.referenceLotsGroup.addLayer(refLayer);
      }
    });
  }

  private centrarMinimapa(): void {
    if (!this.map) return;
    if (this.drawnPolygon) {
      const b = this.drawnPolygon.getBounds();
      if (b.isValid()) {
        this.map.fitBounds(b, { padding: [25, 25], maxZoom: 18 });
        return;
      }
    }
    if (this.farmPolygonLayer) {
      const b = this.farmPolygonLayer.getBounds();
      if (b.isValid()) {
        this.map.fitBounds(b, { padding: [20, 20], maxZoom: 17 });
      }
    }
  }

  iniciarDibujo(forma: 'Polygon' | 'Rectangle' | 'Circle'): void {
    if (!this.map || this.guardando) return;
    this.limpiarPoligonoDibujado(false);
    this.drawingShape = forma;
    this.puntosDibujados = [];

    const mapAny = this.map as any;
    mapAny.pm.disableDraw();

    this.map.off('pm:drawstart');
    this.map.on('pm:drawstart', (e: any) => {
      this.puntosDibujados = [];
      if (e.workingLayer) {
        e.workingLayer.on('pm:vertexadded', (v: any) => {
          this.puntosDibujados.push(v.latlng);
          this.cdr.detectChanges();
        });
      }
    });

    mapAny.pm.enableDraw(forma, {
      snappable: true,
      snapDistance: 15,
      allowSelfIntersection: false,
      pathOptions: {
        color: '#fbd350',
        weight: 3,
        fillColor: '#0d8a5c',
        fillOpacity: 0.45,
      },
    });
    this.cdr.detectChanges();
  }

  deshacerUltimoVertice(): void {
    if (!this.map || this.puntosDibujados.length === 0) return;
    const mapAny = this.map as any;
    try {
      mapAny.pm?.Draw?.Polygon?._removeLastVertex?.();
    } catch {
      // noop
    }
    this.puntosDibujados.pop();
    this.cdr.detectChanges();
  }

  finalizarPoligonoManual(): void {
    if (!this.map || this.puntosDibujados.length < 3) return;
    (this.map as any).pm.disableDraw();
    const poly = L.polygon(this.puntosDibujados, {
      color: '#fbd350',
      weight: 3,
      fillColor: '#0d8a5c',
      fillOpacity: 0.45,
    }).addTo(this.map);
    this.habilitarPoligonoEditable(poly);
  }

  restaurarPoligonoOriginal(): void {
    if (!this.map || !this.esEdicion || !this.originalPolygonCoords.length) {
      return;
    }
    this.limpiarPoligonoDibujado(false);
    const poly = L.polygon(this.originalPolygonCoords, {
      color: '#fbd350',
      weight: 3,
      fillColor: '#0d8a5c',
      fillOpacity: 0.45,
    }).addTo(this.map);
    this.habilitarPoligonoEditable(poly);
    this.centrarMinimapa();
  }

  limpiarPoligonoDibujado(resetHectares = true): void {
    this.drawingShape = null;
    this.puntosDibujados = [];
    this.poligonoListo = false;
    this.esCirculoDibujado = false;
    (this.map as any)?.pm?.disableDraw();

    if (this.drawnPolygon) {
      (this.drawnPolygon as any).pm?.disable();
      this.drawnPolygon.remove();
      this.drawnPolygon = null;
    }

    if (resetHectares) {
      this.loteForm.controls.hectares.setValue(null);
    }
    this.cdr.detectChanges();
  }

  private habilitarPoligonoEditable(layer: L.Polygon | L.Circle): void {
    if (this.drawnPolygon && this.drawnPolygon !== layer) {
      (this.drawnPolygon as any).pm?.disable();
      this.drawnPolygon.remove();
    }

    this.drawnPolygon = layer;
    this.drawingShape = null;
    this.puntosDibujados = [];
    this.poligonoListo = true;
    this.esCirculoDibujado = layer instanceof L.Circle;
    (this.map as any)?.pm?.disableDraw();

    (layer as any).pm.enable({
      allowSelfIntersection: false,
      snappable: true,
      snapDistance: 15,
    });

    const recalcular = () => {
      if (!this.drawnPolygon) return;
      if (this.drawnPolygon instanceof L.Circle) {
        const r = this.drawnPolygon.getRadius();
        const ha = parseFloat(((Math.PI * r * r) / 10000.0).toFixed(2));
        this.loteForm.controls.hectares.setValue(ha);
      } else {
        const latlngs: any = (this.drawnPolygon as L.Polygon).getLatLngs();
        const ring = (
          Array.isArray(latlngs[0]) ? latlngs[0] : latlngs
        ) as L.LatLng[];
        const ha = parseFloat(calculatePolygonHectares(ring).toFixed(2));
        this.loteForm.controls.hectares.setValue(ha);
      }
      this.cdr.detectChanges();
    };

    layer.on('pm:edit', recalcular);
    layer.on('pm:markerdragend', recalcular);
    layer.on('pm:vertexadded', recalcular);
    layer.on('pm:vertexremoved', recalcular);

    recalcular();
  }

  guardarLote(): void {
    this.mensajeError = '';
    if (this.loteForm.invalid) {
      this.loteForm.markAllAsTouched();
      this.mensajeError =
        'Completa correctamente el nombre y los campos obligatorios del lote.';
      return;
    }

    if (!this.drawnPolygon) {
      this.mensajeError = 'Debes trazar el perímetro del lote en el mapa.';
      return;
    }

    if (!this.farmId || this.guardando) return;

    const raw = this.loteForm.getRawValue();
    let coords: number[][] = [];
    let exactHectares = 0.01;

    if (this.drawnPolygon instanceof L.Circle) {
      const center = this.drawnPolygon.getLatLng();
      const radius = this.drawnPolygon.getRadius();
      if (!radius || radius <= 0) {
        this.mensajeError = 'El círculo debe tener un radio mayor a cero.';
        return;
      }
      exactHectares =
        parseFloat(((Math.PI * radius * radius) / 10000.0).toFixed(2)) || 0.01;
      const circlePoints = createCirclePolygonCoords(
        center.lat,
        center.lng,
        radius
      );
      coords = circlePoints.map((p) => [p.lng, p.lat]);
    } else {
      const latlngs: any = (this.drawnPolygon as L.Polygon).getLatLngs();
      const ring = (
        Array.isArray(latlngs[0]) ? latlngs[0] : latlngs
      ) as L.LatLng[];
      if (!ring || ring.length < 3) {
        this.mensajeError =
          'El polígono del lote debe tener al menos 3 vértices.';
        return;
      }
      exactHectares =
        parseFloat(calculatePolygonHectares(ring).toFixed(2)) || 0.01;
      coords = ring.map((p) => [p.lng, p.lat]);
    }

    const first = coords[0];
    const last = coords[coords.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      coords.push([first[0], first[1]]);
    }

    const payload: LotUpsertDto = {
      farmId: this.farmId,
      name: raw.name.trim(),
      type: raw.type,
      soilType: this.showSoilSelector ? raw.soilType : 'UNKNOWN',
      hectares: exactHectares,
      description: raw.description.trim(),
      state: this.esEdicion ? this.existingLotState : 'ACTIVE',
      polygonLimit: {
        type: 'Polygon',
        coordinates: [coords],
      },
    };

    const isOffline = !this.networkService.isOnlineSnapshot;
    this.guardando = true;

    const request$ = this.esEdicion
      ? this.lotService.updateLot(this.loteId, payload)
      : this.lotService.createLot(this.farmId, payload);

    request$
      .pipe(
        finalize(() => {
          this.guardando = false;
          this.cdr.detectChanges();
        }),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: async (saved) => {
          const queuedOffline = isOffline || saved?.isPendingSync;
          const toast = await this.toastCtrl.create({
            message: queuedOffline
              ? 'Lote guardado sin conexión. Se sincronizará automáticamente al recuperar señal.'
              : this.esEdicion
              ? 'Lote actualizado correctamente.'
              : 'Lote creado correctamente.',
            duration: 2800,
            color: queuedOffline ? 'warning' : 'success',
          });
          await toast.present();
          this.router.navigate(['/lotes'], { replaceUrl: true });
        },
        error: (err) => {
          this.mensajeError =
            err?.error?.error ||
            err?.error?.message ||
            'No se pudo guardar el lote. Verifica que el perímetro esté dentro de la finca y no se superponga con otros lotes.';
          this.cdr.detectChanges();
        },
      });
  }

  cancelar(): void {
    if (window.history.length > 1) {
      this.location.back();
    } else {
      this.router.navigate(['/lotes']);
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.mapTimeout) clearTimeout(this.mapTimeout);
    if (this.drawnPolygon) {
      (this.drawnPolygon as any).pm?.disable();
      this.drawnPolygon = null;
    }
    this.referenceLotsGroup.clearLayers();
    if (this.map) {
      this.map.off();
      this.map.remove();
      this.map = undefined;
    }
  }
}
