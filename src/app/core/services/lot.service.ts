import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, from, of, throwError } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { Lot, LotUpsertDto } from '../models/lot.model';
import { OfflineStorageService } from './offline-storage.service';
import { NetworkService } from './network.service';
import { SyncService } from './sync.service';

@Injectable({
  providedIn: 'root',
})
export class LotService {
  private apiUrl = environment.apiUrl + '/lots';
  private http = inject(HttpClient);
  private storage = inject(OfflineStorageService);
  private network = inject(NetworkService);
  private sync = inject(SyncService);

  getLotsByFarm(farmId: string): Observable<Lot[]> {
    if (!farmId) return of([]);
    const cacheKey = `lots_${farmId}`;

    if (!this.network.isOnlineSnapshot) {
      return from(this.getCachedLotsWithPending(farmId, cacheKey));
    }

    return this.http.get<any[]>(`${this.apiUrl}/farm/${farmId}`).pipe(
      map((lots) => (lots || []).map((lot) => this.mapLot(lot))),
      switchMap((mapped) => from(this.mergeAndCacheFarmLots(farmId, cacheKey, mapped))),
      catchError((err) =>
        from(this.storage.getCache<Lot[]>(cacheKey)).pipe(
          switchMap((cached) =>
            cached
              ? from(this.applyPendingLotOperations(cached, farmId))
              : throwError(() => err)
          )
        )
      )
    );
  }

  getAllLotsForAllFarms(farmIds: string[]): Observable<Lot[]> {
    if (!farmIds || farmIds.length === 0) return of([]);
    const requests = farmIds.map((id) =>
      this.getLotsByFarm(id).pipe(catchError(() => of([] as Lot[])))
    );
    return forkJoin(requests).pipe(
      map((results) => results.reduce((acc, curr) => acc.concat(curr), []))
    );
  }

  getUnassignedLots(): Observable<Lot[]> {
    const cacheKey = 'lots_unassigned';

    if (!this.network.isOnlineSnapshot) {
      return from(this.storage.getCache<Lot[]>(cacheKey)).pipe(
        map((cached) => cached || [])
      );
    }

    return this.http.get<any[]>(`${this.apiUrl}/unassigned`).pipe(
      map((lots) => (lots || []).map((lot) => this.mapLot(lot))),
      switchMap((mapped) =>
        from(this.storage.setCache(cacheKey, mapped)).pipe(map(() => mapped))
      ),
      catchError((err) =>
        from(this.storage.getCache<Lot[]>(cacheKey)).pipe(
          switchMap((cached) => (cached ? of(cached) : throwError(() => err)))
        )
      )
    );
  }

  getLotById(id: string, farmId?: string): Observable<Lot | null> {
    if (!id) return of(null);

    if (farmId) {
      return this.getLotsByFarm(farmId).pipe(
        switchMap((farmLots) => {
          const match = farmLots.find((l) => l.id === id);
          if (match) return of(match);
          return this.getUnassignedLots().pipe(
            map((unassigned) => unassigned.find((l) => l.id === id) || null),
            catchError(() => of(null))
          );
        })
      );
    }

    return this.getUnassignedLots().pipe(
      map((unassigned) => unassigned.find((l) => l.id === id) || null),
      catchError(() => of(null))
    );
  }

  createLot(farmId: string, lotDto: LotUpsertDto | any): Observable<Lot> {
    if (!this.network.isOnlineSnapshot) {
      return from(this.enqueueOfflineLot(farmId, lotDto));
    }

    return this.http.post<any>(`${this.apiUrl}/farm/${farmId}`, lotDto).pipe(
      map((lot) => this.mapLot(lot)),
      switchMap((mapped) =>
        from(this.upsertLotInFarmCache(farmId, mapped)).pipe(map(() => mapped))
      ),
      catchError((err) => {
        if ((err?.status ?? 0) === 0) {
          return from(this.enqueueOfflineLot(farmId, lotDto));
        }
        return throwError(() => err);
      })
    );
  }

