import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { environment } from '../../../environments/environment';
import { AnimalUpsertDto, HealthEventPayload } from '../models/animal.model';
import { OutboxOperation } from '../models/sync.model';
import { AnimalService } from './animal.service';
import { NetworkService } from './network.service';
import { OfflineStorageService } from './offline-storage.service';
import { SyncService } from './sync.service';

describe('AnimalService', () => {
  let service: AnimalService;
  let httpMock: HttpTestingController;
  let memoryCache: Map<string, any>;
  let networkMock: { isOnlineSnapshot: boolean };
  let syncMock: {
    operationsSnapshot: OutboxOperation[];
    enqueue: ReturnType<typeof vi.fn>;
  };

  const sampleDto: AnimalUpsertDto = {
    visualCaravan: 'AR 032 001',
    caravanSenasa: '982000123456789',
    livestockKey: 'CUIG01',
    numRENSPA: '12.345.0.00123/00',
    internalManagementCaravan: 'M-10',
    species: 'SWEEP',
    race: 'Corriedale',
    sex: 'FEMALE',
    category: 'CALF_FEMALE',
    birthdate: '2025-05-10T00:00:00',
    currentWeight: 42,
    assignedLotId: 'lot-pasture-1',
    assignedCollarId: 'collar-1',
    active: true,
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

    service = TestBed.inject(AnimalService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('fetches farm animals online, preserves raw backend enums (SWEEP/CALF_FEMALE), and caches result', async () => {
    const promise = firstValueFrom(service.getAnimalsByFarm('farm-1'));

    const req = httpMock.expectOne(`${environment.apiUrl}/animals/farm/farm-1`);
    expect(req.request.method).toBe('GET');
    req.flush([
      {
        idAnimal: 'anim-1',
        ...sampleDto,
        lotName: 'Potrero Norte',
        farmId: 'farm-1',
        farmName: 'Finca Paolini',
        collarName: 'RFID-COLLAR-09',
      },
    ]);

    const animals = await promise;
    expect(animals.length).toBe(1);
    expect(animals[0].id).toBe('anim-1');
    expect(animals[0].especie).toBe('Ovino');
    expect(animals[0].rawSpecies).toBe('SWEEP');
    expect(animals[0].categoria).toBe('Ternera');
    expect(animals[0].rawCategory).toBe('CALF_FEMALE');
    expect(animals[0].rfid).toBe('982000123456789');
    expect(animals[0].collarRfid).toBe('RFID-COLLAR-09');
    expect(memoryCache.get('animals_farm-1')).toBeTruthy();
  });

  it('enqueues optimistic animal creation in SyncService when offline', async () => {
    networkMock.isOnlineSnapshot = false;

    const created = await firstValueFrom(
      service.createAnimal('farm-1', sampleDto, {
        lotName: 'Potrero Norte',
        farmName: 'Finca Paolini',
      })
    );

    expect(created.id.startsWith('local_animal_')).toBe(true);
    expect(created.isPendingSync).toBe(true);
    expect(created.loteAsignado).toBe('Potrero Norte');
    expect(syncMock.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: 'ANIMAL',
        operation: 'CREATE',
        method: 'POST',
        endpoint: '/animals?farmId=farm-1',
      })
    );
  });

  it('sends destinationLotId, registeredByUserId, and farmId query params on moveAnimal', async () => {
    const promise = firstValueFrom(
      service.moveAnimal(
        'anim-1',
        'farm-1',
        'lot-dest-2',
        'user-uuid-9',
        'Potrero Sur'
      )
    );

    const req = httpMock.expectOne(
      `${environment.apiUrl}/animals/anim-1/move?destinationLotId=lot-dest-2&registeredByUserId=user-uuid-9&farmId=farm-1`
    );
    expect(req.request.method).toBe('PUT');
    req.flush(null);

    await promise;
  });

  it('registers a health event via POST /animals/{id}/health-events?farmId=... and persists local record', async () => {
    const payload: HealthEventPayload = {
      date: '2026-12-10T09:00:00',
      type: 'VACCINATION',
      treatment: 'Aftosa Bivalente',
      numAct: 'ACT-901',
      observation: 'Sin reacciones',
      veterinarianId: 'vet-1',
    };

    const promise = firstValueFrom(
      service.registerHealthEvent('anim-1', 'farm-1', payload, 'Dra. Gómez')
    );

    const req = httpMock.expectOne(
      `${environment.apiUrl}/animals/anim-1/health-events?farmId=farm-1`
    );
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(payload);
    req.flush(null);

    const record = await promise;
    expect(record.typeLabel).toBe('Vacunación');
    expect(record.veterinarianName).toBe('Dra. Gómez');
    const history = await service.getLocalHealthHistory('anim-1');
    expect(history.length).toBe(1);
  });

  it('deletes an animal logically with farmId and reason query parameters', async () => {
    const promise = firstValueFrom(
      service.deleteAnimal('anim-1', 'farm-1', 'Venta a feria')
    );

    const req = httpMock.expectOne(
      `${environment.apiUrl}/animals/anim-1?farmId=farm-1&reason=Venta%20a%20feria`
    );
    expect(req.request.method).toBe('DELETE');
    req.flush(null);

    await promise;
  });
});
