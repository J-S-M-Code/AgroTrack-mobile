import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, from, of, throwError } from 'rxjs';
import { catchError, map, switchMap, tap } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import {
  Animal,
  AnimalUpsertDto,
  HealthEventPayload,
  HealthEventRecord,
  mapCategoryToSpanish,
  mapHealthEventTypeToSpanish,
  mapSpeciesToSpanish,
  normalizeCategoryBackend,
  normalizeSpeciesBackend,
} from '../models/animal.model';
import { OfflineStorageService } from './offline-storage.service';
import { NetworkService } from './network.service';
import { SyncService } from './sync.service';

export interface AnimalUpsertMeta {
  lotName?: string;
  farmName?: string;
  collarRfid?: string;
}

@Injectable({
  providedIn: 'root',
})
export class AnimalService {
  private apiUrl = environment.apiUrl + '/animals';
  private http = inject(HttpClient);
  private storage = inject(OfflineStorageService);
  private network = inject(NetworkService);
  private sync = inject(SyncService);

  getAnimalsByFarm(farmId: string): Observable<Animal[]> {
    if (!farmId) return of([]);
    const cacheKey = `animals_${farmId}`;

    if (!this.network.isOnlineSnapshot) {
      return from(this.getCachedAnimalsWithPending(farmId, cacheKey));
    }

    return this.http.get<any[]>(`${this.apiUrl}/farm/${farmId}`).pipe(
      map((animals) => (animals || []).map((animal) => this.mapAnimal(animal))),
      switchMap((mapped) =>
        from(this.mergeAndCacheFarmAnimals(farmId, cacheKey, mapped))
      ),
      catchError((err) =>
        from(this.storage.getCache<Animal[]>(cacheKey)).pipe(
          switchMap((cached) =>
            cached
              ? from(
                  this.applyPendingAnimalOperations(
                    this.reviveDates(cached),
                    farmId
                  )
                )
              : throwError(() => err)
          )
        )
      )
    );
  }

  getUnassignedAnimals(): Observable<Animal[]> {
    const cacheKey = 'animals_unassigned';

    if (!this.network.isOnlineSnapshot) {
      return from(this.storage.getCache<Animal[]>(cacheKey)).pipe(
        map((cached) => this.reviveDates(cached || []))
      );
    }

    return this.http.get<any[]>(`${this.apiUrl}/unassigned`).pipe(
      map((animals) => (animals || []).map((animal) => this.mapAnimal(animal))),
      tap((mapped) => {
        void this.storage.setCache(cacheKey, mapped);
      }),
      catchError((err) =>
        from(this.storage.getCache<Animal[]>(cacheKey)).pipe(
          switchMap((cached) =>
            cached ? of(this.reviveDates(cached)) : throwError(() => err)
          )
        )
      )
    );
  }

  getAllAnimalsForAllFarms(farmIds: string[]): Observable<Animal[]> {
    if (!farmIds || farmIds.length === 0) return of([]);
    const requests = farmIds.map((id) =>
      this.getAnimalsByFarm(id).pipe(catchError(() => of([] as Animal[])))
    );
    return forkJoin(requests).pipe(
      map((results) => results.reduce((acc, curr) => acc.concat(curr), []))
    );
  }

  getAnimalById(id: string, farmId: string): Observable<Animal> {
    if (!id) {
      return throwError(() => new Error('ID de animal inválido'));
    }

    if (id.startsWith('local_animal_') || !this.network.isOnlineSnapshot) {
      return from(this.getCachedAnimalById(id, farmId)).pipe(
        switchMap((cached) =>
          cached
            ? of(cached)
            : throwError(() => new Error('Sin conexión ni datos en caché'))
        )
      );
    }

    const cacheKey = `animal_${id}`;
    return this.http
      .get<any>(`${this.apiUrl}/${id}?farmId=${encodeURIComponent(farmId)}`)
      .pipe(
        map((animal) => this.mapAnimal(animal)),
        switchMap((mapped) =>
          from(this.applyPendingToSingleAnimal(mapped, farmId)).pipe(
            tap((resolved) => {
              void this.storage.setCache(cacheKey, resolved);
            })
          )
        ),
        catchError((err) =>
          from(this.getCachedAnimalById(id, farmId)).pipe(
            switchMap((cached) => (cached ? of(cached) : throwError(() => err)))
          )
        )
      );
  }

