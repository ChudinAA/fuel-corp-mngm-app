export function capacityTonnesFromM3(volumeM3: number, densityTonnesPerM3: number): number {
  if (
    !Number.isFinite(volumeM3) ||
    !Number.isFinite(densityTonnesPerM3) ||
    volumeM3 <= 0 ||
    densityTonnesPerM3 <= 0
  ) {
    return 0;
  }
  return volumeM3 * densityTonnesPerM3;
}
