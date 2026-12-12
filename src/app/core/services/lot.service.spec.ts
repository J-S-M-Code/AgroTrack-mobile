import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { environment } from '../../../environments/environment';
import { Lot } from '../models/lot.model';
import { OutboxOperation } from '../models/sync.model';
import { LotService } from './lot.service';
import { NetworkService } from './network.service';
import { OfflineStorageService } from './offline-storage.service';
import { SyncService } from './sync.service';

describe('LotService', () => {
  let service: LotService;
  let httpMock: HttpTestingController;
  let memoryCache: Map<string, any>;
  let networkMock: { isOnlineSnapshot: boolean };
  let syncMock: {
    operationsSnapshot: OutboxOperation[];
    enqueue: ReturnType<typeof vi.fn>;
  };

  const sampleGeoJson = {
    type: 'Polygon' as const,
    coordinates: [
      [
        [-67.5, -29.16],
        [-67.49, -29.16],
        [-67.49, -29.17],
        [-67.5, -29.16],
      ],
    ],
  };

  beforeEach(() => {
    memoryCache = new Map();
    networkMock = { isOnlineSnapshot: true };
    syncMock = {
      operationsSnapshot: [],
      enqueue: vi.fn().mockResolvedValue({ id: 'op-1' }),
    };

    const storageMock = {
      getCache: vi.fn((key: string) => Promise.resolve(memoryCache.get(key) ?? null)),
      setCache: vi.fn((key: string, data: any) => {
        memoryCache.set(key, data);
        return Promise.resolve();
      }),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: OfflineStorageService, useValue: storageMock },
        { provide: NetworkService, useValue: networkMock },
        { provide: SyncService, useValue: syncMock },
      ],
    });

    service = TestBed.inject(LotService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('fetches farm lots online, maps polygon coordinates to Leaflet [lat, lng] and caches result', async () => {
    const promise = firstValueFrom(service.getLotsByFarm('farm-1'));

    const req = httpMock.expectOne(`${environment.apiUrl}/lots/farm/farm-1`);
    expect(req.request.method).toBe('GET');
    req.flush([
      {
        id: 'lot-1',
        farmId: 'farm-1',
        name: 'Potrero Norte',
        hectares: 12.5,
        soilType: 'LOAMY',
        type: 'PASTURE',
        state: 'ACTIVE',
        polygonLimit: sampleGeoJson,
      },
    ]);

    const lots = await promise;
    expect(lots.length).toBe(1);
    expect(lots[0].id).toBe('lot-1');
    expect(lots[0].polygon[0]).toEqual([-29.16, -67.5]);
    expect(memoryCache.get('lots_farm-1')?.length).toBe(1);
  });

  it('returns cached farm lots with pending offline operations when offline', async () => {
    networkMock.isOnlineSnapshot = false;
    const cachedLot: Lot = {
      id: 'lot-1',
      farmId: 'farm-1',
      name: 'Original',
      hectares: 10,
      type: 'AGRICULTURAL',
      state: 'ACTIVE',
      polygon: [[-29.16, -67.5]],
    };
    memoryCache.set('lots_farm-1', [cachedLot]);
    syncMock.operationsSnapshot = [
      {
        id: 'op-upd',
        entity: 'LOT',
        operation: 'UPDATE',
        endpoint: '/lots/lot-1',
        method: 'PUT',
        payload: { farmId: 'farm-1', name: 'Renombrado Offline', hectares: 11 },
        farmId: 'farm-1',
        description: 'Actualización',
        createdAt: new Date().toISOString(),
        retryCount: 0,
        status: 'PENDING',
      },
    ];

    const lots = await firstValueFrom(service.getLotsByFarm('farm-1'));
    expect(lots.length).toBe(1);
    expect(lots[0].name).toBe('Renombrado Offline');
    expect(lots[0].isPendingSync).toBe(true);
  });

  it('fetches unassigned lots from /lots/unassigned', async () => {
    const promise = firstValueFrom(service.getUnassignedLots());
    const req = httpMock.expectOne(`${environment.apiUrl}/lots/unassigned`);
    expect(req.request.method).toBe('GET');
    req.flush([
      {
        id: 'lot-u1',
        name: 'Lote Inactivo',
        hectares: 4,
        type: 'RESERVE',
        state: 'ACTIVE',
        polygonLimit: sampleGeoJson,
      },
    ]);

    const lots = await promise;
    expect(lots[0].id).toBe('lot-u1');
    expect(memoryCache.get('lots_unassigned')?.[0].name).toBe('Lote Inactivo');
  });

  it('queues CREATE operation with ACTIVE state and optimistic cache when offline', async () => {
    networkMock.isOnlineSnapshot = false;

    const created = await firstValueFrom(
      service.createLot('farm-1', {
        farmId: 'farm-1',
        name: 'Nuevo Cuartel',
        hectares: 8.2,
        type: 'AGRICULTURAL',
        soilType: 'CLAYEY',
        polygonLimit: sampleGeoJson,
      })
    );

    expect(created.id.startsWith('offline_lot_')).toBe(true);
    expect(created.state).toBe('ACTIVE');
    expect(created.isPendingSync).toBe(true);
    expect(syncMock.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: 'LOT',
        operation: 'CREATE',
        endpoint: '/lots/farm/farm-1',
        method: 'POST',
      })
    );
  });

  it('sends PUT /lots/{id} preserving farmId in DTO body', async () => {
    const dto = {
      farmId: 'farm-1',
      name: 'Potrero Actualizado',
      hectares: 15,
      type: 'PASTURE',
      soilType: 'SANDY',
      polygonLimit: sampleGeoJson,
    };

    const promise = firstValueFrom(service.updateLot('lot-1', dto));
    const req = httpMock.expectOne(`${environment.apiUrl}/lots/lot-1`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body.farmId).toBe('farm-1');
    req.flush({ id: 'lot-1', ...dto, state: 'ACTIVE' });

    const updated = await promise;
    expect(updated.name).toBe('Potrero Actualizado');
  });

  it('sends DELETE /lots/{id} with reason and farmId query params and marks cache INACTIVE', async () => {
    memoryCache.set('lots_farm-1', [
      { id: 'lot-1', farmId: 'farm-1', name: 'A', state: 'ACTIVE', polygon: [] },
    ]);

    const promise = firstValueFrom(
      service.deleteLot('lot-1', 'farm-1', 'Reorganización de finca')
    );

    const req = httpMock.expectOne(
      `${environment.apiUrl}/lots/lot-1?reason=Reorganizaci%C3%B3n%20de%20finca&farmId=farm-1`
    );
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });

    await promise;
    expect(memoryCache.get('lots_farm-1')?.[0].state).toBe('INACTIVE');
  });
});
