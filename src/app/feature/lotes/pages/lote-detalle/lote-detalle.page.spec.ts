import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LotService } from '../../../../core/services/lot.service';
import { FarmService } from '../../../../core/services/farm.service';
import { CropService } from '../../../../core/services/crop.service';
import { AnimalService } from '../../../../core/services/animal.service';
import { SpectralMapService } from '../../../../core/services/spectral-map.service';
import { ContextService } from '../../../../core/services/context.service';
import { NetworkService } from '../../../../core/services/network.service';
import { SyncService } from '../../../../core/services/sync.service';
import { LoteDetallePage } from './lote-detalle.page';

describe('LoteDetallePage', () => {
  let component: LoteDetallePage;
  let fixture: ComponentFixture<LoteDetallePage>;
  let userRole$: BehaviorSubject<string>;
  let deleteLotSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    userRole$ = new BehaviorSubject('OWNER');
    deleteLotSpy = vi.fn().mockReturnValue(of(void 0));

    await TestBed.configureTestingModule({
      imports: [LoteDetallePage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: { get: () => 'lot-1' } } },
        },
        {
          provide: LotService,
          useValue: {
            getLotById: vi.fn().mockReturnValue(
              of({
                id: 'lot-1',
                farmId: 'f1',
                name: 'Potrero Norte',
                type: 'PASTURE',
                soilType: 'LOAMY',
                hectares: 14,
                state: 'ACTIVE',
                polygon: [],
              })
            ),
            deleteLot: deleteLotSpy,
          },
        },
        {
          provide: FarmService,
          useValue: {
            getFincas: vi.fn().mockReturnValue(of([{ id: 'f1', name: 'Paolini' }])),
            getFincaById: vi.fn().mockReturnValue(of({ id: 'f1', name: 'Paolini' })),
          },
        },
        {
          provide: CropService,
          useValue: { getCropsByFarm: vi.fn().mockReturnValue(of([])) },
        },
        {
          provide: AnimalService,
          useValue: { getAnimalsByFarm: vi.fn().mockReturnValue(of([])) },
        },
        {
          provide: SpectralMapService,
          useValue: { getMapsByFarm: vi.fn().mockReturnValue(of([])) },
        },
        {
          provide: ContextService,
          useValue: {
            selectedFarm$: new BehaviorSubject({ id: 'f1', name: 'Paolini' }).asObservable(),
            userRole$: userRole$.asObservable(),
          },
        },
        {
          provide: NetworkService,
          useValue: { isOnlineSnapshot: true },
        },
        {
          provide: SyncService,
          useValue: { syncedEntity$: new Subject() },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoteDetallePage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('allows OWNER to edit and delete active lot, while restricting delete for FOREMAN/VETERINARIAN/AGRONOMIST', () => {
    expect(component.canEditLot).toBe(true);
    expect(component.canDeleteLot).toBe(true);

    userRole$.next('FOREMAN');
    expect(component.canEditLot).toBe(true);
    expect(component.canDeleteLot).toBe(false);

    userRole$.next('AGRONOMIST');
    expect(component.canEditLot).toBe(false);
    expect(component.canDeleteLot).toBe(false);
  });

  it('requires exact lot name and reason before calling LotService.deleteLot', () => {
    component.abrirModalEliminar();
    component.deleteForm.setValue({ confirmName: 'Otro nombre', reason: 'Unificación' });
    component.confirmarEliminacion();
    expect(deleteLotSpy).not.toHaveBeenCalled();
    expect(component.deleteErrorMessage).toContain('no coincide');

    component.deleteForm.setValue({ confirmName: 'Potrero Norte', reason: 'Unificación' });
    component.confirmarEliminacion();
    expect(deleteLotSpy).toHaveBeenCalledWith('lot-1', 'f1', 'Unificación');
  });

  it('opens action sheet modal and chains delete action on dismiss', () => {
    expect(component.isMenuAccionesOpen).toBe(false);
    component.abrirMenuAcciones();
    expect(component.isMenuAccionesOpen).toBe(true);

    component.ejecutarAccionMenu('eliminar');
    expect(component.isMenuAccionesOpen).toBe(false);
    component.onMenuAccionesDismiss();
    expect(component.isEliminarModalOpen).toBe(true);
  });
});
