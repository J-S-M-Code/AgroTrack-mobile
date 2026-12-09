export type LotType =
  | 'PASTURE'
  | 'WATER_ZONE'
  | 'HANDLING_PEN'
  | 'FEEDING_ZONE'
  | 'AGRICULTURAL'
  | 'RESERVE';

export type LotMainCategory = 'LIVESTOCK' | 'AGRICULTURAL' | 'RESERVE';

export type SoilType =
  | 'SANDY'
  | 'CLAYEY'
  | 'SILTY'
  | 'LOAMY'
  | 'SANDY_LOAM'
  | 'CLAY_LOAM'
  | 'UNKNOWN';

export type LotState = 'ACTIVE' | 'INACTIVE';

export interface GeoJsonPolygon {
  type: 'Polygon';
  coordinates: number[][][];
}

export interface LotUpsertDto {
  farmId?: string;
  name: string;
  hectares: number;
  soilType: SoilType | string;
  type: LotType | string;
  description?: string;
  state?: LotState | string;
  polygonLimit: GeoJsonPolygon;
}

export interface Lot {
  id: string;
  farmId?: string;
  name: string;
  area?: number;
  hectares?: number;
  type?: LotType | string;
  soilType?: SoilType | string;
  description?: string;
  state?: LotState | string;
  polygon: [number, number][] | any;
  createdAt?: string;
  updatedAt?: string;
  isPendingSync?: boolean;
}

export const LIVESTOCK_LOT_TYPES: LotType[] = [
  'PASTURE',
  'WATER_ZONE',
  'HANDLING_PEN',
  'FEEDING_ZONE',
];

export const LOT_TYPE_LABELS: Record<string, string> = {
  PASTURE: 'Pastura / Potrero',
  WATER_ZONE: 'Zona de Bebederos',
  HANDLING_PEN: 'Corral de Manejo',
  FEEDING_ZONE: 'Zona de Alimentación',
  AGRICULTURAL: 'Agrícola',
  RESERVE: 'Reserva / Bosque Nativo',
};

export const SOIL_TYPE_LABELS: Record<string, string> = {
  UNKNOWN: 'No especificado',
  SANDY: 'Arenoso',
  CLAYEY: 'Arcilloso',
  SILTY: 'Limoso',
  LOAMY: 'Franco',
  SANDY_LOAM: 'Franco-Arenoso',
  CLAY_LOAM: 'Franco-Arcilloso',
};

export const SOIL_TYPE_OPTIONS: Array<{ value: SoilType; label: string }> = [
  { value: 'UNKNOWN', label: 'No especificado (Desconocido)' },
  { value: 'CLAYEY', label: 'Arcilloso' },
  { value: 'SANDY', label: 'Arenoso' },
  { value: 'SILTY', label: 'Limoso' },
  { value: 'LOAMY', label: 'Franco' },
  { value: 'SANDY_LOAM', label: 'Franco-Arenoso' },
  { value: 'CLAY_LOAM', label: 'Franco-Arcilloso' },
];

export function getLotTypeLabel(type?: string): string {
  if (!type) return 'Sin definir';
  return LOT_TYPE_LABELS[type] || type;
}

export function getSoilTypeLabel(soil?: string): string {
  if (!soil) return SOIL_TYPE_LABELS['UNKNOWN'];
  return SOIL_TYPE_LABELS[soil] || soil;
}

export function getLotColorByType(type?: string): { border: string; fill: string } {
  switch (type) {
    case 'WATER_ZONE':
      return { border: '#1e88e5', fill: '#42a5f5' };
    case 'HANDLING_PEN':
      return { border: '#6d4c41', fill: '#8d6e63' };
    case 'FEEDING_ZONE':
      return { border: '#ffb300', fill: '#ffca28' };
    case 'AGRICULTURAL':
      return { border: '#43a047', fill: '#66bb6a' };
    case 'RESERVE':
      return { border: '#2e7d32', fill: '#388e3c' };
    case 'PASTURE':
    default:
      return { border: '#fbd350', fill: '#0d8a5c' };
  }
}

export function calculatePolygonHectares(
  latlngs: Array<{ lat: number; lng: number }>
): number {
  if (!latlngs || latlngs.length < 3) return 0;
  let area = 0;
  const radius = 6378137;
  for (let i = 0; i < latlngs.length; i++) {
    const p1 = latlngs[i];
    const p2 = latlngs[(i + 1) % latlngs.length];
    const lon1 = (p1.lng * Math.PI) / 180;
    const lat1 = (p1.lat * Math.PI) / 180;
    const lon2 = (p2.lng * Math.PI) / 180;
    const lat2 = (p2.lat * Math.PI) / 180;
    area += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2));
  }
  return Math.abs((area * radius * radius) / 2.0) / 10000.0;
}

export function createCirclePolygonCoords(
  centerLat: number,
  centerLng: number,
  radiusInMeters: number,
  points = 64
): Array<{ lat: number; lng: number }> {
  const coords: Array<{ lat: number; lng: number }> = [];
  const earthRadius = 6378137;
  const lat = (centerLat * Math.PI) / 180;
  const lng = (centerLng * Math.PI) / 180;
  const d = radiusInMeters / earthRadius;

  for (let i = 0; i < points; i++) {
    const angle = (Math.PI * 2 * i) / points;
    const ptLat = Math.asin(
      Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(angle)
    );
    const ptLng =
      lng +
      Math.atan2(
        Math.sin(angle) * Math.sin(d) * Math.cos(lat),
        Math.cos(d) - Math.sin(lat) * Math.sin(ptLat)
      );
    coords.push({
      lat: (ptLat * 180) / Math.PI,
      lng: (ptLng * 180) / Math.PI,
    });
  }
  return coords;
}