  createAnimal(
    farmId: string,
    dto: AnimalUpsertDto,
    meta?: AnimalUpsertMeta
  ): Observable<Animal> {
    if (!farmId) {
      return throwError(() => new Error('Finca requerida para registrar animal'));
    }

    if (!this.network.isOnlineSnapshot) {
      return from(this.enqueueOfflineCreate(farmId, dto, meta));
    }

    return this.http
      .post<any>(
        `${this.apiUrl}?farmId=${encodeURIComponent(farmId)}`,
        dto
      )
      .pipe(
        map((created) => this.mapAnimal(created)),
        tap((mapped) => {
          void this.upsertInFarmCache(farmId, mapped);
        }),
        catchError((err) => {
          if (this.isOfflineError(err)) {
            return from(this.enqueueOfflineCreate(farmId, dto, meta));
          }
          return throwError(() => err);
        })
      );
  }

  updateAnimal(
    id: string,
    farmId: string,
    dto: AnimalUpsertDto,
    meta?: AnimalUpsertMeta
  ): Observable<Animal> {
    if (!id || !farmId) {
      return throwError(() => new Error('ID y finca requeridos para actualizar animal'));
    }

    if (!this.network.isOnlineSnapshot || id.startsWith('local_animal_')) {
      return from(this.enqueueOfflineUpdate(id, farmId, dto, meta));
    }

    return this.http
      .put<any>(
        `${this.apiUrl}/${id}?farmId=${encodeURIComponent(farmId)}`,
        dto
      )
      .pipe(
        map((updated) => this.mapAnimal(updated)),
        tap((mapped) => {
          void this.upsertInFarmCache(farmId, mapped);
        }),
        catchError((err) => {
          if (this.isOfflineError(err)) {
            return from(this.enqueueOfflineUpdate(id, farmId, dto, meta));
          }
          return throwError(() => err);
        })
      );
  }

  moveAnimal(
    id: string,
    farmId: string,
    destinationLotId: string,
    registeredByUserId: string,
    destinationLotName?: string
  ): Observable<void> {
    if (!id || !farmId || !destinationLotId || !registeredByUserId) {
      return throwError(
        () => new Error('Datos incompletos para registrar el traslado de lote')
      );
    }

    const query =
      `destinationLotId=${encodeURIComponent(destinationLotId)}` +
      `&registeredByUserId=${encodeURIComponent(registeredByUserId)}` +
      `&farmId=${encodeURIComponent(farmId)}`;

    if (!this.network.isOnlineSnapshot || id.startsWith('local_animal_')) {
      return from(
        this.enqueueOfflineMove(
          id,
          farmId,
          destinationLotId,
          registeredByUserId,
          destinationLotName
        )
      );
    }

    return this.http.put<void>(`${this.apiUrl}/${id}/move?${query}`, {}).pipe(
      switchMap(() =>
        from(
          this.applyLocalMoveToCache(
            id,
            farmId,
            destinationLotId,
            destinationLotName,
            false
          )
        )
      ),
      catchError((err) => {
        if (this.isOfflineError(err)) {
          return from(
            this.enqueueOfflineMove(
              id,
              farmId,
              destinationLotId,
              registeredByUserId,
              destinationLotName
            )
          );
        }
        return throwError(() => err);
      })
    );
  }

  registerHealthEvent(
    id: string,
    farmId: string,
    payload: HealthEventPayload,
    veterinarianName?: string
  ): Observable<HealthEventRecord> {
    if (!id || !farmId) {
      return throwError(
        () => new Error('ID de animal y finca requeridos para evento sanitario')
      );
    }

    if (!this.network.isOnlineSnapshot || id.startsWith('local_animal_')) {
      return from(
        this.enqueueOfflineHealthEvent(id, farmId, payload, veterinarianName)
      );
    }

    return this.http
      .post<void>(
        `${this.apiUrl}/${id}/health-events?farmId=${encodeURIComponent(farmId)}`,
        payload
      )
      .pipe(
        switchMap(() =>
          from(
            this.appendLocalHealthRecord(
              id,
              payload,
              veterinarianName,
              false
            )
          )
        ),
        catchError((err) => {
          if (this.isOfflineError(err)) {
            return from(
              this.enqueueOfflineHealthEvent(
                id,
                farmId,
                payload,
                veterinarianName
              )
            );
          }
          return throwError(() => err);
        })
      );
  }

