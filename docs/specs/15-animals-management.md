# Spec 15: Módulo de Gestión de Animales, Sanidad y Movimientos

**Status:** In Progress  
**Date:** 2026-12-10  
**Target Repository:** `AgroTrack Mobile`  
**Base Branch:** `develop` (`600061d`)  
**Target Branch:** `feature/animals-management`  

---

## 1. Objetivo

Implementar el módulo completo de **Gestión de Animales** en AgroTrack Mobile (`AnimalesPage`, `AnimalDetallePage` y `AnimalFormPage`), habilitando el ítem actualmente sin enlace del menú lateral (`app.component.html`) y el acceso cruzado desde `LoteDetallePage`, con paridad completa respecto al Backend (`AnimalController` / `AnimalService`) y mejoras sobre el frontend Web:

1. **Listado de Animales (`/animales`):** Consulta por finca activa y ejemplares huérfanos (`Sin Finca/Lote`), búsqueda reactiva por caravana visual, botón SENASA (RFID), CUIG, caravana interna o lote, segmentos rápidos (`Todos`, `Activos`, `Sin Lote`), modal autoajustable de filtros por especie, categoría, lote y estado (`Activo` / `Inactivo`) e indicador visual de alertas activas y collar IoT asignado.
2. **Detalle Completo del Animal (`/animales/:id`):** Ficha integral de trazabilidad SENASA (`visualCaravan`, `caravanSenasa`/RFID, `CUIG`, `RENSPA`, collar IoT asignado), datos biológicos (`especie`, `raza`, `categoría`, `sexo`, `fechaNacimiento`, `pesoActual`), sección de **Novedades y Alertas** vinculadas al animal o a su lote (`AlertService`) con acceso directo a registrar novedad, registro de **Eventos Sanitarios** (`POST /animals/{id}/health-events`), **Movimiento / Cambio de Potrero** (`PUT /animals/{id}/move`), visor satelital Leaflet del lote asignado y baja lógica controlada (`DELETE /animals/{id}`).
3. **Formulario de Alta y Edición (`/animales/nuevo` y `/animales/editar/:id`):** Construido estrictamente con `ReactiveFormsModule`, preservando los enums crudos del Backend (`Species`, `Sex`, `CategoryAnimal`), filtrando lotes aptos para ganadería (`type !== 'AGRICULTURAL' && state !== 'INACTIVE'`), vinculando collares IoT disponibles (`CollarService`) y previsualizando en minimapa Leaflet la geocerca del potrero seleccionado.
4. **Arquitectura Online-First + Outbox (`Spec 10`):** Caché read-through en `@capacitor/preferences` (`animals_${farmId}`, `animals_unassigned`, `animal_${id}`) y encolado resiliente en `SyncService` (`entity: 'ANIMAL'`) para `CREATE`, `UPDATE`, movimiento de lote (`STATUS_CHANGE`), evento sanitario y `DELETE`.

---

## 2. Contrato Backend, Reglas de Negocio y RBAC

Referencia verificada en Backend (`AnimalController.java`, `AnimalService.java`, `AnimalDto.java`, `HealthEventDto.java`, `ApplicationDtoMapper.java`, `CustomPermissionEvaluator.java`):

### 2.1. DTOs y Enumeraciones
- **`Species`:** `'BOVINE' | 'BUFFALO' | 'SWEEP' | 'GOAT' | 'PIG' | 'HORSE'`  
  *(Nota crítica: El enum en Java declara `'SWEEP'` para ganado Ovino; el cliente móvil debe enviar `'SWEEP'` en escrituras y aceptar `'SWEEP'` / `'SHEEP'` en lecturas).*
- **`Sex`:** `'MALE' | 'FEMALE'`
- **`CategoryAnimal`:** `'CALF_MALE' | 'CALF_FEMALE' | 'YOUNG_STEER' | 'STEER' | 'HEIFER' | 'COW' | 'BULL' | 'MEJ'`  
  *(Se preservan `CALF_MALE` → `'Ternero'` y `CALF_FEMALE` → `'Ternera'` de forma independiente para evitar pérdida de precisión al editar).*
