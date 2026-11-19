export interface WompiConfig {
  publicKey: string;
  integritySecret: string;
  eventsSecret: string;
  /** Base de la API REST de Wompi, p.ej. https://sandbox.wompi.co/v1 */
  apiBaseUrl: string;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required (see docs/33-pagos-wompi.md)`);
  return value;
}

// El ambiente lo determina el prefijo de la llave pública (pub_test_ vs
// pub_prod_), igual que hace el widget -- así no hay una segunda variable
// que pueda quedar desalineada con las llaves.
export function wompiApiBaseUrl(publicKey: string): string {
  return publicKey.startsWith("pub_prod_") ? "https://production.wompi.co/v1" : "https://sandbox.wompi.co/v1";
}

export function loadWompiConfig(): WompiConfig {
  const publicKey = required("WOMPI_PUBLIC_KEY");
  return {
    publicKey,
    integritySecret: required("WOMPI_INTEGRITY_SECRET"),
    eventsSecret: required("WOMPI_EVENTS_SECRET"),
    apiBaseUrl: wompiApiBaseUrl(publicKey),
  };
}
