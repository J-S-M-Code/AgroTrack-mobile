import { Pipe, PipeTransform, inject } from '@angular/core';
import { PreferencesService } from '../../core/services/preferences.service';

@Pipe({
  name: 'tempUnit',
  standalone: true,
  pure: false,
})
export class TempUnitPipe implements PipeTransform {
  private preferencesService = inject(PreferencesService);

  transform(celsius: number | string | null | undefined): string {
    if (celsius === null || celsius === undefined || celsius === '') {
      return '—';
    }
    const num = Number(celsius);
    if (isNaN(num)) {
      return '—';
    }

    const unit = this.preferencesService.currentPreferences.unidadTemperatura;
    const value = unit === 'F' ? Math.round((num * 9) / 5 + 32) : Math.round(num);
    return `${value}°${unit}`;
  }
}
