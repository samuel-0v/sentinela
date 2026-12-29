// The player gets a byte reader, never a bearer token or an authenticated URL.
const PAGE = 512 * 1024;
const END = -1048576;
export class RangeSource {
  constructor(size, fetchPart, signal, chunk = PAGE) {
    this.size = size;
    this.fetchPart = fetchPart;
    this.signal = signal;
    this.chunk = chunk;
    this.cache = new Map();
  }
  async part(index) {
    if (this.signal.aborted) throw new DOMException('Cancelado', 'AbortError');
    if (this.cache.has(index)) {
      const cached = this.cache.get(index);
      this.cache.delete(index);
      this.cache.set(index, cached);
      return cached;
    }
    const start = index * this.chunk;
    const end = Math.min(this.size, start + this.chunk) - 1;
    const pending = this.fetchPart(start, end, this.signal).then(async res => {
      if (res.status !== 206) {
        await res.body?.cancel();
        throw Error(res.status === 200 ? 'no-range' : String(res.status));
      }
      // Google may not expose Content-Range to JS on a cross-origin response.
      const range = res.headers.get('Content-Range');
      if (range && range !== 'bytes ' + start + '-' + end + '/' + this.size) throw Error('range');
      const data = new Uint8Array(await res.arrayBuffer());
      if (data.length !== end - start + 1) throw Error('short');
      return data;
    });
    this.cache.set(index,pending);
    if (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value);
    try { return await pending; }
    catch (e) { this.cache.delete(index); throw e; }
  }
  loader(AV, fail) {
    const source = this;
    let cursor = 0;
    return new class extends AV.IOLoader.CustomIOLoader {
      get ext() { return 'mkv'; }
      get flags() { return 1; }
      async open() { cursor = 0; return 0; }
      async size() { return BigInt(source.size); }
      async seek(pos) {
        const offset = Number(pos);
        if (!Number.isSafeInteger(offset) || offset < 0 || offset > source.size) return -1;
        cursor = offset;
        return 0;
      }
      async read(buffer) {
        if (cursor >= source.size || source.signal.aborted) return END;
        try {
          const at = cursor;
          const page = await source.part(Math.floor(at / source.chunk));
          if (source.signal.aborted) return END;
          const offset = at % source.chunk;
          const bytes = page.subarray(offset, offset + buffer.length);
          buffer.set(bytes);
          cursor += bytes.length;
          return bytes.length;
        } catch (error) {
          if (!source.signal.aborted) fail(error);
          return END;
        }
      }
    }();
  }
}