  async getLocalHealthHistory(animalId: string): Promise<HealthEventRecord[]> {
    if (!animalId) return [];
    const records =
      (await this.storage.getCache<HealthEventRecord[]>(
        `animal_health_${animalId}`
      )) || [];
    const hasPendingHealth = this.sync.operationsSnapshot.some(
      (op) =>
        op.entity === 'ANIMAL' &&
        op.endpoint.includes(`/animals/${animalId}/health-events`)
    );
    if (!hasPendingHealth) {
      return records.map((r) => ({ ...r, isPendingSync: false }));
    }
    return records;
  }

  deleteAnimal(id: string, farmId: string, reason: string): Observable<void> {
    if (!id || !farmId) {
      return throwError(() => new Error('ID y finca requeridos para dar de baja'));
    }

    const cleanReason = (reason || '').trim();
    const query =
      `farmId=${encodeURIComponent(farmId)}` +
      (cleanReason ? `&reason=${encodeURIComponent(cleanReason)}` : '');

    if (!this.network.isOnlineSnapshot || id.startsWith('local_animal_')) {
      return from(this.enqueueOfflineDelete(id, farmId, cleanReason));
    }

    return this.http.delete<void>(`${this.apiUrl}/${id}?${query}`).pipe(
      switchMap(() => from(this.markInactiveInCache(id, farmId, false))),
      catchError((err) => {
        if (this.isOfflineError(err)) {
          return from(this.enqueueOfflineDelete(id, farmId, cleanReason));
        }
        return throwError(() => err);
      })
    );
  }

  private isOfflineError(err: any): boolean {
    return (
      !this.network.isOnlineSnapshot ||
      err?.status === 0 ||
      err?.name === 'TimeoutError'
    );
  }

  private buildAnimalFromDto(
    id: string,
    farmId: string,
    dto: AnimalUpsertDto,
    meta?: AnimalUpsertMeta,
    isPendingSync = false
  ): Animal {
    const rawSex = dto.sex === 'MALE' ? 'MALE' : 'FEMALE';
    const rawSpecies = normalizeSpeciesBackend(dto.species);
    const rawCategory = normalizeCategoryBackend(dto.category, rawSex);
    return {
      id,
      caravanaVisual: dto.visualCaravan || '',
      caravanaSenasa: dto.caravanSenasa || '',
      rfid: dto.caravanSenasa || '',
      cuig: dto.livestockKey || '',
      renspaActual: dto.numRENSPA || '',
      caravanaInterna: dto.internalManagementCaravan || '',
      loteAsignado:
        meta?.lotName || (dto.assignedLotId ? 'Lote asignado' : 'Sin Lote'),
      loteId: dto.assignedLotId || '',
      fincaId: farmId,
      fincaNombre: meta?.farmName || '',
      collarId: dto.assignedCollarId || '',
      collarRfid: dto.assignedCollarId ? meta?.collarRfid || 'Asignado' : '',
      especie: mapSpeciesToSpanish(rawSpecies),
      raza: dto.race || '',
      sexo: rawSex === 'MALE' ? 'Macho' : 'Hembra',
      categoria: mapCategoryToSpanish(rawCategory),
      rawSpecies,
      rawSex,
      rawCategory,
      fechaNacimiento: dto.birthdate ? new Date(dto.birthdate) : undefined,
      pesoActual: Number(dto.currentWeight) || 0,
      active: dto.active !== false,
      isPendingSync,
    };
  }

