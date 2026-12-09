# Spec 13: Módulo de Gestión de Lotes y Acceso "Ver Detalles Completos" desde Mapa

**Status:** Finished  
**Date:** 2026-12-08  
**Completed Date:** 2026-12-09  
**Target Repository:** `AgroTrack Mobile`  
**Base Branch:** `develop` (`d9ba07d`, alineada con `main` en `localhost`)  
**Target Branch:** `feature/lots-management`  
**Nota de Numeración:** `Spec 11` pertenece a la rama separada `feature/cloudflare-tunnel` / `origin/version-0.2` (entorno HTTPS productivo); `Spec 12` fue integrada en `origin/main` (`7cc7c2f`), por lo que la presente especificación continúa la secuencia oficial sobre `develop`.

---

## 1. Objetivo

Implementar el módulo completo de **Gestión de Lotes** en AgroTrack Mobile con paridad funcional respecto al Backend (`LotController` / `LotService`) y al frontend Web (`LotesListaComponent`, `LotesDetalleComponent`, `LoteFormComponent`), optimizado para dispositivos móviles con Ionic Standalone Components, estrategia **Online-First + Outbox (`SyncService`)** y habilitando finalmente el flujo roto desde el mapa principal:

1. **Conectar el ítem "Lotes"** en el menú lateral contextual (`app.component.html`) hacia `/lotes`.
2. **Conectar el botón "Ver Detalles Completos"** en el Bottom Sheet de detalle de lote en `mapa.page.html` hacia `/lotes/:id`.
3. **Listado de Lotes (`/lotes`):** Visualización por finca activa y lotes huérfanos (`Sin Finca`), búsqueda reactiva, filtros por categoría/subtipo/estado, pull-to-refresh y resumen de asignación productiva (cultivo o cantidad de animales).
4. **Detalle Completo del Lote (`/lotes/:id`):** Ficha técnica completa, asignaciones productivas (acceso directo a Cultivo y resumen de Animales), visor Leaflet con capas espectrales `READY` (`SpectralMapService`) y acciones RBAC (Edición y Baja Lógica controlada).
5. **Formulario Dedicado de Alta y Edición (`/lotes/nuevo` y `/lotes/editar/:id`):** Implementado con `ReactiveFormsModule` y minimapa Leaflet + `@geoman-io/leaflet-geoman-free`, manteniendo intacto el trazado rápido existente en `/mapa`.

---

## 2. Contrato Backend y Reglas de Negocio

Referencia verificada en Backend (`LotController.java`, `LotService.java`, `LotDto.java`, `CustomPermissionEvaluator.java`):

### 2.1. DTO y Enumeraciones
- **`LotDto`:**
  - `id` (`UUID`, serializado desde `idLot` con `@JsonProperty("id")`)
  - `farmId` (`UUID`)
  - `name` (`String`)
  - `hectares` (`double`)
  - `soilType` (`SoilType`): `'SANDY' | 'CLAYEY' | 'SILTY' | 'LOAMY' | 'SANDY_LOAM' | 'CLAY_LOAM' | 'UNKNOWN'`
  - `type` (`LotType`): `'PASTURE' | 'WATER_ZONE' | 'HANDLING_PEN' | 'FEEDING_ZONE' | 'AGRICULTURAL' | 'RESERVE'`
  - `description` (`String`)
  - `polygonLimit`: GeoJSON `{ type: 'Polygon', coordinates: [[[lng, lat], ...]] }` (anillo cerrado: primer punto === último punto)
  - `state` (`LotState`): `'ACTIVE' | 'INACTIVE'`

