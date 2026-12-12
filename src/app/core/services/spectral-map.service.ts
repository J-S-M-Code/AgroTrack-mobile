import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, from, of, throwError } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import {
  SpectralMap,
  SpectralMapUpdateDto,
} from '../models/spectral-map.model';
import { OfflineStorageService } from './offline-storage.service';
import { NetworkService } from './network.service';
import { SyncService } from './sync.service';

@Injectable({
  providedIn: 'root',
})
export class SpectralMapService {
  private baseUrl = environment.apiUrl + '/farms';
  private http = inject(HttpClient);
  private storage = inject(OfflineStorageService);
  private network = inject(NetworkService);
  private sync = inject(SyncService);

  getMapsByFarm(farmId: string): Observable<SpectralMap[]> {
    if (!farmId) return of([]);
    const cacheKey = `spectral_maps_${farmId}`;

    if (!this.network.isOnlineSnapshot) {
      return from(this.getCachedMapsWithPending(farmId, cacheKey));
    }

    return this.http.get<SpectralMap[]>(`${this.baseUrl}/${farmId}/maps`).pipe(
      switchMap((maps) =>
        from(this.mergeAndCacheFarmMaps(farmId, cacheKey, maps || []))
      ),
      catchError(() =>
        from(this.getCachedMapsWithPending(farmId, cacheKey)).pipe(
          catchError(() => of([] as SpectralMap[]))
        )
      )
    );
  }

  getMapById(farmId: string, mapId: string): Observable<SpectralMap | null> {
    if (!farmId || !mapId) return of(null);
    return this.getMapsByFarm(farmId).pipe(
      map((maps) => maps.find((m) => m.idMap === mapId) || null)
    );
  }

  updateMap(
    farmId: string,
    mapId: string,
    payload: SpectralMapUpdateDto
  ): Observable<SpectralMap> {
    if (!this.network.isOnlineSnapshot) {
      return from(this.enqueueOfflineUpdate(farmId, mapId, payload));
    }

    return this.http
      .put<SpectralMap>(`${this.baseUrl}/${farmId}/maps/${mapId}`, payload)
      .pipe(
        switchMap((updated) =>
          from(this.upsertMapInCache(farmId, updated)).pipe(map(() => updated))
        ),
        catchError((err) => {
          if ((err?.status ?? 0) === 0) {
            return from(this.enqueueOfflineUpdate(farmId, mapId, payload));
          }
          return throwError(() => err);
        })
      );
  }

  retryProcessing(farmId: string, mapId: string): Observable<SpectralMap> {
    if (!this.network.isOnlineSnapshot) {
      return throwError(
        () =>
          new Error(
            'Necesitas conexión a internet para reintentar el procesamiento en el servidor.'
          )
      );
    }

    return this.http
      .post<SpectralMap>(`${this.baseUrl}/${farmId}/maps/${mapId}/retry`, {})
      .pipe(
        switchMap((updated) =>
          from(this.upsertMapInCache(farmId, updated)).pipe(map(() => updated))
        )
      );
  }

  deleteMap(farmId: string, mapId: string): Observable<void> {
    if (!this.network.isOnlineSnapshot) {
      return from(this.enqueueOfflineDelete(farmId, mapId));
    }

    return this.http
      .delete<void>(`${this.baseUrl}/${farmId}/maps/${mapId}`)
      .pipe(
        switchMap(() => from(this.removeMapFromCache(farmId, mapId))),
        catchError((err) => {
          if ((err?.status ?? 0) === 0) {
            return from(this.enqueueOfflineDelete(farmId, mapId));
          }
          return throwError(() => err);
        })
      );
  }

  private async getCachedMapsWithPending(
    farmId: string,
    cacheKey: string
  ): Promise<SpectralMap[]> {
    const cached = (await this.storage.getCache<SpectralMap[]>(cacheKey)) || [];
    return this.applyPendingOperations(cached, farmId);
  }

  private async mergeAndCacheFarmMaps(
    farmId: string,
    cacheKey: string,
    serverMaps: SpectralMap[]
  ): Promise<SpectralMap[]> {
    const merged = await this.applyPendingOperations(serverMaps, farmId);
    await this.storage.setCache(cacheKey, merged);
    return merged;
  }

