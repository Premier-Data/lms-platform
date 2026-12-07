// Shim: direct messages are not wired into these pages (patch P-h hides the only caller).
import { NotSupportedInLms } from "./http";

export async function findUserByAnalystName(_name: string): Promise<{ id: string } | null> {
  throw new NotSupportedInLms("Messaging");
}

export async function getOrCreateDirectConversation(..._args: unknown[]): Promise<string> {
  throw new NotSupportedInLms("Messaging");
}