- **`HealthEventType`:** `'VACCINATION' | 'TREATMENT' | 'CHECKUP' | 'REPRODUCTION'`
- **`AnimalDto`:**
  - `idAnimal` (`UUID`), `visualCaravan`, `caravanSenasa`, `livestockKey` (CUIG), `numRENSPA`, `internalManagementCaravan`
  - `species` (`Species`), `race`, `sex` (`Sex`), `category` (`CategoryAnimal`), `birthdate` (`LocalDateTime` ISO), `currentWeight` (`double`)
  - `assignedLotId` (`UUID | null`), `lotName` (`string | null`), `farmId` (`UUID | null`), `farmName` (`string | null`)
  - `assignedCollarId` (`UUID | null`), `collarName` (`string | null`, mapeado desde `collar.codeRFID`), `active` (`Boolean`)
- **`HealthEventDto`:**
  - `date` (`LocalDateTime` ISO), `type` (`HealthEventType`), `treatment` (`string`), `numAct` (`string`), `observation` (`string`), `veterinarianId` (`UUID`)

### 2.2. Endpoints Consumidos (`/api/v1/animals`)
| Operación | Método y Ruta | Autorización Backend | Soporte Offline / Observaciones |
| :--- | :--- | :--- | :--- |
| Animales por finca | `GET /animals/farm/{farmId}` | `ANY` | Read-through `animals_${farmId}` + reconciliación Outbox |
| Animales sin lote/finca | `GET /animals/unassigned` | `ANY_FARM` (`ANY`) | Read-through `animals_unassigned` |
| Detalle por ID | `GET /animals/{id}?farmId={farmId}` | `VETERINARIAN`, `FOREMAN`, `OWNER` | Read-through `animal_${id}` con fallback al listado en caché |
| Registrar animal | `POST /animals?farmId={farmId}` | `FOREMAN`, `OWNER` | Optimista `local_animal_*` + `SyncService` (`CREATE`) |
| Editar animal | `PUT /animals/{id}?farmId={farmId}` | `FOREMAN`, `OWNER` | Optimista en caché + `SyncService` (`UPDATE`) |
| Mover animal de lote | `PUT /animals/{id}/move?destinationLotId={lotId}&registeredByUserId={userId}&farmId={farmId}` | `FOREMAN`, `OWNER` | **Corrige bug Web**: envía los 3 query params requeridos por `AnimalController`; optimista + `SyncService` (`STATUS_CHANGE`) |
| Registrar evento sanitario | `POST /animals/{id}/health-events?farmId={farmId}` | `VETERINARIAN`, `FOREMAN`, `OWNER` | Encola en `SyncService` (`CREATE`) y persiste bitácora local complementaria `animal_health_${id}` |
| Eliminar animal (baja lógica) | `DELETE /animals/{id}?farmId={farmId}&reason={reason}` | `FOREMAN`, `OWNER` | Marca `active: false` en caché + `SyncService` (`DELETE`) |

### 2.3. Reglas de Dominio (`AnimalService.java`)
- **Unicidad SENASA:** `caravanSenasa` no puede duplicarse (`existsByCaravanSenasa`).
- **Restricción de Lote Agrícola:** Un animal **no** puede asignarse ni moverse a un lote `LotType.AGRICULTURAL`. Los selectores de lote en formulario y modal de traslado filtran exclusivamente lotes no agrícolas activos (`type !== 'AGRICULTURAL' && state !== 'INACTIVE'`).
- **Gestión de Collares IoT:** Al asignar, cambiar o dar de baja un animal, el Backend actualiza automáticamente el estado del `IoTCollar`. En el formulario sólo se ofrecen collares con `rawState === 'AVAILABLE'` más el collar actualmente vinculado al ejemplar en edición.
- **Matriz RBAC en UI:**
  - Acceso al módulo: `OWNER`, `FOREMAN`, `VETERINARIAN` (oculto para `WORKER`, `APPLICATOR` y `AGRONOMIST`).
  - Crear, editar, mover de lote y eliminar animal: `OWNER` y `FOREMAN`.
  - Registrar evento sanitario y registrar novedad: `OWNER`, `FOREMAN` y `VETERINARIAN`.

---

## 3. Arquitectura, Modelos, Servicios y Rutas (Angular 22 Standalone)