  private async enqueueOfflineCreate(
    farmId: string,
    dto: AnimalUpsertDto,
    meta?: AnimalUpsertMeta
  ): Promise<Animal> {
    const tempId = `local_animal_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    const optimistic = this.buildAnimalFromDto(
      tempId,
      farmId,
      dto,
      meta,
      true
    );

    await this.upsertInFarmCache(farmId, optimistic);
    await this.sync.enqueue({
      entity: 'ANIMAL',
      operation: 'CREATE',
      endpoint: `/animals?farmId=${encodeURIComponent(farmId)}`,
      method: 'POST',
      payload: { ...dto, __meta: meta },
      farmId,
      localRefId: tempId,
      description: `Registrar animal ${dto.visualCaravan || dto.caravanSenasa}`,
    });

    return optimistic;
  }

  private async enqueueOfflineUpdate(
    id: string,
    farmId: string,
    dto: AnimalUpsertDto,
    meta?: AnimalUpsertMeta
  ): Promise<Animal> {
    const optimistic = this.buildAnimalFromDto(id, farmId, dto, meta, true);
    await this.upsertInFarmCache(farmId, optimistic);

    await this.sync.enqueue({
      entity: 'ANIMAL',
      operation: 'UPDATE',
      endpoint: `/animals/${id}?farmId=${encodeURIComponent(farmId)}`,
      method: 'PUT',
      payload: { ...dto, __meta: meta },
      farmId,
      description: `Editar animal ${dto.visualCaravan || dto.caravanSenasa}`,
    });

    return optimistic;
  }

  private async enqueueOfflineMove(
    id: string,
    farmId: string,
    destinationLotId: string,
    registeredByUserId: string,
    destinationLotName?: string
  ): Promise<void> {
    await this.applyLocalMoveToCache(
      id,
      farmId,
      destinationLotId,
      destinationLotName,
      true
    );

    const query =
      `destinationLotId=${encodeURIComponent(destinationLotId)}` +
      `&registeredByUserId=${encodeURIComponent(registeredByUserId)}` +
      `&farmId=${encodeURIComponent(farmId)}`;

    await this.sync.enqueue({
      entity: 'ANIMAL',
      operation: 'STATUS_CHANGE',
      endpoint: `/animals/${id}/move?${query}`,
      method: 'PUT',
      payload: { destinationLotId, destinationLotName },
      farmId,
      description: `Mover animal a ${destinationLotName || 'nuevo lote'}`,
    });
  }

  private async enqueueOfflineHealthEvent(
    id: string,
    farmId: string,
    payload: HealthEventPayload,
    veterinarianName?: string
  ): Promise<HealthEventRecord> {
    const record = await this.appendLocalHealthRecord(
      id,
      payload,
      veterinarianName,
      true
    );

    await this.sync.enqueue({
      entity: 'ANIMAL',
      operation: 'CREATE',
      endpoint: `/animals/${id}/health-events?farmId=${encodeURIComponent(farmId)}`,
      method: 'POST',
      payload,
      farmId,
      description: `Evento sanitario (${record.typeLabel}): ${payload.treatment}`,
    });

    return record;
  }

  private async enqueueOfflineDelete(
    id: string,
    farmId: string,
    reason: string
  ): Promise<void> {
    await this.markInactiveInCache(id, farmId, true);

    const query =
      `farmId=${encodeURIComponent(farmId)}` +
      (reason ? `&reason=${encodeURIComponent(reason)}` : '');

    await this.sync.enqueue({
      entity: 'ANIMAL',
      operation: 'DELETE',
      endpoint: `/animals/${id}?${query}`,
      method: 'DELETE',
      payload: null,
      farmId,
      description: `Dar de baja animal (${reason || 'sin motivo'})`,
    });
  }

  private async appendLocalHealthRecord(
    animalId: string,
    payload: HealthEventPayload,
    veterinarianName?: string,
    isPendingSync = false
  ): Promise<HealthEventRecord> {
    const key = `animal_health_${animalId}`;
    const existing = (await this.storage.getCache<HealthEventRecord[]>(key)) || [];
    const record: HealthEventRecord = {
      ...payload,
      id: `he_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      typeLabel: mapHealthEventTypeToSpanish(payload.type),
      veterinarianName: veterinarianName || 'Profesional actuante',
      isPendingSync,
    };
    await this.storage.setCache(key, [record, ...existing]);
    return record;
  }

  private async upsertInFarmCache(
    farmId: string,
    animal: Animal
  ): Promise<void> {
    const cacheKey = `animals_${farmId}`;
    const current =
      (await this.storage.getCache<Animal[]>(cacheKey)) || [];
    const idx = current.findIndex((a) => a.id === animal.id);
    const next =
      idx >= 0
        ? current.map((a, i) => (i === idx ? animal : a))
        : [animal, ...current];
    await this.storage.setCache(cacheKey, next);
    await this.storage.setCache(`animal_${animal.id}`, animal);
  }

  private async applyLocalMoveToCache(
    id: string,
    farmId: string,
    destinationLotId: string,
    destinationLotName?: string,
    isPendingSync = false
  ): Promise<void> {
    const cacheKey = `animals_${farmId}`;
    const list = (await this.storage.getCache<Animal[]>(cacheKey)) || [];
    const updatedList = list.map((a) =>
      a.id === id
        ? {
            ...a,
            loteId: destinationLotId,
            loteAsignado: destinationLotName || a.loteAsignado,
            isPendingSync,
          }
        : a
    );
    await this.storage.setCache(cacheKey, updatedList);

    const single = await this.storage.getCache<Animal>(`animal_${id}`);
    if (single) {
      await this.storage.setCache(`animal_${id}`, {
        ...single,
        loteId: destinationLotId,
        loteAsignado: destinationLotName || single.loteAsignado,
        isPendingSync,
      });
    }
  }

  private async markInactiveInCache(
    id: string,
    farmId: string,
    isPendingSync = false
  ): Promise<void> {
    const cacheKey = `animals_${farmId}`;
    const list = (await this.storage.getCache<Animal[]>(cacheKey)) || [];
    const updatedList = list.map((a) =>
      a.id === id ? { ...a, active: false, isPendingSync } : a
    );
    await this.storage.setCache(cacheKey, updatedList);

    const single = await this.storage.getCache<Animal>(`animal_${id}`);
    if (single) {
      await this.storage.setCache(`animal_${id}`, {
        ...single,
        active: false,
        isPendingSync,
      });
    }
  }

  private async getCachedAnimalsWithPending(
    farmId: string,
    cacheKey: string
  ): Promise<Animal[]> {
    const cached = (await this.storage.getCache<Animal[]>(cacheKey)) || [];
    return this.applyPendingAnimalOperations(this.reviveDates(cached), farmId);
  }

  private async mergeAndCacheFarmAnimals(
    farmId: string,
    cacheKey: string,
    remote: Animal[]
  ): Promise<Animal[]> {
    const merged = await this.applyPendingAnimalOperations(remote, farmId);
    await this.storage.setCache(cacheKey, merged);
    return merged;
  }

  private async applyPendingAnimalOperations(
    animals: Animal[],
    farmId: string
  ): Promise<Animal[]> {
    const pendingOps = this.sync.operationsSnapshot.filter(
      (op) => op.entity === 'ANIMAL' && op.farmId === farmId
    );
    if (pendingOps.length === 0) return animals;

    let result = [...animals];

    for (const op of pendingOps) {
      if (
        op.operation === 'CREATE' &&
        op.localRefId &&
        !op.endpoint.includes('/health-events')
      ) {
        const exists = result.some((a) => a.id === op.localRefId);
        if (!exists && op.payload) {
          const { __meta, ...dto } = op.payload;
          result = [
            this.buildAnimalFromDto(
              op.localRefId,
              farmId,
              dto as AnimalUpsertDto,
              __meta,
              true
            ),
            ...result,
          ];
        }
      } else if (op.operation === 'UPDATE' && op.payload) {
        const targetId = this.extractAnimalIdFromEndpoint(op.endpoint);
        if (targetId) {
          const { __meta, ...dto } = op.payload;
          result = result.map((a) =>
            a.id === targetId
              ? this.buildAnimalFromDto(
                  targetId,
                  farmId,
                  dto as AnimalUpsertDto,
                  __meta,
                  true
                )
              : a
          );
        }
      } else if (op.operation === 'STATUS_CHANGE' && op.payload) {
        const targetId = this.extractAnimalIdFromEndpoint(op.endpoint);
        if (targetId) {
          result = result.map((a) =>
            a.id === targetId
              ? {
                  ...a,
                  loteId: op.payload.destinationLotId || a.loteId,
                  loteAsignado:
                    op.payload.destinationLotName || a.loteAsignado,
                  isPendingSync: true,
                }
              : a
          );
        }
      } else if (op.operation === 'DELETE') {
        const targetId = this.extractAnimalIdFromEndpoint(op.endpoint);
        if (targetId) {
          result = result.map((a) =>
            a.id === targetId ? { ...a, active: false, isPendingSync: true } : a
          );
        }
      }
    }

    return result;
  }

  private async applyPendingToSingleAnimal(
    animal: Animal,
    farmId: string
  ): Promise<Animal> {
    const merged = await this.applyPendingAnimalOperations([animal], farmId);
    return merged[0] || animal;
  }

  private extractAnimalIdFromEndpoint(endpoint: string): string | null {
    const match = endpoint.match(/\/animals\/([^/?]+)/);
    return match ? match[1] : null;
  }

  private async getCachedAnimalById(
    id: string,
    farmId: string
  ): Promise<Animal | null> {
    const direct = await this.storage.getCache<Animal>(`animal_${id}`);
    if (direct) {
      const revived = this.reviveDates([direct])[0];
      return this.applyPendingToSingleAnimal(revived, farmId);
    }

    if (farmId) {
      const list = await this.getCachedAnimalsWithPending(
        farmId,
        `animals_${farmId}`
      );
      const found = list.find((a) => a.id === id);
      if (found) return found;
    }

    const unassigned = await this.storage.getCache<Animal[]>('animals_unassigned');
    const foundUnassigned = unassigned?.find((a) => a.id === id);
    return foundUnassigned ? this.reviveDates([foundUnassigned])[0] : null;
  }

  private reviveDates(animals: Animal[]): Animal[] {
    return animals.map((a) => ({
      ...a,
      fechaNacimiento: a.fechaNacimiento ? new Date(a.fechaNacimiento) : undefined,
    }));
  }

  private mapAnimal(animal: any): Animal {
    const rawSex = animal.sex === 'MALE' ? 'MALE' : 'FEMALE';
    const rawSpecies = normalizeSpeciesBackend(animal.species || 'BOVINE');
    const rawCategory = normalizeCategoryBackend(
      animal.category || 'COW',
      rawSex
    );
    const caravanSenasa = animal.caravanSenasa || animal.rfid || '';

    return {
      id: animal.idAnimal || animal.id,
      caravanaVisual: animal.visualCaravan || '',
      caravanaSenasa: caravanSenasa,
      rfid: caravanSenasa,
      cuig: animal.livestockKey || '',
      renspaActual: animal.numRENSPA || '',
      caravanaInterna: animal.internalManagementCaravan || '',
      loteAsignado:
        animal.lotName ||
        animal.assignedLot?.name ||
        animal.farmName ||
        'Sin Lote',
      loteId:
        animal.assignedLotId || animal.lotId || animal.assignedLot?.id || '',
      fincaId:
        animal.farmId ||
        animal.assignedFarmId ||
        animal.assignedLot?.farmId ||
        '',
      fincaNombre: animal.farmName || animal.assignedLot?.farm?.name || '',
      collarId: animal.assignedCollarId || animal.collar?.idCollar || '',
      collarRfid: animal.collarName || animal.collar?.codeRFID || '',
      especie: mapSpeciesToSpanish(animal.species || ''),
      raza: animal.race || '',
      sexo: rawSex === 'MALE' ? 'Macho' : 'Hembra',
      categoria: mapCategoryToSpanish(animal.category || ''),
      rawSpecies,
      rawSex,
      rawCategory,
      fechaNacimiento: animal.birthdate
        ? new Date(animal.birthdate)
        : undefined,
      pesoActual: Number(animal.currentWeight) || 0,
      active: animal.active !== false,
    };
  }
}