### 2.2. Endpoints Consumidos (`/api/v1/lots`)
| Operación | Método y Ruta | Autorización (`@PreAuthorize` + `CustomPermissionEvaluator`) | Observaciones clave |
| :--- | :--- | :--- | :--- |
| Lotes de la finca | `GET /lots/farm/{farmId}` | `ANY` | Fuente principal del módulo |
| Lotes sin finca | `GET /lots/unassigned` | `ANY` | Alimenta segmento *Sin Finca* |
| Crear lote | `POST /lots/farm/{farmId}` | `OWNER`, `FOREMAN`, `AGRONOMIST` (`AGRICULTURAL`/`RESERVE`), `VETERINARIAN` (`PASTURE`/`WATER_ZONE`/`HANDLING_PEN`/`FEEDING_ZONE`) | Valida superposición y contención dentro de la finca |
| Editar lote | `PUT /lots/{id}` | Mismos roles según `LotType` | **Obligatorio** incluir `farmId` en el cuerpo (`#lotDto.farmId`) |
| Eliminar lote (baja lógica) | `DELETE /lots/{id}?reason=...&farmId=...` | **`OWNER` únicamente** | Cambia estado a `INACTIVE`; **obligatorio** enviar `farmId` y `reason` |

> El Backend **no expone** `GET /api/v1/lots/{id}`. Igual que en Web, la vista `/lotes/:id` debe resolver el lote a partir de `getLotsByFarm(farmId)` / `getUnassignedLots()` (y sus cachés locales en `OfflineStorageService`).

### 2.3. Validaciones Geoespaciales del Servidor (`LotService.java`)
- El polígono del lote no puede superponerse con otros lotes existentes (`existsOverlappingLot`).
- El polígono debe permanecer contenido dentro del perímetro de la finca (con tolerancia de `0.00005` grados ≈ 5 m).
- Las excepciones `BusinessRuleViolationsException` devueltas por el Backend deben mostrarse claramente en `LoteFormPage` y preservarse en `SyncItemStatus: 'FAILED'` si ocurren durante sincronización diferida.

---

## 3. Arquitectura, Modelos, Rutas y Servicios (Angular 22 Standalone)

### 3.1. Modelos (`src/app/core/models/lot.model.ts`)
- Definir tipos estrictos alineados 1:1 con Java:
  - `LotType = 'PASTURE' | 'WATER_ZONE' | 'HANDLING_PEN' | 'FEEDING_ZONE' | 'AGRICULTURAL' | 'RESERVE'`
  - `SoilType = 'SANDY' | 'CLAYEY' | 'SILTY' | 'LOAMY' | 'SANDY_LOAM' | 'CLAY_LOAM' | 'UNKNOWN'`
  - `LotState = 'ACTIVE' | 'INACTIVE'`
- Extender interfaz `Lot`:
  - `id: string`, `farmId?: string`, `name: string`, `hectares: number`, `area?: number`, `type: LotType | string`, `soilType?: SoilType | string`, `description?: string`, `state?: LotState | string`, `polygon: [number, number][]`, `isPendingSync?: boolean`.
- Centralizar catálogos de etiquetas en español y colores por `LotType` / `SoilType` (corrigiendo discrepancias históricas de la Web con `SoilType`).

### 3.2. Servicio (`src/app/core/services/lot.service.ts`)
Refactorizar/ampliar con `inject()` y soporte **Online-First + Outbox (`Spec 10`)** preservando compatibilidad con `MapaPage` y `CultivoDetallePage`:
- **Lectura Read-Through (`OfflineStorageService`):**
  - Claves en `@capacitor/preferences`: `lots_farm_${farmId}` y `lots_unassigned`.
  - `getLotsByFarm(farmId)`: consulta red cuando `networkService.isOnlineSnapshot` es `true`, guarda en caché y fusiona mutaciones pendientes en `SyncService` para `entity === 'LOT'`. Ante error de red (`status === 0`) o modo offline, retorna la caché local inmediata.
  - `getUnassignedLots()`: patrón read-through equivalente con `lots_unassigned`.
  - `getLotById(id, farmId?)`: busca en finca activa / caché local / sin finca (incluyendo IDs temporales `local_lot_*`).
