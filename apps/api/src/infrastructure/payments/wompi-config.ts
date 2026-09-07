export interface WompiConfig {
  publicKey: string;
  integritySecret: string;
  eventsSecret: string;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required (see docs/33-pagos-wompi.md)`);
  return value;
}

export function loadWompiConfig(): WompiConfig {
  return {
    publicKey: required("WOMPI_PUBLIC_KEY"),
    integritySecret: required("WOMPI_INTEGRITY_SECRET"),
    eventsSecret: required("WOMPI_EVENTS_SECRET"),
  };
}
