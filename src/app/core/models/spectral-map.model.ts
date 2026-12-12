export type SpectralIndexType =
  | 'NDVI'
  | 'GNDVI'
  | 'OSAVI'
  | 'NDRE'
  | 'LCI'
  | 'RGB';

export type MapStatus = 'PENDING' | 'PROCESSING' | 'READY' | 'ERROR';

export interface SpectralMapUpdateDto {
  cloudCoverPercentage?: number;
  resolutionGSD?: number | null;
  meanIndexValue?: number | null;
  description?: string;
}

export interface SpectralMap {
  idMap?: string;
  minioRawPath: string;
  tilesBaseUrl?: string;
  flightDate: string;
  indexType: SpectralIndexType;
  cloudCoverPercentage?: number;
  resolutionGSD?: number;
  meanIndexValue?: number;
  description?: string;
  mapStatus?: MapStatus;
  isPendingSync?: boolean;
}

export const SPECTRAL_INDEX_OPTIONS: SpectralIndexType[] = [
  'NDVI',
  'GNDVI',
  'OSAVI',
  'NDRE',
  'LCI',
  'RGB',
];

export function getMapStatusLabel(status?: string): string {
  switch (status) {
    case 'READY':
      return 'Listo';
    case 'PROCESSING':
      return 'Procesando';
    case 'PENDING':
      return 'Pendiente';
    case 'ERROR':
      return 'Error';
    default:
      return status || 'Pendiente';
  }
}

export function getIndexDescription(index?: string): string {
  switch (index) {
    case 'NDVI':
      return 'Vigor Vegetativo (NDVI)';
    case 'GNDVI':
      return 'Vigor Verde / Clorofila (GNDVI)';
    case 'OSAVI':
      return 'Suelo Ajustado (OSAVI)';
    case 'NDRE':
      return 'Borde Rojo / Estrés (NDRE)';
    case 'LCI':
      return 'Contenido de Clorofila (LCI)';
    case 'RGB':
      return 'Ortomosaico Real (RGB)';
    default:
      return index || 'Índice Espectral';
  }
}

export function resolveSpectralTilesUrl(
  minioBaseUrl: string,
  tilesBaseUrl: string
): string {
  const cleanTileBase = (tilesBaseUrl || '')
    .replace(/^https?:\/\/[^/]+\/devstoreaccount1\/agrotrack-files\/?/i, '')
    .replace(/^\/+/, '');
  const baseWithSlash = minioBaseUrl.endsWith('/')
    ? minioBaseUrl
    : `${minioBaseUrl}/`;
  const normalizedBase = cleanTileBase.endsWith('/') || cleanTileBase === ''
    ? cleanTileBase
    : `${cleanTileBase}/`;
  let tileUrl = `${baseWithSlash}${normalizedBase}{z}/{x}/{y}.png`;
  if (tileUrl.includes('azurite-azuretest')) {
    tileUrl = tileUrl.replace('azurite-azuretest', 'localhost');
  }
  return tileUrl;
}
