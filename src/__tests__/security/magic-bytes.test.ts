import { validateMagicBytes, validateAudioFile } from '../../thoughts/capture.validator';

function makeFile(buffer: Buffer, mimetype = 'audio/webm'): Express.Multer.File {
  return {
    fieldname: 'audio',
    originalname: 'test.webm',
    encoding: '7bit',
    mimetype,
    buffer,
    size: buffer.length,
    stream: null as never,
    destination: '',
    filename: '',
    path: '',
  };
}

describe('validateMagicBytes', () => {
  it('accepts a WebM file (EBML magic bytes)', () => {
    const buf = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]);
    expect(validateMagicBytes(buf)).toBe(true);
  });

  it('accepts a WAV file (RIFF header)', () => {
    const buf = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x00, 0x01]);
    expect(validateMagicBytes(buf)).toBe(true);
  });

  it('accepts an Ogg file (OggS header)', () => {
    const buf = Buffer.from([0x4f, 0x67, 0x67, 0x53, 0x00, 0x01]);
    expect(validateMagicBytes(buf)).toBe(true);
  });

  it('rejects a file with no matching magic bytes (e.g. JPEG)', () => {
    const buf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    expect(validateMagicBytes(buf)).toBe(false);
  });

  it('rejects a zero-filled buffer', () => {
    const buf = Buffer.alloc(8);
    expect(validateMagicBytes(buf)).toBe(false);
  });

  it('rejects a text file disguised as audio', () => {
    const buf = Buffer.from('Hello, world!');
    expect(validateMagicBytes(buf)).toBe(false);
  });
});

describe('validateAudioFile — magic byte integration', () => {
  it('rejects a JPEG uploaded with audio/webm MIME type', () => {
    const jpegMagic = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const file = makeFile(jpegMagic, 'audio/webm');
    const error = validateAudioFile(file);
    expect(error).not.toBeNull();
    expect(error?.message).toMatch(/does not match/i);
  });

  it('accepts a valid WebM buffer with correct MIME type', () => {
    const webmMagic = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]);
    const file = makeFile(webmMagic, 'audio/webm');
    const error = validateAudioFile(file);
    expect(error).toBeNull();
  });

  it('rejects unsupported MIME type regardless of magic bytes', () => {
    const webmMagic = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
    const file = makeFile(webmMagic, 'audio/x-unknown');
    const error = validateAudioFile(file);
    expect(error).not.toBeNull();
    expect(error?.field).toBe('audio');
  });

  it('rejects SQL injection strings as audio content', () => {
    const sqli = Buffer.from("'; DROP TABLE thoughts; --");
    const file = makeFile(sqli, 'audio/webm');
    const error = validateAudioFile(file);
    expect(error).not.toBeNull();
  });
});
