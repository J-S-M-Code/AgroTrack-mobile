export interface ClimaFinca {
  temperatura: number;
  condicion: string;
  iconoUrl: string;
  viento: number;
  humedad: number;
}

export interface Finca {
  id: string;
  name: string;
  location?: string;
  lat?: number;
  lon?: number;
  polygon?: any;
  imageUrl?: string;
  myRole?: string;
  createdAt?: string;
  updatedAt?: string;
  clima?: ClimaFinca;
  companyName?: string;
  cuit?: string;
  numberRENAPSA?: string;
  productiveOrientation?: string;
  surface?: number;
}