### 3.1. Modelos
- `src/app/core/models/sync.model.ts`: Ampliar `SyncEntityType` con `'ANIMAL'`.
- `src/app/core/services/sync.service.ts`: En `propagateCreatedId()`, contemplar `parsed?.idAnimal` para propagar el UUID definitivo a mutaciones posteriores encoladas sobre un `local_animal_*`.
- `src/app/core/models/animal.model.ts`:
  - Definir tipos `SpeciesBackend`, `SexBackend`, `CategoryAnimalBackend`, `HealthEventType`.
  - Extender `Animal` con `rawSpecies`, `rawSex`, `rawCategory`, `fincaNombre`, `collarId`, `collarRfid`, `isPendingSync` y `historialSanitario?: HealthEventRecord[]`.
  - Definir `AnimalUpsertDto`, `HealthEventPayload`, `HealthEventRecord` y catálogos `ANIMAL_SPECIES_OPTIONS`, `ANIMAL_CATEGORY_OPTIONS`, `HEALTH_EVENT_TYPE_OPTIONS`, `COMMON_BOVINE_RACES` y helpers de mapeo bidireccional sin pérdida.

### 3.2. Servicio (`src/app/core/services/animal.service.ts`)
- Mantener compatibilidad total con `LotesPage`, `LoteDetallePage` y `NovedadFormPage` (`getAnimalsByFarm(farmId)` y `getAnimalById(id, farmId)`).
- Corregir mapeo de `rfid` (`animal.caravanSenasa || animal.rfid || ''`) y mapear `collarId` (`assignedCollarId`) y `collarRfid` (`collarName`).
- Añadir métodos Online-First + Outbox:
  - `getUnassignedAnimals(): Observable<Animal[]>`
  - `createAnimal(farmId: string, dto: AnimalUpsertDto, meta?: { lotName?: string; farmName?: string; collarRfid?: string }): Observable<Animal>`
  - `updateAnimal(id: string, farmId: string, dto: AnimalUpsertDto, meta?: { lotName?: string; farmName?: string; collarRfid?: string }): Observable<Animal>`
  - `moveAnimal(id: string, farmId: string, destinationLotId: string, registeredByUserId: string, destinationLotName?: string): Observable<void>`
  - `registerHealthEvent(id: string, farmId: string, dto: HealthEventPayload, vetLabel?: string): Observable<HealthEventRecord>`
  - `getLocalHealthHistory(animalId: string): Promise<HealthEventRecord[]>`
  - `deleteAnimal(id: string, farmId: string, reason: string): Observable<void>`

### 3.3. Rutas y Navegación Cruzada
- `src/app/app.routes.ts` (protegidas con `authGuard`, rutas estáticas antes de `:id`):
  1. `{ path: 'animales', loadComponent: () => import('./feature/animales/animales.page').then(m => m.AnimalesPage), canActivate: [authGuard] }`
  2. `{ path: 'animales/nuevo', loadComponent: () => import('./feature/animales/pages/animal-form/animal-form.page').then(m => m.AnimalFormPage), canActivate: [authGuard] }`
  3. `{ path: 'animales/editar/:id', loadComponent: () => import('./feature/animales/pages/animal-form/animal-form.page').then(m => m.AnimalFormPage), canActivate: [authGuard] }`
  4. `{ path: 'animales/:id', loadComponent: () => import('./feature/animales/pages/animal-detalle/animal-detalle.page').then(m => m.AnimalDetallePage), canActivate: [authGuard] }`
- `src/app/app.component.html`: Agregar `routerLink="/animales" routerDirection="root"` al `<ion-item button>` de **Animales**.
- `src/app/feature/lotes/pages/lote-detalle/lote-detalle.page.html` y `.ts`: Hacer clicables los animales listados en un lote ganadero hacia `['/animales', animal.id]` (cuando el rol tiene acceso al módulo de animales) y habilitar botón *"Registrar Animal"* hacia `/animales/nuevo?lotId={lote.id}` para `OWNER` / `FOREMAN` cuando el lote ganadero esté vacío.

### 3.4. Estructura de Archivos (`src/app/feature/animales/`)
```text
src/app/feature/animales/
├── animales.page.ts / .html / .scss / .spec.ts
└── pages/
    ├── animal-detalle/
    │   └── animal-detalle.page.ts / .html / .scss / .spec.ts
    └── animal-form/
        └── animal-form.page.ts / .html / .scss / .spec.ts
```

