/**
 * Conversión saldo <-> energía a partir de la tarifa del sitio. Trunca
 * siempre, nunca redondea hacia arriba — mismo principio que el
 * truncamiento del allocator del firmware (firmware/central/core/allocator.py):
 * errar solo hacia el lado seguro (menos cuota/costo, nunca más).
 */

export function quotaWhFor(balanceCents: number, pricePerKwhCents: number): number {
  return Math.floor((balanceCents * 1000) / pricePerKwhCents);
}

export function costCentsFor(energyWh: number, pricePerKwhCents: number): number {
  return Math.floor((energyWh * pricePerKwhCents) / 1000);
}