- **Escritura Optimista + Cola Outbox (`SyncService`, `entity: 'LOT'`):**
  - `createLot(farmId, payload)`:
    - Online → `POST /lots/farm/${farmId}` y refresca/actualiza `lots_farm_${farmId}`.
    - Offline / error de red → genera `id` temporal `local_lot_${uuid}`, marca `isPendingSync: true`, actualiza `lots_farm_${farmId}` y encola en `SyncService` (`operation: 'CREATE'`).
  - `updateLot(id, payload)`:
    - Online → `PUT /lots/${id}` (garantizando `farmId` en `payload`) y actualiza caché.
    - Offline / error de red → actualiza objeto optimista en `lots_farm_${farmId}` con `isPendingSync: true` y encola `operation: 'UPDATE'` (si es un `local_lot_*` aún no subido, actualiza/coalesce el payload pendiente o informa orden FIFO en `SyncService`).
  - `deleteLot(id, farmId, reason)`:
    - Online → `DELETE /lots/${id}?reason=${encodeURIComponent(reason)}&farmId=${encodeURIComponent(farmId)}` y actualiza caché.
    - Offline / error de red → remueve o marca inactivo en caché local y encola `operation: 'DELETE'`.
- **`SyncService` (`src/app/core/services/sync.service.ts`):**
  - Verificar soporte completo para `entity: 'LOT'` en `CREATE`, `UPDATE` y `DELETE` durante `processQueue()`.
  - En errores HTTP `400`/`422` al sincronizar geometría (superposición o fuera de finca), marcar el ítem en estado `'FAILED'` con el mensaje exacto del servidor en `lastError` para resolución desde el modal de cola.

### 3.3. Rutas y Enlaces (`src/app/app.routes.ts`, `app.component.html`, `mapa.page`)
- **`src/app/app.routes.ts`** (protegidas con `authGuard`, orden estricto antes de `:id`):
  1. `{ path: 'lotes', loadComponent: () => import('./feature/lotes/lotes.page').then(m => m.LotesPage), canActivate: [authGuard] }`
  2. `{ path: 'lotes/nuevo', loadComponent: () => import('./feature/lotes/pages/lote-form/lote-form.page').then(m => m.LoteFormPage), canActivate: [authGuard] }`
  3. `{ path: 'lotes/editar/:id', loadComponent: () => import('./feature/lotes/pages/lote-form/lote-form.page').then(m => m.LoteFormPage), canActivate: [authGuard] }`
  4. `{ path: 'lotes/:id', loadComponent: () => import('./feature/lotes/pages/lote-detalle/lote-detalle.page').then(m => m.LoteDetallePage), canActivate: [authGuard] }`
- **`src/app/app.component.html`:**
  - Agregar `routerLink="/lotes" routerDirection="root"` al ítem `<ion-item button>` de **Lotes** (visible cuando `userRole !== 'WORKER' && userRole !== 'APPLICATOR'`).
- **`src/app/feature/mapa/mapa.page.html` y `mapa.page.ts`:**
  - Conectar el botón **"Ver Detalles Completos"** del Bottom Sheet de detalle de lote a `(click)="verDetallesCompletosLote()"`: cerrar/descartar limpiamente el `ion-modal` (`await` dismiss antes de navegar para evitar overlays residuales) y navegar a `['/lotes', selectedLote.id]`.

### 3.4. Estructura de Archivos del Módulo (`src/app/feature/lotes/`)
```text
src/app/feature/lotes/
├── lotes.page.ts / .html / .scss
├── lotes.page.spec.ts
└── pages/
    ├── lote-detalle/
    │   ├── lote-detalle.page.ts / .html / .scss
    └── lote-form/
        ├── lote-form.page.ts / .html / .scss
        └── lote-form.page.spec.ts
```

---

## 4. Diseño UI/UX Móvil (Ionic 9 + Light Mode + `@if` / `@for`)

### 4.1. Listado de Lotes (`LotesPage` — `/lotes`)
1. **Header & Controles:**
   - `ion-toolbar` con `ion-menu-button`, título *Gestión de Lotes* y botón de filtros avanzados con `ion-badge` cuando hay filtros activos.
   - `ion-searchbar` con debounce para búsqueda por nombre del lote.
   - `ion-segment` con 3 modos: **Todos**, **Activos** (de la finca en contexto) y **Sin Finca**.
2. **Lista & Refresh:**
   - `ion-refresher` para recarga manual desde servidor.
   - Tarjetas táctiles `ion-card` con: indicador visual de color por `LotType`, nombre del lote, badge de tipo traducido, badge *"Pendiente de sincronización"* si `isPendingSync`, superficie (`ha` con 2 decimales), tipo de suelo traducido y chip de asignación (`Cultivo: <especie> <variedad>` para agrícolas vía `CropService`, o `Animales: <N> asignados` para zonas ganaderas vía `AnimalService`).
