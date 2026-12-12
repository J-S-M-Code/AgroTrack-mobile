import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Animal } from '../../core/models/animal.model';
import { AlertService } from '../../core/services/alert.service';
import { AnimalService } from '../../core/services/animal.service';
import { ContextService } from '../../core/services/context.service';
import { SyncService } from '../../core/services/sync.service';
import { AnimalesPage } from './animales.page';

describe('AnimalesPage', () => {
  let component: AnimalesPage;
  let fixture: ComponentFixture<AnimalesPage>;
  let router: Router;
  let selectedFarm$: BehaviorSubject<any>;
  let userRole$: BehaviorSubject<string>;

  const sampleAnimals: Animal[] = [
    {
      id: 'a1',
      caravanaVisual: 'AR 032 100',
      caravanaSenasa: '982000111',
      rfid: '982000111',
      cuig: 'AB12',
      renspaActual: '12.345',
      caravanaInterna: 'M-01',
      loteAsignado: 'Potrero Norte',
      loteId: 'l1',
      fincaId: 'f1',
      especie: 'Bovino',
      raza: 'Aberdeen Angus',
      sexo: 'Hembra',
      categoria: 'Vaca',
      pesoActual: 420,
      active: true,
    },
    {
      id: 'a2',
      caravanaVisual: 'AR 032 200',
      caravanaSenasa: '982000222',
      rfid: '982000222',
      cuig: 'AB12',
      renspaActual: '12.345',
      caravanaInterna: 'M-02',
      loteAsignado: 'Sin Lote',
      loteId: '',
      fincaId: 'f1',
      especie: 'Ovino',
      raza: 'Corriedale',
      sexo: 'Macho',
      categoria: 'Ternero',
      pesoActual: 35,
      active: false,
    },
  ];

  beforeEach(async () => {
    selectedFarm$ = new BehaviorSubject({ id: 'f1', name: 'Finca Paolini' });
    userRole$ = new BehaviorSubject('OWNER');

    await TestBed.configureTestingModule({
      imports: [AnimalesPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: AnimalService,
          useValue: {
            getAnimalsByFarm: vi.fn().mockReturnValue(of(sampleAnimals)),
            getUnassignedAnimals: vi.fn().mockReturnValue(of([])),
          },
        },
        {
          provide: AlertService,
          useValue: {
            getAlertsByFarm: vi.fn().mockReturnValue(
              of([
                {
                  id: 'nov-1',
                  tipo: 'Alerta',
                  rawRecordType: 'ALERT',
                  relatedAnimalId: 'a1',
                },
              ])
            ),
          },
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

    fixture = TestBed.createComponent(AnimalesPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('loads farm animals and computes active alert counts per animal', () => {
    expect(component).toBeTruthy();
    expect(component.filteredAnimales.length).toBe(2);
    expect(component.getAlertasCount('a1')).toBe(1);
    expect(component.getAlertasCount('a2')).toBe(0);
  });

  it('restricts canManageAnimals to OWNER and FOREMAN (read/health-only for VETERINARIAN)', () => {
    expect(component.canManageAnimals).toBe(true);
    userRole$.next('VETERINARIAN');
    expect(component.canManageAnimals).toBe(false);
  });

  it('filters by segment Activos, search term, and navigates to /animales/:id', () => {
    component.onSegmentChange({ detail: { value: 'Activos' } });
    expect(component.filteredAnimales.length).toBe(1);
    expect(component.filteredAnimales[0].id).toBe('a1');

    component.onSegmentChange({ detail: { value: 'Todos' } });
    component.onSearchInput({ detail: { value: '982000222' } });
    expect(component.filteredAnimales.length).toBe(1);
    expect(component.filteredAnimales[0].id).toBe('a2');

    component.verDetalle(component.filteredAnimales[0]);
    expect(router.navigate).toHaveBeenCalledWith(['/animales', 'a2']);
  });
});