---

## 4. Diseño UI/UX Móvil (Ionic 9 Standalone + `@if`/`@for` + Light Mode `#0d8a5c`)

### 4.1. Listado (`AnimalesPage` — `/animales`)
1. **Header & Barra de Controles:**
   - `ion-toolbar` `color="primary"` con `ion-menu-button`, título *"Gestión de Animales"* y botón de filtros (`options-outline`) con badge de filtros activos.
   - `ion-searchbar` con debounce (`150 ms`) filtrando por caravana visual, botón SENASA/RFID, caravana interna, CUIG, raza o lote.
   - `ion-segment` con 3 vistas rápidas: `Todos`, `Activos` y `Sin Lote`.
2. **Modal de Filtros Autoajustable:**
   - `ion-modal` con `style="--height: auto;"`, `[initialBreakpoint]="1"`, `[breakpoints]="[0, 1]"` y `.agro-act-sheet` (sin espacio blanco sobrante inferior) con selectores `interface="popover"` para **Especie**, **Categoría**, **Lote** y **Estado** (`Todos`, `Activos`, `Inactivos`).
3. **Tarjetas Móviles (`.agro-card`):**
   - Cabecera con caravana visual destacada, badge de caravana interna, estado (`Activo` / `Baja`) y chip `Pendiente sync` cuando `isPendingSync === true`.
   - Subtítulo con chip RFID (`caravanaSenasa`), especie → categoría, raza y peso (`kg`).
   - Pie con ubicación (`loteAsignado`), indicador de collar IoT si posee uno vinculado y badge de estado sanitario/alertas (`Con Alertas` en rojo si tiene alertas en `AlertService` vs `Sin Novedades` en verde).
4. **FAB de Alta:**
   - `ion-fab-button` (`color="primary"`) visible para `OWNER` y `FOREMAN` navegando a `/animales/nuevo`.

### 4.2. Detalle (`AnimalDetallePage` — `/animales/:id`)
1. **Header & Menú de Opciones (`.agro-act-sheet`):**
   - `ion-back-button` (`defaultHref="/animales"`), título con caravana visual y botón de 3 puntos (`ellipsis-vertical`) abriendo hoja de acciones autoajustable:
     - **Registrar Evento Sanitario** (icono azul `medkit-outline`, visible para `OWNER`, `FOREMAN`, `VETERINARIAN`).
     - **Mover de Lote / Potrero** (icono ámbar `swap-horizontal-outline`, visible para `OWNER` y `FOREMAN` cuando `animal.active !== false`).
     - **Editar Animal** (icono verde `create-outline`, visible para `OWNER` y `FOREMAN`).
     - **Eliminar Animal** (`.agro-act-btn.danger` con énfasis rojo `#fee2e2` / `#ef4444`, visible para `OWNER` y `FOREMAN`).
     - Botón **Cancelar** (`fill="outline" color="danger" class="agro-act-cancel"`).
2. **Secciones del Detalle:**
   - **Resumen Principal:** Caravana visual, caravana interna, lote asignado, estado sanitario/alertas y chip `Pendiente de sincronizar` si corresponde.
   - **Trazabilidad SENASA e IoT:** Botón SENASA (RFID), Clave Ganadera (CUIG), Nº RENSPA y Collar IoT asignado (con nivel de batería y modelo si se resuelve desde `CollarService`).
   - **Datos Biológicos:** Especie, raza, categoría, sexo, fecha de nacimiento (con edad calculada) y peso actual (`kg`).
   - **Novedades y Alertas:** Integración con `AlertService.getAlertsByFarm(farmId)` filtrando novedades donde `relatedAnimalId === animal.id` o (`relatedLotId === animal.loteId` sin otro animal específico), filtros rápidos (`Todas`, `Alertas`, `Notas`), navegación a `/novedades/:id` y botón **Registrar Novedad** hacia `/novedades/nueva?animalId={animal.id}&lotId={animal.loteId}`.
   - **Eventos Sanitarios:** Botón rápido para registrar vacunación, tratamiento, control o reproducción (`ReactiveFormsModule` en modal) y listado de eventos sanitarios registrados en el dispositivo.
   - **Ubicación del Lote Asignado:** Visor satelital Leaflet encuadrando el polígono del potrero asignado y marcador del ejemplar.
