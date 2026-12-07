// Shim: no platform analyst roster in the LMS (called by a mount effect of the compare page).
export async function getPlatformAnalystNames(): Promise<string[]> {
  return [];
}
