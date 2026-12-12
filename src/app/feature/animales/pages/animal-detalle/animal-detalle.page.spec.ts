import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { provideIonicAngular, ToastController } from '@ionic/angular';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../../core/auth/services/auth.service';
import { AlertService } from '../../../../core/services/alert.service';
import { AnimalService } from '../../../../core/services/animal.service';
import { CollarService } from '../../../../core/services/collar.service';
import { ContextService } from '../../../../core/services/context.service';
import { LotService } from '../../../../core/services/lot.service';
import { SyncService } from '../../../../core/services/sync.service';
import { UserService } from '../../../../core/services/user.service';
import { TelemetryEvent, WebsocketService } from '../../../../core/services/websocket.service';
import { AnimalDetallePage } from './animal-detalle.page';

describe('AnimalDetallePage', () => {
  let component: AnimalDetallePage;
  let fixture: ComponentFixture<AnimalDetallePage>;
  let router: Router;
  let animalServiceMock: any;
  let telemetry$: Subject<TelemetryEvent>;
  let alertsWs$: Subject<any>;

  beforeEach(async () => {
    telemetry$ = new Subject<TelemetryEvent>();
    alertsWs$ = new Subject<any>();
    animalServiceMock = {
      getAnimalById: vi.fn().mockReturnValue(
        of({
          id: 'anim-1',
          caravanaVisual: 'AR 032 555',
          caravanaSenasa: '982000555',
          rfid: '982000555',
          cuig: 'CUIG9',
          renspaActual: '12.345',
          caravanaInterna: 'M-55',
          loteAsignado: 'Potrero Norte',
          loteId: 'lot-1',
          fincaId: 'f1',
          collarId: 'col-1',
          collarRfid: 'COL-RFID-1',
          especie: 'Bovino',
          raza: 'Hereford',
          sexo: 'Hembra',
          categoria: 'Vaca',
          pesoActual: 450,
          active: true,
        })
      ),
      getLocalHealthHistory: vi.fn().mockResolvedValue([]),
      moveAnimal: vi.fn().mockReturnValue(of(undefined)),
      registerHealthEvent: vi.fn().mockReturnValue(
        of({
          id: 'he-1',
          type: 'VACCINATION',
          typeLabel: 'Vacunación',
          date: '2026-12-10T09:00:00',
          treatment: 'Aftosa',
          numAct: 'ACT-1',
          veterinarianId: 'user-1',
          veterinarianName: 'Owner Test',
        })
      ),
      deleteAnimal: vi.fn().mockReturnValue(of(undefined)),
    };

    await TestBed.configureTestingModule({
      imports: [AnimalDetallePage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: 'anim-1' }) },
          },
        },
        { provide: AnimalService, useValue: animalServiceMock },
        {
          provide: LotService,
          useValue: {
            getLotsByFarm: vi.fn().mockReturnValue(
              of([
                { id: 'lot-1', name: 'Potrero Norte', type: 'PASTURE', state: 'ACTIVE', hectares: 10, polygon: [] },
                { id: 'lot-2', name: 'Potrero Sur', type: 'PASTURE', state: 'ACTIVE', hectares: 15, polygon: [] },
                { id: 'lot-ag', name: 'Cuartel Soja', type: 'AGRICULTURAL', state: 'ACTIVE', hectares: 20, polygon: [] },
              ])
            ),
          },
        },
        {
          provide: CollarService,
          useValue: {
            getCollarsByFarm: vi.fn().mockReturnValue(
              of([{ id: 'col-1', rfid: 'COL-RFID-1', modelo: 'GPS-Pro', bateria: 88, rawState: 'ASSIGNED' }])
            ),
            getLatestGpsPosition: vi.fn().mockReturnValue(of(null)),
          },
        },
        {
          provide: AlertService,
          useValue: {
            getAlertsByFarm: vi.fn().mockReturnValue(of([])),
            mapAlert: vi.fn((raw: any) => ({
              id: raw.id,
              fecha: new Date(),
              tipo: 'Alerta',
              prioridad: 'Crítica',
              rawRecordType: 'ALERT',
              rawPriority: 'CRITICAL',
              rawAlertType: 'SYSTEM_AUTOMATIC',
              origen: 'Sistema',
              titulo: raw.title,
              descripcion: raw.description,
              imagenes: [],
              rawImages: [],
              relatedAnimalId: raw.relatedAnimalId,
              relaciones: [],
            })),
          },
        },
        {
          provide: WebsocketService,
          useValue: {
            watchTelemetry: vi.fn().mockReturnValue(telemetry$.asObservable()),
            watchAlerts: vi.fn().mockReturnValue(alertsWs$.asObservable()),
          },
        },
        {
          provide: ContextService,
          useValue: {
            selectedFarm$: new BehaviorSubject({ id: 'f1', name: 'Finca Paolini' }).asObservable(),
            userRole$: new BehaviorSubject('OWNER').asObservable(),
          },
        },
        {
          provide: AuthService,
          useValue: { getUserId: vi.fn().mockResolvedValue('user-1') },
        },
        {
          provide: UserService,
          useValue: {
            getCurrentUser: vi.fn().mockReturnValue(of({ id: 'user-1', name: 'Owner', lastName: 'Test' })),
          },
        },
        {
          provide: SyncService,
          useValue: { syncedEntity$: new Subject() },
        },
        {
          provide: ToastController,
          useValue: {
            create: vi.fn().mockResolvedValue({ present: vi.fn().mockResolvedValue(undefined) }),
          },
        },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(AnimalDetallePage);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('loads animal detail, resolves collar details, and excludes AGRICULTURAL lots from move destinations', () => {
    expect(component.animal?.caravanaVisual).toBe('AR 032 555');
    expect(component.collarDetalle?.bateria).toBe(88);
    expect(component.lotesDestinoMovimiento.map((l) => l.id)).toEqual(['lot-2']);
  });

  it('moves animal to destination lot sending authenticated userId', async () => {
    component.abrirModalMover();
    component.moveForm.controls.destinationLotId.setValue('lot-2');
    await component.confirmarMovimiento();

    expect(animalServiceMock.moveAnimal).toHaveBeenCalledWith(
      'anim-1',
      'f1',
      'lot-2',
      'user-1',
      'Potrero Sur'
    );
  });

  it('enforces exact SENASA caravan confirmation and reason before deleting animal', async () => {
    component.abrirModalEliminar();
    component.deleteForm.setValue({ confirmCaravan: 'WRONG', reason: 'Venta' });
    component.confirmarEliminacion();
    expect(animalServiceMock.deleteAnimal).not.toHaveBeenCalled();

    component.deleteForm.setValue({ confirmCaravan: '982000555', reason: 'Venta a feria' });
    component.confirmarEliminacion();
    await fixture.whenStable();
    expect(animalServiceMock.deleteAnimal).toHaveBeenCalledWith(
      'anim-1',
      'f1',
      'Venta a feria'
    );
    expect(router.navigate).toHaveBeenCalledWith(['/animales']);
  });

  it('updates live telemetry state and prepends incoming geofence alert via WebSocket', () => {
    telemetry$.next({
      collarId: 'col-1',
      animalId: 'anim-1',
      latitude: -29.155,
      longitude: -67.485,
      timestamp: '2026-12-11T18:40:00',
      outOfBounds: true,
    });
    expect(component.ultimaTelemetria?.outOfBounds).toBe(true);

    alertsWs$.next({
      id: 'ws-alert-1',
      title: 'Animal fuera de geocerca: AR 032 555',
      description: 'El ejemplar salió del potrero',
      relatedAnimalId: 'anim-1',
    });
    expect(component.novedadesAnimal.length).toBe(1);
    expect(component.alertasActivasCount).toBe(1);
  });
});