3. **Bottom Sheet de Filtros (`ion-modal` con `breakpoints`):**
   - Selector por Categoría (`PASTURE` / Ganadería, `AGRICULTURAL`, `RESERVE`), Subtipo Ganadero (`PASTURE`, `WATER_ZONE`, `HANDLING_PEN`, `FEEDING_ZONE`), Estado (`ACTIVE`, `INACTIVE`) y botón *Limpiar filtros*.
   - Visibilidad filtrada por rol (ej. `VETERINARIAN` enfocado en zonas ganaderas; `AGRONOMIST` excluyendo instalaciones ganaderas específicas).
4. **Acción Flotante (`ion-fab`):**
   - Botón `+` inferior derecho (visible para `OWNER`, `FOREMAN`, `AGRONOMIST`, `VETERINARIAN`) que navega a `/lotes/nuevo`.

### 4.2. Detalle del Lote (`LoteDetallePage` — `/lotes/:id`)
1. **Header y Acciones RBAC:**
   - `ion-back-button` (`defaultHref="/lotes"`) y botón `ellipsis-vertical` (visible si `canEditLot || canDeleteLot`) que abre `ion-action-sheet`:
     - **Editar Lote** (si `canEditLot`, respetando restricciones por `LotType` para `AGRONOMIST` y `VETERINARIAN`) → `/lotes/editar/:id`.
     - **Eliminar Lote** (rol destructivo, **exclusivo `OWNER`**) → abre modal de confirmación.
2. **Secciones de Contenido:**
   - **Resumen Principal:** Nombre, badge de tipo, nombre de la finca, badge de estado (`Activo` / `Inactivo`) y estado de sincronización offline si aplica.
   - **Datos Técnicos:** Superficie (`hectares`), Tipo de suelo traducido y Descripción.
   - **Asignación Productiva:**
     - Si `type === 'AGRICULTURAL'`: tarjeta del cultivo activo (`especie`, `variedad`, `estado`) con navegación a `/cultivos/:id`, o botón rápido *"Registrar Cultivo"* → `/cultivos/nuevo?lotId={id}` si está libre y el rol puede crear cultivos.
     - Si es zona ganadera / reserva: listado resumido de animales asignados (`AnimalService.getAnimalsByFarm(farmId)` filtrando por `loteId`) mostrando especie, categoría y caravana/RFID + total. *(Nota: enlace directo al detalle individual `/animales/:id` quedará preparado para activarse al implementar Spec 15).*
   - **Visor Satelital del Lote (`#mapa-lote`):**
     - Mapa Leaflet encuadrado al polígono del lote (`ionViewDidEnter` → `invalidateSize()`).
     - Chips horizontales para alternar entre `Normal` y los mapas espectrales `READY` de la finca (`SpectralMapService`), reutilizando la máscara invertida (`maskLayer`) y resolución de URL limpia (`cleanTileBase`).
3. **Modal de Baja Lógica (`OWNER` only):**
   - Exige ingresar exactamente el **nombre del lote** (`nombreConfirmacion === lote.name`) y un **motivo obligatorio** (`reason`) antes de invocar `deleteLot(id, farmId, reason)`.

### 4.3. Formulario de Alta y Edición (`LoteFormPage` — `/lotes/nuevo` y `/lotes/editar/:id`)
1. **Formulario Reactivo (`ReactiveFormsModule`):**
   - Campos controlados con `FormBuilder`:
     - `name`: `Validators.required`, `Validators.minLength(2)`
     - `mainType`: `'LIVESTOCK' | 'AGRICULTURAL' | 'RESERVE'` (filtrado por rol: `AGRONOMIST` solo Agrícola/Reserva; `VETERINARIAN` solo Ganadería; `OWNER`/`FOREMAN` todos)
     - `type`: subtipo cuando `mainType === 'LIVESTOCK'` (`PASTURE`, `WATER_ZONE`, `HANDLING_PEN`, `FEEDING_ZONE`), o igual a `mainType` en caso contrario
     - `soilType`: selector completo de los 7 valores del enum `SoilType` (`UNKNOWN` por defecto)
     - `hectares`: solo lectura, calculado en tiempo real desde la geometría del polígono (`esférico / 10000`)
     - `description`: texto opcional
   - En modo edición (`/lotes/editar/:id`), precarga valores existentes y conserva `originalPolygonCoords`.
