import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AppPreferences, PreferencesService } from '../../core/services/preferences.service';
import { AreaUnitPipe } from './area-unit.pipe';
import { TempUnitPipe } from './temp-unit.pipe';

describe('Unit Pipes (AreaUnitPipe & TempUnitPipe)', () => {
  const prefsMock: { currentPreferences: AppPreferences } = {
    currentPreferences: {
      unidadSuperficie: 'ha',
      unidadTemperatura: 'C',
      altoContraste: false,
      notificacionesHabilitadas: true,
    },
  };

  it('converts hectares to acres when unidadSuperficie is ac', () => {
    TestBed.configureTestingModule({
      providers: [
        AreaUnitPipe,
        { provide: PreferencesService, useValue: prefsMock },
      ],
    });
    const pipe = TestBed.inject(AreaUnitPipe);

    prefsMock.currentPreferences.unidadSuperficie = 'ha';
    expect(pipe.transform(10)).toBe('10 ha');

    prefsMock.currentPreferences.unidadSuperficie = 'ac';
    expect(pipe.transform(10)).toBe('24.71 ac');
  });

  it('converts Celsius to Fahrenheit when unidadTemperatura is F', () => {
    TestBed.configureTestingModule({
      providers: [
        TempUnitPipe,
        { provide: PreferencesService, useValue: prefsMock },
      ],
    });
    const pipe = TestBed.inject(TempUnitPipe);

    prefsMock.currentPreferences.unidadTemperatura = 'C';
    expect(pipe.transform(25)).toBe('25°C');

    prefsMock.currentPreferences.unidadTemperatura = 'F';
    expect(pipe.transform(25)).toBe('77°F');
  });
});
