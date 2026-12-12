import { Injectable, inject } from '@angular/core';
import { HttpBackend, HttpClient } from '@angular/common/http';
import { Observable, from, of } from 'rxjs';
import { catchError, map, tap, timeout } from 'rxjs/operators';
import { ClimaFinca } from '../models/finca.model';
import { NetworkService } from './network.service';
import { OfflineStorageService } from './offline-storage.service';

@Injectable({
  providedIn: 'root',
})
export class ClimaService {
  private readonly apiUrl = 'https://api.open-meteo.com/v1/forecast';
  private http = new HttpClient(inject(HttpBackend));
  private storage = inject(OfflineStorageService);
  private network = inject(NetworkService);

  obtenerClimaFinca(
    farmId: string,
    lat: number,
    lon: number
  ): Observable<ClimaFinca | null> {
    const cacheKey = `weather_${farmId}`;

    if (!this.network.isOnlineSnapshot) {
      return from(this.storage.getCache<ClimaFinca>(cacheKey));
    }

    const url =
      `${this.apiUrl}?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,is_day&timezone=auto`;

    return this.http.get<any>(url).pipe(
      timeout(6000),
      map((res) => {
        const current = res?.current;
        if (!current) return null;
        const clima: ClimaFinca = {
          temperatura: Math.round(Number(current.temperature_2m ?? 0)),
          condicion: this.obtenerDescripcion(Number(current.weather_code ?? 0)),
          iconoUrl: this.obtenerIcono(
            Number(current.weather_code ?? 0),
            Number(current.is_day ?? 1)
          ),
          viento: Math.round(Number(current.wind_speed_10m ?? 0)),
          humedad: Math.round(Number(current.relative_humidity_2m ?? 0)),
        };
        return clima;
      }),
      tap((clima) => {
        if (clima) {
          void this.storage.setCache(cacheKey, clima);
        }
      }),
      catchError(() => from(this.storage.getCache<ClimaFinca>(cacheKey)))
    );
  }

  private obtenerDescripcion(codigo: number): string {
    if (codigo === 0) return 'Despejado';
    if (codigo >= 1 && codigo <= 3) return 'Parcialmente nublado';
    if (codigo >= 45 && codigo <= 48) return 'Niebla';
    if (codigo >= 51 && codigo <= 55) return 'Llovizna';
    if (codigo >= 61 && codigo <= 65) return 'Lluvia';
    if (codigo >= 71 && codigo <= 77) return 'Nieve';
    if (codigo >= 80 && codigo <= 82) return 'Chubascos';
    if (codigo >= 95) return 'Tormenta eléctrica';
    return 'Nublado';
  }

  private obtenerIcono(codigo: number, isDay: number): string {
    const sufijo = isDay === 1 ? 'd' : 'n';
    let iconCode = '01';
    if (codigo >= 1 && codigo <= 3) iconCode = '02';
    if (codigo >= 45 && codigo <= 48) iconCode = '50';
    if (codigo >= 51 && codigo <= 65) iconCode = '10';
    if (codigo >= 71 && codigo <= 77) iconCode = '13';
    if (codigo >= 80 && codigo <= 82) iconCode = '09';
    if (codigo >= 95) iconCode = '11';
    return `https://openweathermap.org/img/wn/${iconCode}${sufijo}@2x.png`;
  }
}
