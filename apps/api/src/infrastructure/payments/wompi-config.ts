export interface WompiConfig {
  publicKey: string;
  integritySecret: string;
  eventsSecret: string;
}

export function loadWompiConfig(): WompiConfig {
  return {
    publicKey: process.env.WOMPI_PUBLIC_KEY ?? "",
    integritySecret: process.env.WOMPI_INTEGRITY_SECRET ?? "",
    eventsSecret: process.env.WOMPI_EVENTS_SECRET ?? "",
  };
}