  private async applyPendingOperations(
    baseMaps: SpectralMap[],
    farmId: string
  ): Promise<SpectralMap[]> {
    const pendingOps = this.sync.operationsSnapshot.filter(
      (op) =>
        op.entity === 'SPECTRAL_MAP' &&
        op.farmId === farmId &&
        op.status !== 'FAILED'
    );
    if (pendingOps.length === 0) return baseMaps;

    let result = [...baseMaps];
    for (const op of pendingOps) {
      const targetId = this.extractMapIdFromEndpoint(op.endpoint);
      if (!targetId) continue;

      if (op.operation === 'UPDATE') {
        result = result.map((m) =>
          m.idMap === targetId
            ? {
                ...m,
                description: op.payload?.description ?? m.description,
                cloudCoverPercentage:
                  op.payload?.cloudCoverPercentage ?? m.cloudCoverPercentage,
                resolutionGSD: op.payload?.resolutionGSD ?? m.resolutionGSD,
                meanIndexValue: op.payload?.meanIndexValue ?? m.meanIndexValue,
                isPendingSync: true,
              }
            : m
        );
      } else if (op.operation === 'DELETE') {
        result = result.filter((m) => m.idMap !== targetId);
      }
    }
    return result;
  }

  private extractMapIdFromEndpoint(endpoint: string): string | null {
    const clean = endpoint.split('?')[0];
    const parts = clean.split('/').filter(Boolean);
    const mapsIdx = parts.lastIndexOf('maps');
    if (mapsIdx >= 0 && parts[mapsIdx + 1]) {
      return decodeURIComponent(parts[mapsIdx + 1]);
    }
    return null;
  }

  private async upsertMapInCache(
    farmId: string,
    item: SpectralMap
  ): Promise<void> {
    if (!farmId || !item.idMap) return;
    const cacheKey = `spectral_maps_${farmId}`;
    const current = (await this.storage.getCache<SpectralMap[]>(cacheKey)) || [];
    const exists = current.some((m) => m.idMap === item.idMap);
    const updated = exists
      ? current.map((m) => (m.idMap === item.idMap ? item : m))
      : [item, ...current];
    await this.storage.setCache(cacheKey, updated);
  }

  private async removeMapFromCache(
    farmId: string,
    mapId: string
  ): Promise<void> {
    if (!farmId) return;
    const cacheKey = `spectral_maps_${farmId}`;
    const current = (await this.storage.getCache<SpectralMap[]>(cacheKey)) || [];
    await this.storage.setCache(
      cacheKey,
      current.filter((m) => m.idMap !== mapId)
    );
  }

  private async enqueueOfflineUpdate(
    farmId: string,
    mapId: string,
    payload: SpectralMapUpdateDto
  ): Promise<SpectralMap> {
    const cacheKey = `spectral_maps_${farmId}`;
    const current = (await this.storage.getCache<SpectralMap[]>(cacheKey)) || [];
    const existing = current.find((m) => m.idMap === mapId);
    const optimistic: SpectralMap = {
      ...(existing || {
        idMap: mapId,
        minioRawPath: '',
        flightDate: new Date().toISOString(),
        indexType: 'NDVI',
      }),
      description: payload.description ?? existing?.description,
      cloudCoverPercentage:
        payload.cloudCoverPercentage ?? existing?.cloudCoverPercentage,
      resolutionGSD: payload.resolutionGSD ?? existing?.resolutionGSD,
      meanIndexValue: payload.meanIndexValue ?? existing?.meanIndexValue,
      isPendingSync: true,
    };

    await this.upsertMapInCache(farmId, optimistic);
    await this.sync.enqueue({
      entity: 'SPECTRAL_MAP',
      operation: 'UPDATE',
      endpoint: `/farms/${encodeURIComponent(farmId)}/maps/${encodeURIComponent(mapId)}`,
      method: 'PUT',
      payload,
      farmId,
      description: `Actualización de mapa ${optimistic.indexType}`,
    });

    return optimistic;
  }

  private async enqueueOfflineDelete(
    farmId: string,
    mapId: string
  ): Promise<void> {
    const cacheKey = `spectral_maps_${farmId}`;
    const current = (await this.storage.getCache<SpectralMap[]>(cacheKey)) || [];
    const target = current.find((m) => m.idMap === mapId);

    await this.removeMapFromCache(farmId, mapId);
    await this.sync.enqueue({
      entity: 'SPECTRAL_MAP',
      operation: 'DELETE',
      endpoint: `/farms/${encodeURIComponent(farmId)}/maps/${encodeURIComponent(mapId)}`,
      method: 'DELETE',
      payload: null,
      farmId,
      description: `Eliminación de mapa ${target?.indexType || mapId}`,
    });
  }
}
