import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LotService } from '../../core/services/lot.service';
import { CropService } from '../../core/services/crop.service';
import { AnimalService } from '../../core/services/animal.service';
import { ContextService } from '../../core/services/context.service';
import { SyncService } from '../../core/services/sync.service';
import { LotesPage } from './lotes.page';

describe('LotesPage', () => {
  let component: LotesPage;
  let fixture: ComponentFixture<LotesPage>;
  let router: Router;
  let selectedFarm$: BehaviorSubject<any>;
  let userRole$: BehaviorSubject<string>;

  const sampleLots = [
    { id: 'l1', farmId: 'f1', name: 'Cuartel Vid', type: 'AGRICULTURAL', state: 'ACTIVE', hectares: 5, polygon: [] },
    { id: 'l2', farmId: 'f1', name: 'Potrero Sur', type: 'PASTURE', state: 'ACTIVE', hectares: 12, polygon: [] },
    { id: 'l3', farmId: 'f1', name: 'Aguada Central', type: 'WATER_ZONE', state: 'ACTIVE', hectares: 1, polygon: [] },
  ];

  beforeEach(async () => {
    selectedFarm$ = new BehaviorSubject({ id: 'f1', name: 'Finca Paolini' });
    userRole$ = new BehaviorSubject('OWNER');

    await TestBed.configureTestingModule({
      imports: [LotesPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: LotService,
          useValue: {
            getLotsByFarm: vi.fn().mockReturnValue(of(sampleLots)),
            getUnassignedLots: vi.fn().mockReturnValue(of([])),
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
          provide: ContextService,
          useValue: {
            selectedFarm$: selectedFarm$.asObservable(),
            userRole$: userRole$.asObservable(),
          },
        },
        {
          provide: SyncService,
          useValue: { syncedEntity$: new Subject() },
        },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(LotesPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('creates and loads farm lots for OWNER', () => {
    expect(component).toBeTruthy();
    expect(component.filteredLotes.length).toBe(3);
  });

  it('scopes out WATER_ZONE / HANDLING_PEN / FEEDING_ZONE for AGRONOMIST', () => {
    userRole$.next('AGRONOMIST');
    component.cargarDatos(true);
    expect(component.filteredLotes.some((l) => l.type === 'WATER_ZONE')).toBe(false);
    expect(component.filteredLotes.some((l) => l.type === 'AGRICULTURAL')).toBe(true);
  });

  it('filters lots to livestock zones only for VETERINARIAN', () => {
    userRole$.next('VETERINARIAN');
    component.cargarDatos(true);
    expect(component.filteredLotes.some((l) => l.type === 'AGRICULTURAL')).toBe(false);
    expect(component.filteredLotes.some((l) => l.type === 'PASTURE')).toBe(true);
  });

  it('filters by search term and navigates to /lotes/:id on detail click', () => {
    component.onSearchInput({ detail: { value: 'vid' } });
    expect(component.filteredLotes.length).toBe(1);
    expect(component.filteredLotes[0].id).toBe('l1');

    component.verDetalle(component.filteredLotes[0]);
    expect(router.navigate).toHaveBeenCalledWith(['/lotes', 'l1']);
  });
});
