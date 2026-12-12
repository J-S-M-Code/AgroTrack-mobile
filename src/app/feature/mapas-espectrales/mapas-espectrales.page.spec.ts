import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextService } from '../../core/services/context.service';
import { SpectralMapService } from '../../core/services/spectral-map.service';
import { SyncService } from '../../core/services/sync.service';
import {
  MapStatusUpdate,
  WebsocketService,
} from '../../core/services/websocket.service';
import { SpectralMap } from '../../core/models/spectral-map.model';
import { MapasEspectralesPage } from './mapas-espectrales.page';

describe('MapasEspectralesPage', () => {
  let component: MapasEspectralesPage;
  let fixture: ComponentFixture<MapasEspectralesPage>;
  let router: Router;
  let wsSubject: Subject<MapStatusUpdate>;

  const mapsMock: SpectralMap[] = [
    {
      idMap: 'm1',
      minioRawPath: '',
      flightDate: '2026-10-10T10:00:00',
      indexType: 'NDVI',
      description: 'Sector Sur',
      mapStatus: 'READY',
    },
    {
      idMap: 'm2',
      minioRawPath: '',
      flightDate: '2026-11-15T11:00:00',
      indexType: 'RGB',
      description: 'Cuartel Norte',
      mapStatus: 'PROCESSING',
    },
  ];

  beforeEach(async () => {
    wsSubject = new Subject<MapStatusUpdate>();

    await TestBed.configureTestingModule({
      imports: [MapasEspectralesPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: SpectralMapService,
          useValue: {
            getMapsByFarm: vi.fn().mockReturnValue(of(mapsMock)),
          },
        },
        {
          provide: ContextService,
          useValue: {
            selectedFarm$: new BehaviorSubject({
              id: 'f1',
              name: 'Paolini',
            }).asObservable(),
            userRole$: new BehaviorSubject('OWNER').asObservable(),
          },
        },
        {
          provide: WebsocketService,
          useValue: {
            watchMapUpdates: vi.fn().mockReturnValue(wsSubject.asObservable()),
          },
        },
        {
          provide: SyncService,
          useValue: { syncedEntity$: new Subject() },
        },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(MapasEspectralesPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('sorts spectral maps descending by flight date and filters by index or description', () => {
    expect(component).toBeTruthy();
    expect(component.filteredMapas[0].idMap).toBe('m2');

    component.seleccionarIndiceChip('NDVI');
    expect(component.filteredMapas.length).toBe(1);
    expect(component.filteredMapas[0].idMap).toBe('m1');

    component.seleccionarIndiceChip('');
    component.onSearchInput({ detail: { value: 'norte' } });
    expect(component.filteredMapas.length).toBe(1);
    expect(component.filteredMapas[0].idMap).toBe('m2');
  });

  it('updates map status from WebSocket and navigates to detail view', () => {
    wsSubject.next({ mapId: 'm2', status: 'ERROR' });
    const updated = component.mapas.find((m) => m.idMap === 'm2');
    expect(updated?.mapStatus).toBe('ERROR');

    component.verDetalle(component.filteredMapas[0]);
    expect(router.navigate).toHaveBeenCalledWith(['/mapas-espectrales', 'm2']);
  });
});
