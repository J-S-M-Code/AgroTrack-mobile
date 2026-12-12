export type SpeciesBackend =
  | 'BOVINE'
  | 'BUFFALO'
  | 'SWEEP'
  | 'GOAT'
  | 'PIG'
  | 'HORSE';

export type SexBackend = 'MALE' | 'FEMALE';

export type CategoryAnimalBackend =
  | 'CALF_MALE'
  | 'CALF_FEMALE'
  | 'YOUNG_STEER'
  | 'STEER'
  | 'HEIFER'
  | 'COW'
  | 'BULL'
  | 'MEJ';

export type HealthEventType =
  | 'VACCINATION'
  | 'TREATMENT'
  | 'CHECKUP'
  | 'REPRODUCTION';

export interface Animal {
  id: string;
  caravanaVisual: string;
  caravanaSenasa: string;
  rfid: string;
  cuig: string;
  renspaActual: string;
  caravanaInterna: string;
  loteAsignado: string;
  loteId?: string;
  fincaId?: string;
  fincaNombre?: string;
  collarId?: string;
  collarRfid?: string;
  especie: string;
  raza: string;
  sexo: 'Macho' | 'Hembra';
  categoria: string;
  rawSpecies?: SpeciesBackend;
  rawSex?: SexBackend;
  rawCategory?: CategoryAnimalBackend;
  fechaNacimiento?: Date;
  pesoActual: number;
  active?: boolean;
  isPendingSync?: boolean;
}

export interface AnimalUpsertDto {
  visualCaravan: string;
  caravanSenasa: string;
  livestockKey: string;
  numRENSPA: string;
  internalManagementCaravan?: string;
  species: SpeciesBackend;
  race: string;
  sex: SexBackend;
  category: CategoryAnimalBackend;
  birthdate: string | null;
  currentWeight: number;
  assignedLotId: string | null;
  assignedCollarId?: string | null;
  active?: boolean;
}

export interface HealthEventPayload {
  date: string;
  type: HealthEventType;
  treatment: string;
  numAct: string;
  observation?: string;
  veterinarianId: string;
}

export interface HealthEventRecord extends HealthEventPayload {
  id: string;
  typeLabel: string;
  veterinarianName?: string;
  isPendingSync?: boolean;
}

export const ANIMAL_SPECIES_OPTIONS: { value: SpeciesBackend; label: string }[] = [
  { value: 'BOVINE', label: 'Bovino' },
  { value: 'BUFFALO', label: 'Bubalino' },
  { value: 'SWEEP', label: 'Ovino' },
  { value: 'GOAT', label: 'Caprino' },
  { value: 'PIG', label: 'Porcino' },
  { value: 'HORSE', label: 'Equino' },
];

export const ANIMAL_SEX_OPTIONS: { value: SexBackend; label: 'Macho' | 'Hembra' }[] = [
  { value: 'FEMALE', label: 'Hembra' },
  { value: 'MALE', label: 'Macho' },
];

export const ANIMAL_CATEGORY_OPTIONS: {
  value: CategoryAnimalBackend;
  label: string;
  suggestedSex?: SexBackend;
}[] = [
  { value: 'CALF_FEMALE', label: 'Ternera', suggestedSex: 'FEMALE' },
  { value: 'CALF_MALE', label: 'Ternero', suggestedSex: 'MALE' },
  { value: 'HEIFER', label: 'Vaquillona', suggestedSex: 'FEMALE' },
  { value: 'COW', label: 'Vaca', suggestedSex: 'FEMALE' },
  { value: 'YOUNG_STEER', label: 'Novillito', suggestedSex: 'MALE' },
  { value: 'STEER', label: 'Novillo', suggestedSex: 'MALE' },
  { value: 'MEJ', label: 'Torito (MEJ)', suggestedSex: 'MALE' },
  { value: 'BULL', label: 'Toro', suggestedSex: 'MALE' },
];

export const HEALTH_EVENT_TYPE_OPTIONS: { value: HealthEventType; label: string }[] = [
  { value: 'VACCINATION', label: 'Vacunación' },
  { value: 'TREATMENT', label: 'Tratamiento' },
  { value: 'CHECKUP', label: 'Control Clínico' },
  { value: 'REPRODUCTION', label: 'Reproducción' },
];

export const COMMON_BOVINE_RACES: string[] = [
  'Aberdeen Angus',
  'Hereford',
  'Braford',
  'Brangus',
  'Brahman',
  'Holando Argentino',
  'Limousin',
  'Criolla',
];

export function mapSpeciesToSpanish(species: string): string {
  const mapSpecies: Record<string, string> = {
    BOVINE: 'Bovino',
    BUFFALO: 'Bubalino',
    SWEEP: 'Ovino',
    SHEEP: 'Ovino',
    GOAT: 'Caprino',
    PIG: 'Porcino',
    HORSE: 'Equino',
  };
  return mapSpecies[species] || species || 'Bovino';
}

export function normalizeSpeciesBackend(species: string): SpeciesBackend {
  if (species === 'SHEEP' || species === 'Ovino') return 'SWEEP';
  const found = ANIMAL_SPECIES_OPTIONS.find(
    (opt) => opt.value === species || opt.label === species
  );
  return found ? found.value : 'BOVINE';
}

export function mapCategoryToSpanish(category: string): string {
  const mapCategory: Record<string, string> = {
    CALF_MALE: 'Ternero',
    CALF_FEMALE: 'Ternera',
    YOUNG_STEER: 'Novillito',
    STEER: 'Novillo',
    HEIFER: 'Vaquillona',
    COW: 'Vaca',
    MEJ: 'Torito',
    BULL: 'Toro',
  };
  return mapCategory[category] || category || 'General';
}

export function normalizeCategoryBackend(
  category: string,
  sex: SexBackend = 'FEMALE'
): CategoryAnimalBackend {
  if (category === 'Ternero/a') {
    return sex === 'MALE' ? 'CALF_MALE' : 'CALF_FEMALE';
  }
  const found = ANIMAL_CATEGORY_OPTIONS.find(
    (opt) =>
      opt.value === category ||
      opt.label === category ||
      (opt.value === 'MEJ' && category === 'Torito')
  );
  return found ? found.value : 'COW';
}

export function mapHealthEventTypeToSpanish(type: HealthEventType | string): string {
  const found = HEALTH_EVENT_TYPE_OPTIONS.find((opt) => opt.value === type);
  return found ? found.label : String(type || 'Evento Sanitario');
}