  updateLot(id: string, lotDto: LotUpsertDto | any): Observable<Lot> {
    const farmId = lotDto?.farmId || '';
    if (!this.network.isOnlineSnapshot || id.startsWith('offline_lot_')) {
      return from(this.enqueueOfflineLotUpdate(id, farmId, lotDto));
    }

    return this.http.put<any>(`${this.apiUrl}/${id}`, lotDto).pipe(
      map((lot) => this.mapLot(lot)),
      switchMap((mapped) =>
        from(this.upsertLotInFarmCache(mapped.farmId || farmId, mapped)).pipe(
          map(() => mapped)
        )
      ),
      catchError((err) => {
        if ((err?.status ?? 0) === 0) {
          return from(this.enqueueOfflineLotUpdate(id, farmId, lotDto));
        }
        return throwError(() => err);
      })
    );
  }

  deleteLot(id: string, farmId: string, reason: string): Observable<void> {
    const cleanReason = reason?.trim() || 'Eliminado por usuario';
    if (!this.network.isOnlineSnapshot || id.startsWith('offline_lot_')) {
      return from(this.enqueueOfflineLotDelete(id, farmId, cleanReason));
    }

    const endpoint = `${this.apiUrl}/${encodeURIComponent(id)}?reason=${encodeURIComponent(cleanReason)}&farmId=${encodeURIComponent(farmId)}`;
    return this.http.delete<void>(endpoint).pipe(
      switchMap(() => from(this.markLotInactiveInCache(farmId, id, false))),
      catchError((err) => {
        if ((err?.status ?? 0) === 0) {
          return from(this.enqueueOfflineLotDelete(id, farmId, cleanReason));
        }
        return throwError(() => err);
      })
    );
  }

  private async getCachedLotsWithPending(farmId: string, cacheKey: string): Promise<Lot[]> {
    const cached = (await this.storage.getCache<Lot[]>(cacheKey)) || [];
    return this.applyPendingLotOperations(cached, farmId);
  }

  private async mergeAndCacheFarmLots(
    farmId: string,
    cacheKey: string,
    serverLots: Lot[]
  ): Promise<Lot[]> {
    const merged = await this.applyPendingLotOperations(serverLots, farmId);
    await this.storage.setCache(cacheKey, merged);
    return merged;
  }

  private async applyPendingLotOperations(baseLots: Lot[], farmId: string): Promise<Lot[]> {
    const pendingOps = this.sync.operationsSnapshot.filter(
      (op) => op.entity === 'LOT' && op.farmId === farmId && op.status !== 'FAILED'
    );
    if (pendingOps.length === 0) return baseLots;

    let result = [...baseLots];
    for (const op of pendingOps) {
      if (op.operation === 'CREATE' && op.localRefId) {
        const exists = result.some((l) => l.id === op.localRefId);
        if (!exists) {
          result = [this.buildOptimisticLot(op.localRefId, farmId, op.payload), ...result];
        }
      } else if (op.operation === 'UPDATE') {
        const targetId = this.extractLotIdFromEndpoint(op.endpoint);
        if (!targetId) continue;
        result = result.map((l) =>
          l.id === targetId ? this.buildOptimisticLot(targetId, farmId, op.payload, l) : l
        );
      } else if (op.operation === 'DELETE') {
        const targetId = this.extractLotIdFromEndpoint(op.endpoint);
        if (!targetId) continue;
        result = result.map((l) =>
          l.id === targetId ? { ...l, state: 'INACTIVE', isPendingSync: true } : l
        );
      }
    }
    return result;
  }

  private extractLotIdFromEndpoint(endpoint: string): string | null {
    const clean = endpoint.split('?')[0];
    const parts = clean.split('/').filter(Boolean);
    const lotsIdx = parts.lastIndexOf('lots');
    if (lotsIdx >= 0 && parts[lotsIdx + 1] && parts[lotsIdx + 1] !== 'farm') {
      return decodeURIComponent(parts[lotsIdx + 1]);
    }
    return null;
  }

