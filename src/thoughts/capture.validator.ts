import { z } from "zod";

/**
 * Magic byte signatures for permitted audio container formats.
 *
 * Validates file content rather than relying solely on MIME type or
 * file extension (both can be spoofed by an attacker). Each entry maps
 * an offset into the buffer to the expected byte sequence at that offset.
 */
const AUDIO_MAGIC_BYTES: Array<{ offset: number; bytes: number[] }> = [
  // WebM / Matroska (EBML header)  — 0x1A 45 DF A3
  { offset: 0, bytes: [0x1a, 0x45, 0xdf, 0xa3] },
  // WAV — "RIFF" (52 49 46 46)
  { offset: 0, bytes: [0x52, 0x49, 0x46, 0x46] },
  // MP4 / M4A — ftyp box at offset 4  (66 74 79 70)
  { offset: 4, bytes: [0x66, 0x74, 0x79, 0x70] },
  // MPEG audio — sync word 0xFF 0xFB / 0xFF 0xF3 / 0xFF 0xF2
  { offset: 0, bytes: [0xff, 0xfb] },
  { offset: 0, bytes: [0xff, 0xf3] },
  { offset: 0, bytes: [0xff, 0xf2] },
  // Ogg — "OggS" (4F 67 67 53)
  { offset: 0, bytes: [0x4f, 0x67, 0x67, 0x53] },
];

export function validateMagicBytes(buffer: Buffer): boolean {
  for (const sig of AUDIO_MAGIC_BYTES) {
    const slice = buffer.slice(sig.offset, sig.offset + sig.bytes.length);
    if (slice.length === sig.bytes.length && sig.bytes.every((b, i) => slice[i] === b)) {
      return true;
    }
  }
  return false;
}

export const ALLOWED_AUDIO_MIMES = [
  "audio/webm",
  "audio/wav",
  "audio/wave",
  "audio/x-wav",
  "audio/mp4",
  "audio/mpeg",
  "audio/ogg",
];

export const MAX_AUDIO_SIZE_BYTES = 25 * 1024 * 1024; // 25MB

export const textCaptureSchema = z.object({
  text: z
    .string()
    .min(1, "Text cannot be empty")
    .max(50000, "Text exceeds maximum length of 50,000 characters"),
});

export interface AudioValidationError {
  field: string;
  message: string;
}

export const validateAudioFile = (
  file: Express.Multer.File | undefined
): AudioValidationError | null => {
  if (!file) {
    return { field: "audio", message: "Audio file is required" };
  }

  if (file.size > MAX_AUDIO_SIZE_BYTES) {
    return {
      field: "audio",
      message: `File size ${(file.size / (1024 * 1024)).toFixed(1)}MB exceeds maximum of 25MB`,
    };
  }

  if (!ALLOWED_AUDIO_MIMES.includes(file.mimetype)) {
    return {
      field: "audio",
      message: `Invalid audio format '${file.mimetype}'. Accepted: webm, wav, mp4, mpeg`,
    };
  }

  if (file.buffer && file.buffer.length >= 4 && !validateMagicBytes(file.buffer)) {
    return {
      field: "audio",
      message: "File content does not match a supported audio format",
    };
  }

  return null;
};
