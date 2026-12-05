import { createHmac, randomBytes } from "node:crypto";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "@plantboy/protocol";

function hmac(key: string, domain: string, value: string): string {
  return createHmac("sha256", key).update(domain).update("\u0000").update(value).digest("base64url");
}

/** Draws from the 24-symbol unambiguous alphabet without modulo bias. */
export function createRoomCode(): string {
  const characters: string[] = [];
  const alphabetLength = ROOM_CODE_ALPHABET.length;
  const acceptanceBound = 256 - (256 % alphabetLength);
  while (characters.length < ROOM_CODE_LENGTH) {
    for (const byte of randomBytes(32)) {
      if (byte >= acceptanceBound) {
        continue;
      }
      const character = ROOM_CODE_ALPHABET[byte % alphabetLength];
      if (character !== undefined) {
        characters.push(character);
      }
      if (characters.length === ROOM_CODE_LENGTH) {
        break;
      }
    }
  }
  return characters.join("");
}

/** Opaque, browser-stored 128-bit reconnect key. It is never persisted or logged in raw form. */
export function createPlayerResumeKey(): string {
  return randomBytes(16).toString("base64url");
}

export function createInternalRoomId(): string {
  return randomBytes(16).toString("hex");
}

export function keyedHash(privacyKey: string, domain: string, rawValue: string): string {
  return hmac(privacyKey, domain, rawValue);
}

export function roomCodeHash(privacyKey: string, roomCode: string): string {
  return hmac(privacyKey, "room-code-v1", roomCode);
}

export function playerKeyHash(privacyKey: string, playerKey: string): string {
  return hmac(privacyKey, "player-key-v1", playerKey);
}

export function internalRoomHash(privacyKey: string, roomId: string): string {
  return hmac(privacyKey, "room-internal-v1", roomId);
}

export function rotatingIpHash(privacyKey: string, ipAddress: string, now = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return hmac(privacyKey, `ip-v1:${day}`, ipAddress);
}