  private buildOptimisticLot(
    id: string,
    farmId: string,
    lotDto: any,
    previous?: Lot
  ): Lot {
    const polygonCoords = lotDto?.polygonLimit?.coordinates?.[0]
      ? lotDto.polygonLimit.coordinates[0].map((c: any) => [c[1], c[0]])
      : previous?.polygon || [];

    return {
      id,
      farmId: lotDto?.farmId || farmId,
      name: lotDto?.name || previous?.name || 'Lote (Pendiente)',
      area: lotDto?.hectares ?? previous?.area ?? 0,
      hectares: lotDto?.hectares ?? previous?.hectares ?? 0,
      type: lotDto?.type || previous?.type,
      soilType: lotDto?.soilType || previous?.soilType || 'UNKNOWN',
      description: lotDto?.description ?? previous?.description,
      state: lotDto?.state || previous?.state || 'ACTIVE',
      polygon: polygonCoords,
      isPendingSync: true,
    };
  }

  private async upsertLotInFarmCache(farmId: string, lot: Lot): Promise<void> {
    if (!farmId) return;
    const cacheKey = `lots_${farmId}`;
    const current = (await this.storage.getCache<Lot[]>(cacheKey)) || [];
    const exists = current.some((item) => item.id === lot.id);
    const updated = exists
      ? current.map((item) => (item.id === lot.id ? lot : item))
      : [lot, ...current];
    await this.storage.setCache(cacheKey, updated);
  }

  private async markLotInactiveInCache(
    farmId: string,
    id: string,
    isPendingSync: boolean
  ): Promise<void> {
    if (!farmId) return;
    const cacheKey = `lots_${farmId}`;
    const current = (await this.storage.getCache<Lot[]>(cacheKey)) || [];
    const updated = current.map((item) =>
      item.id === id ? { ...item, state: 'INACTIVE', isPendingSync } : item
    );
    await this.storage.setCache(cacheKey, updated);
  }

  private async enqueueOfflineLot(farmId: string, lotDto: any): Promise<Lot> {
    const tempId = `offline_lot_${Date.now()}`;
    const optimistic = this.buildOptimisticLot(tempId, farmId, lotDto);
    await this.upsertLotInFarmCache(farmId, optimistic);

    await this.sync.enqueue({
      entity: 'LOT',
      operation: 'CREATE',
      endpoint: `/lots/farm/${encodeURIComponent(farmId)}`,
      method: 'POST',
      payload: lotDto,
      farmId,
      description: `Nuevo lote: ${optimistic.name}`,
      localRefId: tempId,
    });

    return optimistic;
  }

  private async enqueueOfflineLotUpdate(
    id: string,
    farmId: string,
    lotDto: any
  ): Promise<Lot> {
    const cacheKey = `lots_${farmId}`;
    const current = (await this.storage.getCache<Lot[]>(cacheKey)) || [];
    const existing = current.find((item) => item.id === id);
    const optimistic = this.buildOptimisticLot(id, farmId, lotDto, existing);

    if (farmId) {
      await this.upsertLotInFarmCache(farmId, optimistic);
    }

    await this.sync.enqueue({
      entity: 'LOT',
      operation: 'UPDATE',
      endpoint: `/lots/${encodeURIComponent(id)}`,
      method: 'PUT',
      payload: { ...lotDto, farmId },
      farmId,
      description: `Actualización de lote: ${optimistic.name}`,
    });

    return optimistic;
  }

  private async enqueueOfflineLotDelete(
    id: string,
    farmId: string,
    reason: string
  ): Promise<void> {
    await this.markLotInactiveInCache(farmId, id, true);

    await this.sync.enqueue({
      entity: 'LOT',
      operation: 'DELETE',
      endpoint: `/lots/${encodeURIComponent(id)}?reason=${encodeURIComponent(reason)}&farmId=${encodeURIComponent(farmId)}`,
      method: 'DELETE',
      payload: null,
      farmId,
      description: `Baja de lote (${reason})`,
    });
  }

  private mapLot(lot: any): Lot {
    return {
      id: lot.idLot || lot.id,
      farmId: lot.farmId,
      name: lot.name,
      area: lot.hectares,
      hectares: lot.hectares,
      type: lot.type,
      soilType: lot.soilType,
      description: lot.description,
      state: lot.state,
      // Map standard GeoJSON Polygon format to an array of [lat, lng] arrays for Leaflet
      polygon: lot.polygonLimit?.coordinates
        ? lot.polygonLimit.coordinates[0].map((c: any) => [c[1], c[0]])
        : [],
    };
  }
}
