import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { provideIonicAngular, ToastController } from '@ionic/angular';
import { BehaviorSubject, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AnimalService } from '../../../../core/services/animal.service';
import { CollarService } from '../../../../core/services/collar.service';
import { ContextService } from '../../../../core/services/context.service';
import { LotService } from '../../../../core/services/lot.service';
import { AnimalFormPage } from './animal-form.page';

describe('AnimalFormPage', () => {
  let component: AnimalFormPage;
  let fixture: ComponentFixture<AnimalFormPage>;
  let router: Router;
  let animalServiceMock: any;

  beforeEach(async () => {
    animalServiceMock = {
      createAnimal: vi.fn().mockReturnValue(
        of({
          id: 'new-anim-1',
          caravanaVisual: 'AR 032 999',
          caravanaSenasa: '982000999',
        })
      ),
      updateAnimal: vi.fn(),
      getAnimalById: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [AnimalFormPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({}),
              queryParamMap: convertToParamMap({ lotId: 'lot-pasture' }),
            },
          },
        },
        { provide: AnimalService, useValue: animalServiceMock },
        {
          provide: LotService,
          useValue: {
            getLotsByFarm: vi.fn().mockReturnValue(
              of([
                { id: 'lot-ag', name: 'Lote Maíz', type: 'AGRICULTURAL', state: 'ACTIVE', hectares: 8, polygon: [] },
                { id: 'lot-pasture', name: 'Potrero Este', type: 'PASTURE', state: 'ACTIVE', hectares: 14, polygon: [] },
              ])
            ),
          },
        },
        {
          provide: CollarService,
          useValue: {
            getCollarsByFarm: vi.fn().mockReturnValue(
              of([
                { id: 'c-avail', rfid: 'RFID-AVAIL', modelo: 'M1', bateria: 95, rawState: 'AVAILABLE' },
                { id: 'c-busy', rfid: 'RFID-BUSY', modelo: 'M1', bateria: 70, rawState: 'ASSIGNED' },
              ])
            ),
          },
        },
        {
          provide: ContextService,
          useValue: {
            selectedFarm$: new BehaviorSubject({ id: 'f1', name: 'Finca Paolini', polygon: [] }).asObservable(),
            userRole$: new BehaviorSubject('OWNER').asObservable(),
          },
        },
        {
          provide: ToastController,
          useValue: {
            create: vi.fn().mockResolvedValue({ present: vi.fn().mockResolvedValue(undefined) }),
          },
        },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(AnimalFormPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('filters out AGRICULTURAL lots, filters only AVAILABLE collars, and preselects lotId query param', () => {
    expect(component.lotesDisponibles.map((l) => l.id)).toEqual(['lot-pasture']);
    expect(component.collaresDisponibles.map((c) => c.id)).toEqual(['c-avail']);
    expect(component.animalForm.controls.assignedLotId.value).toBe('lot-pasture');
  });

  it('auto-adjusts CALF_FEMALE / CALF_MALE when sex changes and submits valid AnimalUpsertDto', () => {
    component.animalForm.controls.category.setValue('CALF_FEMALE');
    component.animalForm.controls.sex.setValue('MALE');
    expect(component.animalForm.controls.category.value).toBe('CALF_MALE');

    component.animalForm.patchValue({
      visualCaravan: 'AR 032 999',
      caravanSenasa: '982000999',
      livestockKey: 'AB99',
      numRENSPA: '12.345.0.00999/00',
      internalManagementCaravan: 'T-09',
      assignedCollarId: 'c-avail',
      species: 'SWEEP',
      race: 'Merino',
      birthdate: '2026-03-15',
      currentWeight: 48,
    });

    component.guardarAnimal();

    expect(animalServiceMock.createAnimal).toHaveBeenCalledWith(
      'f1',
      expect.objectContaining({
        visualCaravan: 'AR 032 999',
        caravanSenasa: '982000999',
        species: 'SWEEP',
        sex: 'MALE',
        category: 'CALF_MALE',
        assignedLotId: 'lot-pasture',
        assignedCollarId: 'c-avail',
      }),
      expect.objectContaining({
        lotName: 'Potrero Este',
      })
    );
  });
});
