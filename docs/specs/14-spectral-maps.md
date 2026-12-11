# Spec 14: Módulo de Gestión y Visualización de Mapas Espectrales

**Status:** Finished  
**Date:** 2026-12-09  
**Completed Date:** 2026-12-09  
**Target Repository:** `AgroTrack Mobile`  
**Base Branch:** `develop` (`d9ba07d`, alineada con `main` en `localhost`)  
**Target Branch:** `feature/spectral-maps`  

---

## 1. Objetivo

Implementar el módulo de **Mapas Espectrales** en AgroTrack Mobile (`MapasEspectralesPage` y `MapaEspectralDetallePage`), conectando el ítem actualmente sin enlace del menú lateral (`app.component.html`), asegurando paridad con el Backend (`SpectralMapController`) y experiencia móvil fluida:

1. **Listado de Mapas por Finca (`/mapas-espectrales`):** Consulta ordenada por fecha de vuelo descendente, chips de filtro por índice (`RGB`, `NDVI`, `GNDVI`, `OSAVI`, `NDRE`, `LCI`), búsqueda por descripción, modal de filtros por índice y estado (`READY`, `PROCESSING`, `PENDING`, `ERROR`) y seguimiento en vivo vía WebSocket STOMP.
2. **Detalle y Visor Satelital (`/mapas-espectrales/:id`):** Metadatos técnicos del vuelo, barra de estado en tiempo real, botón de **Reintentar procesamiento** (en estado `ERROR`, solo online), visor Leaflet encuadrado en la finca superponiendo la capa espectral `READY`, edición de metadatos con `ReactiveFormsModule` y eliminación controlada.
3. **Alcance Móvil Definido:** La subida de archivos GeoTIFF pesados (`.tif` / `.tiff`) desde dron permanece exclusiva de la aplicación Web; la aplicación móvil se enfoca en consulta en campo, visualización espacial, actualización de metadatos, reintento y eliminación.
4. **Arquitectura Online-First + Outbox (`Spec 10`):** Lectura cacheada en `@capacitor/preferences` (`spectral_maps_${farmId}`) y encolado en `SyncService` para edición de metadatos (`UPDATE`) y eliminación (`DELETE`).

---

## 2. Contrato Backend y RBAC

Referencia verificada en Backend (`SpectralMapController.java`, `SpectralMapDto.java`, `SpectralMapType.java`, `MapStatus.java`, `CustomPermissionEvaluator.java`):

### 2.1. Modelo y Enumeraciones
- **`SpectralMapType`:** `'NDVI' | 'GNDVI' | 'OSAVI' | 'NDRE' | 'LCI' | 'RGB'`
- **`MapStatus`:** `'PENDING' | 'PROCESSING' | 'READY' | 'ERROR'`
- **`SpectralMapDto`:**
  - `idMap` (`UUID`)
  - `minioRawPath` (`string`)
  - `tilesBaseUrl` (`string`)
  - `flightDate` (`LocalDateTime` ISO)
  - `indexType` (`SpectralMapType`)
  - `cloudCoverPercentage` (`number`)
  - `resolutionGSD` (`number`)
  - `meanIndexValue` (`number`)
  - `description` (`string`)
  - `mapStatus` (`MapStatus`)

### 2.2. Endpoints (`/api/v1/farms/{farmId}/maps`)
| Operación | Método y Ruta | Autorización Backend | Soporte Offline |
| :--- | :--- | :--- | :--- |
| Listar mapas por finca | `GET /farms/{farmId}/maps` | `ANY` (`OWNER`, `FOREMAN`, `AGRONOMIST`, `APPLICATOR`) | Lectura read-through desde `spectral_maps_${farmId}` |
| Actualizar metadatos | `PUT /farms/{farmId}/maps/{mapId}` | `AGRONOMIST`, `OWNER`, `FOREMAN` | Optimista en caché + cola `SyncService` (`UPDATE`) |
| Reintentar procesamiento | `POST /farms/{farmId}/maps/{mapId}/retry` | `AGRONOMIST`, `OWNER`, `FOREMAN` | **Solo online** (desencadena job de servidor) |
| Eliminar mapa | `DELETE /farms/{farmId}/maps/{mapId}` | `AGRONOMIST`, `OWNER`, `FOREMAN` | Optimista en caché + cola `SyncService` (`DELETE`) |

