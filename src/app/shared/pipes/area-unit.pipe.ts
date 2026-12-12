import { Pipe, PipeTransform, inject } from '@angular/core';
import { PreferencesService } from '../../core/services/preferences.service';

const HECTARE_TO_ACRE = 2.47105;

@Pipe({
  name: 'areaUnit',
  standalone: true,
  pure: false,
})
export class AreaUnitPipe implements PipeTransform {
  private preferencesService = inject(PreferencesService);

  transform(hectares: number | string | null | undefined, decimals = 2): string {
    if (hectares === null || hectares === undefined || hectares === '') {
      return '—';
    }
    const num = Number(hectares);
    if (isNaN(num)) {
      return '—';
    }

    const unit = this.preferencesService.currentPreferences.unidadSuperficie;
    const converted = unit === 'ac' ? num * HECTARE_TO_ACRE : num;
    const rounded = Number(converted.toFixed(decimals));
    return `${rounded} ${unit}`;
  }
}