2. **Minimapa Geoman (`#mapa-lote-form`):**
   - Muestra el perímetro de la finca activa y los demás lotes existentes como capa visual de referencia (no superposición).
   - Herramientas `@geoman-io/leaflet-geoman-free` adaptadas a móvil: trazar polígono libre (con deshacer último vértice/cierre manual), rectángulo, círculo (convertido a polígono de 64 vértices), editar vértices/radio en vivo y botón *"Restaurar"* en edición sobre minimapa ampliado (`clamp(390px, 56vh, 520px)`).
   - Recalcula `hectares` automáticamente en eventos `pm:create`, `pm:edit`, `pm:dragend`.
3. **Feedback de Errores y Offline:**
   - Banner visible con errores geoespaciales retornados por el servidor.
   - Al guardar offline, toast `warning`: *"Lote guardado sin conexión. Se sincronizará automáticamente al recuperar señal."*

---

## 5. Restricciones Técnicas y Calidad
- **Control Flow Moderno:** Usar exclusivamente `@if` / `@for` (con `track`) en plantillas HTML nuevas; prohibido `*ngIf` / `*ngFor`.
- **Inyección:** Usar `inject()` para todos los servicios nuevos y componentes modificados (sin nuevos warnings de `prefer-inject`).
- **Presupuesto SCSS:** Mantener cada `.scss` nuevo por debajo de **2.00 kB** (límite estricto **4.00 kB** en `angular.json`).
- **Ciclo de Vida Leaflet:** Liberar mapas (`map.remove()`) en `ngOnDestroy`, usar `takeUntilDestroyed` / `takeUntil(destroy$)`, y recalcular tamaños en `ionViewDidEnter`.
- **Pruebas Unitarias (`Vitest`):**
  - `src/app/core/services/lot.service.spec.ts`: tests con `HttpTestingController` cubriendo `getLotsByFarm` (online y fallback caché offline), `createLot` (online y encolado en `SyncService`), `updateLot` (verificando `farmId` en DTO) y `deleteLot` (verificando `reason` y `farmId` en query params).
  - `src/app/feature/lotes/lotes.page.spec.ts` / `lote-detalle.page.spec.ts` / `lote-form.page.spec.ts`: tests de render Standalone (sin `declarations`), validación reactiva y scoping por rol.

---

## 6. Checklist de Implementación (Para ejecutar sobre `feature/lots-management`)
- [x] Actualizar `src/app/core/models/lot.model.ts` con tipos exactos (`LotType`, `SoilType`, `LotState`) y helpers de traducción/color.
- [x] Ampliar `src/app/core/services/lot.service.ts` con `getUnassignedLots`, `getLotById`, `updateLot`, `deleteLot` (con `farmId`), caché read-through y cola Outbox `SyncService`.
- [x] Verificar/completar soporte `entity: 'LOT'` (`CREATE`, `UPDATE`, `DELETE`) en `SyncService` y pruebas de sincronización.
- [x] Implementar `LotesPage` (`/lotes`), `LoteDetallePage` (`/lotes/:id`) y `LoteFormPage` (`/lotes/nuevo`, `/lotes/editar/:id`) usando Standalone + `ReactiveFormsModule` + `@if`/`@for`.
- [x] Registrar rutas en `src/app/app.routes.ts` y conectar el enlace **Lotes** en `src/app/app.component.html`.
- [x] Conectar el botón **"Ver Detalles Completos"** en `src/app/feature/mapa/mapa.page.html` / `.ts` (dismiss limpio de modal + navegación a `/lotes/:id`).
- [x] Escribir pruebas unitarias (`lot.service.spec.ts`, `lotes.page.spec.ts`, `lote-detalle.page.spec.ts`, `lote-form.page.spec.ts`) y validar `npx ng test --watch=false`, `npm run lint` (sin errores en el módulo) y `npm run build`.