3. **Modales Reactivos (`ReactiveFormsModule`):**
   - **Modal Mover de Lote:** Selector de lotes ganaderos disponibles (`type !== 'AGRICULTURAL' && state !== 'INACTIVE' && id !== animal.loteId`), enviando `destinationLotId`, `registeredByUserId` (`AuthService.getUserId()`) y `farmId`.
   - **Modal Evento Sanitario:** Tipo (`VACCINATION`, `TREATMENT`, `CHECKUP`, `REPRODUCTION`), fecha, vacuna/tratamiento (requerido), Nº de acta y observaciones.
   - **Modal Confirmar Eliminación:** Validación estricta escribiendo `animal.caravanaSenasa` exacto + motivo obligatorio.

### 4.3. Formulario (`AnimalFormPage` — `/animales/nuevo` y `/animales/editar/:id`)
1. **`ReactiveFormsModule` Estricto:**
   - Controles validados: `visualCaravan` (requerido), `caravanSenasa` (requerido, mín. 6 caracteres), `livestockKey` (requerido), `numRENSPA` (requerido), `internalManagementCaravan` (opcional), `assignedCollarId` (opcional), `species` (requerido), `race` (requerido, con chips rápidos de razas frecuentes), `sex` (requerido), `category` (requerido), `birthdate` (requerido), `currentWeight` (requerido, `> 0`), `assignedLotId` (requerido en alta o selector de potrero ganadero).
   - Soporte de preselección por query param `?lotId=...` al navegar desde `LoteDetallePage`.
2. **Minimapa Satelital del Potrero:**
   - Contenedor Leaflet de altura cómoda (`260px`) que dibuja y encuadra automáticamente la geocerca del lote ganadero seleccionado al cambiar `assignedLotId`.

- [x] **Telemetría IoT y Alertas en Vivo (`AnimalDetallePage`):**
  - `WebsocketService.watchTelemetry(farmId)` suscripto a `/topic/farms/${farmId}/telemetry` y `watchAlerts(farmId)` a `/topic/farms/${farmId}/alerts`.
  - `CollarService.getLatestGpsPosition(collarId, farmId)` (`GET /api/v1/collars/{collarId}/gps/latest`) para posicionar el marcador en la última coordenada real al abrir la ficha.
  - Actualización en vivo de marcador Leaflet (verde dentro del potrero, rojo al salir de la geocerca) con insignia `En potrero` / `¡Fuera de geocerca!` e incorporación inmediata de alertas automáticas en la sección *Novedades y Alertas*.

---

## 5. Plan de Verificación y Criterios de Aceptación

- [ ] `SyncEntityType` incluye `'ANIMAL'` y `SyncService.propagateCreatedId` propaga `idAnimal`.
- [ ] `AnimalService` implementa lectura Online-First (`animals_${farmId}`, `animals_unassigned`, `animal_${id}`) y escritura con soporte offline Outbox para alta, edición, traslado de lote (`destinationLotId`, `registeredByUserId`, `farmId`), evento sanitario y baja lógica.
- [ ] `AnimalesPage`, `AnimalDetallePage` y `AnimalFormPage` implementados como componentes Standalone con `@if`/`@for`, `inject()`, `ReactiveFormsModule`, modales autoajustables y hojas `.agro-act-sheet` con énfasis rojo en eliminar/cancelar.
- [ ] Rutas registradas en `app.routes.ts`, menú lateral conectado en `app.component.html` y navegación cruzada activa desde `LoteDetallePage`.
- [ ] Hojas `.scss` por debajo del presupuesto de `2.00 kB` / `4.00 kB` reutilizando clases globales de `src/global.scss`.
- [ ] `npx eslint` sin errores ni warnings en todos los archivos modificados/creados.
- [ ] Suite de pruebas unitarias Vitest (`animal.service.spec.ts`, `animales.page.spec.ts`, `animal-detalle.page.spec.ts`, `animal-form.page.spec.ts`) en verde.
- [ ] `npm run build` y `npx cap sync android` ejecutados sin errores.
