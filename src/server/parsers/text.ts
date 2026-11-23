export function parseText(buffer: Buffer, format: 'txt' | 'md') {
    if (!['txt', 'md'].includes(format)) throw new Error('UNSUPPORTED_FORMAT');
    if (buffer.byteLength > 10 * 1024 * 1024) throw new Error('TEXT_TOO_LARGE');
    try {
        return new TextDecoder('utf-8', {fatal: true}).decode(buffer).replace(/\r\n?/g, '\n');
    } catch {
        throw new Error('INVALID_UTF8');
    }
}
