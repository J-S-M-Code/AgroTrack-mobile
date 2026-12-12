import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { environment } from '../../../environments/environment';
import {
  SpectralMap,
  resolveSpectralTilesUrl,
} from '../models/spectral-map.model';
import { OutboxOperation } from '../models/sync.model';
import { NetworkService } from './network.service';
import { OfflineStorageService } from './offline-storage.service';
import { SpectralMapService } from './spectral-map.service';
import { SyncService } from './sync.service';

describe('SpectralMapService', () => {
  let service: SpectralMapService;
  let httpMock: HttpTestingController;
  let memoryCache: Map<string, any>;
  let networkMock: { isOnlineSnapshot: boolean };
  let syncMock: {
    operationsSnapshot: OutboxOperation[];
    enqueue: ReturnType<typeof vi.fn>;
  };

  const sampleMap: SpectralMap = {
    idMap: 'map-1',
    minioRawPath: 'http://localhost:10000/devstoreaccount1/agrotrack-files/raw.tif',
    tilesBaseUrl: 'mapas-espectrales/tiles/map-1/',
    flightDate: '2026-11-10T10:00:00',
    indexType: 'NDVI',
    cloudCoverPercentage: 5,
    resolutionGSD: 4.5,
    meanIndexValue: 0.72,
    description: 'Vuelo Norte',
    mapStatus: 'READY',
  };

  beforeEach(() => {
    memoryCache = new Map();
    networkMock = { isOnlineSnapshot: true };
    syncMock = {
      operationsSnapshot: [],
      enqueue: vi.fn().mockResolvedValue({ id: 'op-1' }),
    };

    const storageMock = {
      getCache: vi.fn((key: string) =>
        Promise.resolve(memoryCache.get(key) ?? null)
      ),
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

    service = TestBed.inject(SpectralMapService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('fetches maps online and stores them in cache', async () => {
    const promise = firstValueFrom(service.getMapsByFarm('farm-1'));
    const req = httpMock.expectOne(`${environment.apiUrl}/farms/farm-1/maps`);
    expect(req.request.method).toBe('GET');
    req.flush([sampleMap]);

    const maps = await promise;
    expect(maps.length).toBe(1);
    expect(maps[0].indexType).toBe('NDVI');
    expect(memoryCache.get('spectral_maps_farm-1')?.length).toBe(1);
  });

  it('returns cached maps with pending offline updates and excludes deleted items when offline', async () => {
    networkMock.isOnlineSnapshot = false;
    memoryCache.set('spectral_maps_farm-1', [
      sampleMap,
      { ...sampleMap, idMap: 'map-2', description: 'Borrar' },
    ]);
    syncMock.operationsSnapshot = [
      {
        id: 'op-u',
        entity: 'SPECTRAL_MAP',
        operation: 'UPDATE',
        endpoint: '/farms/farm-1/maps/map-1',
        method: 'PUT',
        payload: { description: 'Vuelo Editado Offline' },
        farmId: 'farm-1',
        description: 'Update',
        createdAt: new Date().toISOString(),
        retryCount: 0,
        status: 'PENDING',
      },
      {
        id: 'op-d',
        entity: 'SPECTRAL_MAP',
        operation: 'DELETE',
        endpoint: '/farms/farm-1/maps/map-2',
        method: 'DELETE',
        payload: null,
        farmId: 'farm-1',
        description: 'Delete',
        createdAt: new Date().toISOString(),
        retryCount: 0,
        status: 'PENDING',
      },
    ];

    const maps = await firstValueFrom(service.getMapsByFarm('farm-1'));
    expect(maps.length).toBe(1);
    expect(maps[0].description).toBe('Vuelo Editado Offline');
    expect(maps[0].isPendingSync).toBe(true);
  });

  it('queues UPDATE and DELETE operations in SyncService when offline', async () => {
    networkMock.isOnlineSnapshot = false;
    memoryCache.set('spectral_maps_farm-1', [sampleMap]);

    const updated = await firstValueFrom(
      service.updateMap('farm-1', 'map-1', { description: 'Actualizada' })
    );
    expect(updated.description).toBe('Actualizada');
    expect(updated.isPendingSync).toBe(true);
    expect(syncMock.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: 'SPECTRAL_MAP',
        operation: 'UPDATE',
        method: 'PUT',
      })
    );

    await firstValueFrom(service.deleteMap('farm-1', 'map-1'));
    expect(memoryCache.get('spectral_maps_farm-1')?.length).toBe(0);
    expect(syncMock.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: 'SPECTRAL_MAP',
        operation: 'DELETE',
        method: 'DELETE',
      })
    );
  });

  it('calls POST /retry online and rejects when offline', async () => {
    const promise = firstValueFrom(service.retryProcessing('farm-1', 'map-1'));
    const req = httpMock.expectOne(
      `${environment.apiUrl}/farms/farm-1/maps/map-1/retry`
    );
    expect(req.request.method).toBe('POST');
    req.flush({ ...sampleMap, mapStatus: 'PENDING' });

    const res = await promise;
    expect(res.mapStatus).toBe('PENDING');

    networkMock.isOnlineSnapshot = false;
    await expect(
      firstValueFrom(service.retryProcessing('farm-1', 'map-1'))
    ).rejects.toThrow();
  });

  it('normalizes tile URLs cleanly across container hostnames', () => {
    const url = resolveSpectralTilesUrl(
      'http://azurite-azuretest:10000/devstoreaccount1/agrotrack-files/',
      'http://azurite-azuretest:10000/devstoreaccount1/agrotrack-files/tiles/m1'
    );
    expect(url).toBe(
      'http://localhost:10000/devstoreaccount1/agrotrack-files/tiles/m1/{z}/{x}/{y}.png'
    );
  });
});
