import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextService } from '../../../../core/services/context.service';
import { FarmService } from '../../../../core/services/farm.service';
import { NetworkService } from '../../../../core/services/network.service';
import { SpectralMapService } from '../../../../core/services/spectral-map.service';
import { SyncService } from '../../../../core/services/sync.service';
import { WebsocketService } from '../../../../core/services/websocket.service';
import { MapaEspectralDetallePage } from './mapa-espectral-detalle.page';

describe('MapaEspectralDetallePage', () => {
  let component: MapaEspectralDetallePage;
  let fixture: ComponentFixture<MapaEspectralDetallePage>;
  let userRole$: BehaviorSubject<string>;
  let spectralMock: {
    getMapById: ReturnType<typeof vi.fn>;
    updateMap: ReturnType<typeof vi.fn>;
    retryProcessing: ReturnType<typeof vi.fn>;
    deleteMap: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    userRole$ = new BehaviorSubject('FOREMAN');
    spectralMock = {
      getMapById: vi.fn().mockReturnValue(
        of({
          idMap: 'map-1',
          minioRawPath: '',
          flightDate: '2026-11-10T10:00:00',
          indexType: 'NDVI',
          cloudCoverPercentage: 10,
          resolutionGSD: 5,
          meanIndexValue: 0.7,
          description: 'Cuadro 1',
          mapStatus: 'ERROR',
        })
      ),
      updateMap: vi.fn().mockReturnValue(
        of({
          idMap: 'map-1',
          minioRawPath: '',
          flightDate: '2026-11-10T10:00:00',
          indexType: 'NDVI',
          cloudCoverPercentage: 15,
          description: 'Editado',
          mapStatus: 'ERROR',
        })
      ),
      retryProcessing: vi.fn().mockReturnValue(
        of({
          idMap: 'map-1',
          minioRawPath: '',
          flightDate: '2026-11-10T10:00:00',
          indexType: 'NDVI',
          mapStatus: 'PENDING',
        })
      ),
      deleteMap: vi.fn().mockReturnValue(of(void 0)),
    };

    await TestBed.configureTestingModule({
      imports: [MapaEspectralDetallePage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: () => 'map-1' } } },
        },
        { provide: SpectralMapService, useValue: spectralMock },
        {
          provide: FarmService,
          useValue: {
            getFincaById: vi.fn().mockReturnValue(of({ id: 'f1', name: 'Paolini', polygon: [] })),
          },
        },
        {
          provide: ContextService,
          useValue: {
            selectedFarm$: new BehaviorSubject({ id: 'f1', name: 'Paolini', polygon: [] }).asObservable(),
            userRole$: userRole$.asObservable(),
          },
        },
        {
          provide: WebsocketService,
          useValue: { watchMapUpdates: vi.fn().mockReturnValue(new Subject()) },
        },
        {
          provide: NetworkService,
          useValue: { isOnlineSnapshot: true },
        },
        {
          provide: SyncService,
          useValue: { syncedEntity$: new Subject() },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MapaEspectralDetallePage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('allows FOREMAN/OWNER/AGRONOMIST to manage maps while keeping APPLICATOR read-only', () => {
    expect(component.canManageMap).toBe(true);

    userRole$.next('OWNER');
    expect(component.canManageMap).toBe(true);

    userRole$.next('AGRONOMIST');
    expect(component.canManageMap).toBe(true);

    userRole$.next('APPLICATOR');
    expect(component.canManageMap).toBe(false);
  });

  it('validates reactive edit form bounds and invokes updateMap and deleteMap', () => {
    component.abrirModalEditar();
    component.editForm.controls.cloudCoverPercentage.setValue(150);
    component.guardarEdicion();
    expect(spectralMock.updateMap).not.toHaveBeenCalled();
    expect(component.editErrorMessage).toContain('0 y 100');

    component.editForm.patchValue({
      description: 'Editado',
      cloudCoverPercentage: 15,
      resolutionGSD: 4,
    });
    component.guardarEdicion();
    expect(spectralMock.updateMap).toHaveBeenCalledWith(
      'f1',
      'map-1',
      expect.objectContaining({ description: 'Editado', cloudCoverPercentage: 15 })
    );

    component.confirmarEliminacion();
    expect(spectralMock.deleteMap).toHaveBeenCalledWith('f1', 'map-1');
  });
});
