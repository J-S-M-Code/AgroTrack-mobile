import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { BehaviorSubject, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LotService } from '../../../../core/services/lot.service';
import { FarmService } from '../../../../core/services/farm.service';
import { ContextService } from '../../../../core/services/context.service';
import { NetworkService } from '../../../../core/services/network.service';
import { LoteFormPage } from './lote-form.page';

describe('LoteFormPage', () => {
  let component: LoteFormPage;
  let fixture: ComponentFixture<LoteFormPage>;
  let userRole$: BehaviorSubject<string>;

  beforeEach(async () => {
    userRole$ = new BehaviorSubject('AGRONOMIST');

    await TestBed.configureTestingModule({
      imports: [LoteFormPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        {
          provide: LotService,
          useValue: {
            getLotsByFarm: vi.fn().mockReturnValue(of([])),
            createLot: vi.fn(),
            updateLot: vi.fn(),
          },
        },
        {
          provide: FarmService,
          useValue: {
            getFincaById: vi.fn().mockReturnValue(of({ id: 'f1', name: 'Paolini', polygon: [] })),
          },
        },
        {
          provide: ContextService,
          useValue: {
            selectedFarm$: new BehaviorSubject({ id: 'f1', name: 'Paolini', polygon: [] }).asObservable(),
            userRole$: userRole$.asObservable(),
          },
        },
        {
          provide: NetworkService,
          useValue: { isOnlineSnapshot: true },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoteFormPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('initializes ReactiveFormsModule defaults for AGRONOMIST', () => {
    expect(component).toBeTruthy();
    expect(component.loteForm.controls.mainType.value).toBe('AGRICULTURAL');
    expect(component.loteForm.controls.type.value).toBe('AGRICULTURAL');
  });

  it('requires name and drawn polygon before saving', () => {
    component.loteForm.controls.name.setValue('');
    component.guardarLote();
    expect(component.mensajeError).toContain('nombre');

    component.loteForm.controls.name.setValue('Cuartel Este');
    component.guardarLote();
    expect(component.mensajeError).toContain('perímetro');
  });
});