> [!NOTE]
> El Backend no expone `GET /farms/{farmId}/maps/{mapId}`; al igual que en Web, la vista de detalle resuelve el mapa a partir de `getMapsByFarm(farmId)`. Para `APPLICATOR`, el módulo opera en modo **solo lectura** acorde a `SpectralMapController`.

---

## 3. Arquitectura, Modelos, Servicios y Rutas

### 3.1. Modelos
- `src/app/core/models/sync.model.ts`: Ampliar `SyncEntityType` con `'SPECTRAL_MAP'`.
- `src/app/core/models/spectral-map.model.ts`:
  - Tipar `SpectralMapType`, `MapStatus` y `SpectralMapUpdateDto` (`description?`, `cloudCoverPercentage?`, `resolutionGSD?`, `meanIndexValue?`), además de campo local opcional `isPendingSync?: boolean`.
  - Centralizar helpers de etiquetas y colores de estado/índice (`SPECTRAL_INDEX_OPTIONS`, `getMapStatusLabel`, `getMapStatusClass`, `resolveSpectralTilesUrl`).

### 3.2. Servicio (`src/app/core/services/spectral-map.service.ts`)
- Mantener compatibilidad total con `MapaPage` y `CultivoDetallePage` (`getMapsByFarm(farmId)` ahora online-first con caché `spectral_maps_${farmId}` y reconciliación de mutaciones pendientes `'SPECTRAL_MAP'` en `SyncService`).
- Agregar métodos:
  - `getMapById(farmId: string, mapId: string): Observable<SpectralMap | null>`
  - `updateMap(farmId: string, mapId: string, payload: SpectralMapUpdateDto): Observable<SpectralMap>` (online `PUT`, offline/network-error encola `SyncService` `UPDATE` con caché optimista)
  - `retryProcessing(farmId: string, mapId: string): Observable<SpectralMap>` (`POST /retry`, requiere conexión)
  - `deleteMap(farmId: string, mapId: string): Observable<void>` (online `DELETE`, offline/network-error remueve de caché optimista y encola `SyncService` `DELETE`)

### 3.3. Rutas y Navegación
- `src/app/app.routes.ts` (lazy `loadComponent` + `authGuard`):
  - `path: 'mapas-espectrales'` → `MapasEspectralesPage`
  - `path: 'mapas-espectrales/:id'` → `MapaEspectralDetallePage`
- `src/app/app.component.html`: Conectar `routerLink="/mapas-espectrales" routerDirection="root"` al ítem **Mapas Espectrales** (`layers-outline`).

### 3.4. Estructura de Archivos (`src/app/feature/mapas-espectrales/`)
```text
src/app/feature/mapas-espectrales/
├── mapas-espectrales.page.ts / .html / .scss / .spec.ts
└── pages/
    └── mapa-espectral-detalle/
        ├── mapa-espectral-detalle.page.ts / .html / .scss / .spec.ts
```

---

## 4. Diseño UI/UX Móvil (Ionic 9 Standalone + `@if`/`@for` + Light Mode)

### 4.1. Listado (`MapasEspectralesPage` — `/mapas-espectrales`)
- `ion-toolbar` con `ion-menu-button`, título *"Mapas Espectrales"*, botón de filtros con badge numérico y `ion-refresher`.
- `ion-searchbar` para filtrar por descripción del vuelo + chips horizontales de índice (`Todos`, `RGB`, `NDVI`, `GNDVI`, `OSAVI`, `NDRE`, `LCI`).
- Tarjetas `ion-card` táctiles ordenadas por fecha de vuelo descendente:
  - Badge de índice espectral (`NDVI`, `RGB`, etc.), fecha formateada, nubosidad (`%`), resolución GSD (`cm/px`), descripción, badge *"Pendiente"* si `isPendingSync` y estado (`Listo`, `Procesando`, `Pendiente`, `Error`) con `ion-progress-bar` indeterminado cuando está `PENDING` o `PROCESSING`.
- Modal inferior autoajustable (`--height: auto`, `[breakpoints]="[0, 1]"`) para filtrar combinando **Índice** y **Estado**.
- Suscripción en vivo a `WebsocketService.watchMapUpdates(farmId)`: actualiza estados al instante y refresca datos cuando un mapa pasa a `READY` o llega uno nuevo.

### 4.2. Detalle y Visor (`MapaEspectralDetallePage` — `/mapas-espectrales/:id`)
- `ion-back-button` (`defaultHref="/mapas-espectrales"`) y botón `⋮` visible solo para `OWNER`, `FOREMAN` y `AGRONOMIST`.
- **Tarjetas:**
  - **Resumen de Vuelo:** Índice, finca activa, badge de estado + barra indeterminada en `PENDING`/`PROCESSING`, y botón **Reintentar Procesamiento** en estado `ERROR` (validando conectividad antes de enviar).
  - **Metadatos Técnicos:** Fecha de vuelo, nubosidad (`%`), resolución GSD (`cm/px`), valor medio del índice y descripción.
  - **Visor Geográfico (`#mapa-espectral-detalle`):** Mapa Leaflet satelital encuadrado sobre el polígono/centroide de la finca activa; cuando `mapStatus === 'READY'`, renderiza la capa de tiles espectrales (`tms: true`, `minNativeZoom: 14`, `maxNativeZoom: 20`, `maxZoom: 22`, `bounds`) con toggle rápido para encender/apagar la capa espectral sobre la finca.
- **Menú de Opciones (`⋮`) y Modales:**
  - Bottom sheet inferior (`--height: auto`, `[breakpoints]="[0, 1]"`) con estilo unificado del proyecto: **Editar Metadatos**, **Reintentar Procesamiento** (si `ERROR`), **Eliminar Mapa** destacado en rojo y botón **Cancelar** en rojo outline.
  - **Modal Editar Metadatos (`ReactiveFormsModule`):** Campos `description`, `cloudCoverPercentage` (`0..100`), `resolutionGSD` (`> 0` opcional) y `meanIndexValue` (opcional).
  - **Modal Eliminar Mapa:** Confirmación destructiva explícita invocando `deleteMap(farmId, mapId)`.

---

## 5. Checklist de Implementación
- [x] Ampliar `SyncEntityType` en `src/app/core/models/sync.model.ts` y `src/app/core/models/spectral-map.model.ts`.
- [x] Implementar caché Online-First, `getMapById`, `updateMap`, `retryProcessing` y `deleteMap` en `src/app/core/services/spectral-map.service.ts`.
- [x] Implementar `MapasEspectralesPage` (`/mapas-espectrales`) con búsqueda, chips de índice, modal autoajustable de filtros y tiempo real STOMP.
- [x] Implementar `MapaEspectralDetallePage` (`/mapas-espectrales/:id`) con visor Leaflet, WebSocket, menú `⋮` con énfasis rojo, edición reactiva, reintento y eliminación.
- [x] Registrar rutas en `src/app/app.routes.ts` y conectar enlace **Mapas Espectrales** en `src/app/app.component.html`.
- [x] Escribir pruebas unitarias (`spectral-map.service.spec.ts`, `mapas-espectrales.page.spec.ts`, `mapa-espectral-detalle.page.spec.ts`) y validar ESLint, Vitest y build/Cap Sync.
