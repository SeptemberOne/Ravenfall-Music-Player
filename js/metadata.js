/* ============================================================================
 * metadata.js — Zero-dependency binary audio metadata & album art parser
 * Supports: MP3 (ID3v2.2/2.3/2.4), FLAC, M4A/MP4, OGG (Vorbis/Opus), WAV
 * Works with both Electron disk paths (via IPC header read) and browser Files.
 * ============================================================================ */
(function (global) {
  'use strict';

  const DEFAULT_PALETTE = {
    glow1: '#1a9fff',
    glow2: '#2a475e',
    accent: '#1a9fff',
    accentRgb: '26, 159, 255'
  };

  function readAscii(view, offset, length) {
    let str = '';
    const end = Math.min(view.byteLength, offset + length);
    for (let i = offset; i < end; i++) str += String.fromCharCode(view.getUint8(i));
    return str;
  }

  function decodeBytes(bytes, encoding) {
    if (!bytes || bytes.length === 0) return '';
    try {
      if (encoding === 1 || encoding === 2) {
        if (encoding === 1 && bytes.length >= 2) {
          if (bytes[0] === 0xff && bytes[1] === 0xfe) {
            return new TextDecoder('utf-16le').decode(bytes.subarray(2)).replace(/\0+$/g, '').trim();
          }
          if (bytes[0] === 0xfe && bytes[1] === 0xff) {
            return new TextDecoder('utf-16be').decode(bytes.subarray(2)).replace(/\0+$/g, '').trim();
          }
        }
        return new TextDecoder(encoding === 2 ? 'utf-16be' : 'utf-16le').decode(bytes).replace(/\0+$/g, '').trim();
      }
      if (encoding === 3) {
        return new TextDecoder('utf-8').decode(bytes).replace(/\0+$/g, '').trim();
      }
      return new TextDecoder('iso-8859-1').decode(bytes).replace(/\0+$/g, '').trim();
    } catch {
      return Array.from(bytes).filter((b) => b !== 0).map((b) => String.fromCharCode(b)).join('').trim();
    }
  }

  function readSynchsafe(view, offset) {
    return (
      ((view.getUint8(offset) & 0x7f) << 21) |
      ((view.getUint8(offset + 1) & 0x7f) << 14) |
      ((view.getUint8(offset + 2) & 0x7f) << 7) |
      (view.getUint8(offset + 3) & 0x7f)
    );
  }

  function cleanGenre(raw) {
    return raw ? raw.replace(/^\(\d+\)\s*/, '').trim() : '';
  }

  function parseFilenameFallback(filename) {
    const base = (filename || 'Unknown Track').replace(/\.[^/.]+$/, '').replace(/_/g, ' ').trim();
    const match = base.match(/^(.+?)\s*[-–—]\s*(.+)$/);
    if (match) return { artist: match[1].trim(), title: match[2].trim() };
    return { title: base, artist: 'Unknown Artist' };
  }

  function bytesToDataOrObjectUrl(bytes, mime) {
    if (!bytes || bytes.length < 16) return null;
    try {
      const safeMime = mime && mime.startsWith('image/') ? mime : 'image/jpeg';
      return URL.createObjectURL(new Blob([bytes], { type: safeMime }));
    } catch {
      return null;
    }
  }

  function findNull(bytes, start, isWide) {
    if (isWide) {
      for (let i = start; i + 1 < bytes.length; i += 2) {
        if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
      }
      return -1;
    }
    for (let i = start; i < bytes.length; i++) {
      if (bytes[i] === 0) return i;
    }
    return -1;
  }

  function parseID3v2(buffer) {
    const view = new DataView(buffer);
    if (buffer.byteLength < 10 || readAscii(view, 0, 3) !== 'ID3') return null;

    const version = view.getUint8(3);
    const flags = view.getUint8(5);
    const tagSize = readSynchsafe(view, 6);
    const end = Math.min(buffer.byteLength, 10 + tagSize);
    let offset = 10;

    if ((flags & 0x40) && offset + 4 <= end) {
      const extSize = version === 4 ? readSynchsafe(view, offset) : view.getUint32(offset);
      offset += version === 4 ? extSize : extSize + 4;
    }

    const meta = {};
    const isV22 = version === 2;
    const headerLen = isV22 ? 6 : 10;

    while (offset + headerLen <= end) {
      const id = readAscii(view, offset, isV22 ? 3 : 4);
      if (!/^[A-Z0-9]{3,4}$/.test(id)) break;

      const frameSize = isV22
        ? (view.getUint8(offset + 3) << 16) | (view.getUint8(offset + 4) << 8) | view.getUint8(offset + 5)
        : version === 4
          ? readSynchsafe(view, offset + 4)
          : view.getUint32(offset + 4);

      if (frameSize <= 0 || offset + headerLen + frameSize > buffer.byteLength) break;

      const dataStart = offset + headerLen;
      const payload = new Uint8Array(buffer, dataStart, frameSize);

      if (id === 'TIT2' || id === 'TT2') meta.title = decodeBytes(payload.subarray(1), payload[0]);
      else if (id === 'TPE1' || id === 'TP1') meta.artist = decodeBytes(payload.subarray(1), payload[0]);
      else if (id === 'TALB' || id === 'TAL') meta.album = decodeBytes(payload.subarray(1), payload[0]);
      else if (id === 'TCON' || id === 'TCO') meta.genre = cleanGenre(decodeBytes(payload.subarray(1), payload[0]));
      else if ((id === 'APIC' || id === 'PIC') && !meta.coverUrl) {
        const encoding = payload[0];
        let p = 1;
        let mime = 'image/jpeg';
        if (isV22) {
          const fmt = readAscii(new DataView(buffer, dataStart + p, 3), 0, 3).toUpperCase();
          mime = fmt === 'PNG' ? 'image/png' : 'image/jpeg';
          p += 3;
        } else {
          const mimeEnd = findNull(payload, p, false);
          if (mimeEnd !== -1) {
            mime = decodeBytes(payload.subarray(p, mimeEnd), 0) || 'image/jpeg';
            p = mimeEnd + 1;
          }
        }
        p += 1;
        const isWide = encoding === 1 || encoding === 2;
        const descEnd = findNull(payload, p, isWide);
        if (descEnd !== -1) p = descEnd + (isWide ? 2 : 1);
        if (p < payload.length) {
          meta.coverUrl = bytesToDataOrObjectUrl(payload.subarray(p), mime);
        }
      }

      offset += headerLen + frameSize;
    }

    return meta;
  }

  function parseFlacPicture(bytes) {
    if (bytes.length < 32) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let p = 4;
    const mimeLen = view.getUint32(p); p += 4;
    if (p + mimeLen > bytes.length) return null;
    const mime = decodeBytes(bytes.subarray(p, p + mimeLen), 0) || 'image/jpeg';
    p += mimeLen;
    const descLen = view.getUint32(p); p += 4 + descLen;
    p += 16;
    if (p + 4 > bytes.length) return null;
    const dataLen = view.getUint32(p); p += 4;
    if (p + dataLen > bytes.length) return null;
    return bytesToDataOrObjectUrl(bytes.subarray(p, p + dataLen), mime);
  }

  function parseVorbisComments(bytes, meta) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let p = 0;
    if (p + 4 > bytes.length) return;
    const vendorLen = view.getUint32(p, true);
    p += 4 + vendorLen;
    if (p + 4 > bytes.length) return;
    const count = view.getUint32(p, true);
    p += 4;

    for (let i = 0; i < count && p + 4 <= bytes.length; i++) {
      const len = view.getUint32(p, true); p += 4;
      if (p + len > bytes.length) break;
      const entry = decodeBytes(bytes.subarray(p, p + len), 3); p += len;
      const eq = entry.indexOf('=');
      if (eq === -1) continue;
      const key = entry.slice(0, eq).toUpperCase();
      const val = entry.slice(eq + 1).trim();
      if (key === 'TITLE' && !meta.title) meta.title = val;
      else if (key === 'ARTIST' && !meta.artist) meta.artist = val;
      else if (key === 'ALBUM' && !meta.album) meta.album = val;
      else if (key === 'GENRE' && !meta.genre) meta.genre = val;
      else if (key === 'METADATA_BLOCK_PICTURE' && !meta.coverUrl) {
        try {
          const bin = atob(val);
          const raw = new Uint8Array(bin.length);
          for (let j = 0; j < bin.length; j++) raw[j] = bin.charCodeAt(j);
          meta.coverUrl = parseFlacPicture(raw);
        } catch {}
      }
    }
  }

  function parseFLAC(buffer) {
    const view = new DataView(buffer);
    if (buffer.byteLength < 8 || readAscii(view, 0, 4) !== 'fLaC') return null;
    const meta = {};
    let offset = 4;
    let isLast = false;

    while (!isLast && offset + 4 <= buffer.byteLength) {
      const header = view.getUint8(offset);
      isLast = (header & 0x80) !== 0;
      const blockType = header & 0x7f;
      const blockLen = (view.getUint8(offset + 1) << 16) | (view.getUint8(offset + 2) << 8) | view.getUint8(offset + 3);
      offset += 4;
      if (offset + blockLen > buffer.byteLength) break;
      const blockBytes = new Uint8Array(buffer, offset, blockLen);
      if (blockType === 4) parseVorbisComments(blockBytes, meta);
      else if (blockType === 6 && !meta.coverUrl) meta.coverUrl = parseFlacPicture(blockBytes);
      offset += blockLen;
    }
    return meta;
  }

  function parseOGG(buffer) {
    const bytes = new Uint8Array(buffer);
    const meta = {};
    let startIdx = -1;
    for (let i = 0; i < Math.min(bytes.length - 16, 128000); i++) {
      if (bytes[i] === 0x03 && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x6f && bytes[i + 3] === 0x72 &&
          bytes[i + 4] === 0x62 && bytes[i + 5] === 0x69 && bytes[i + 6] === 0x73) {
        startIdx = i + 7; break;
      }
      if (bytes[i] === 0x4f && bytes[i + 1] === 0x70 && bytes[i + 2] === 0x75 && bytes[i + 3] === 0x73 &&
          bytes[i + 4] === 0x54 && bytes[i + 5] === 0x61 && bytes[i + 6] === 0x67 && bytes[i + 7] === 0x73) {
        startIdx = i + 8; break;
      }
    }
    if (startIdx !== -1) parseVorbisComments(bytes.subarray(startIdx), meta);
    return meta;
  }

  function parseMP4(buffer) {
    const view = new DataView(buffer);
    const meta = {};
    const containers = new Set(['moov', 'udta', 'meta', 'ilst']);
    function walk(start, end) {
      let pos = start;
      while (pos + 8 <= end) {
        let size = view.getUint32(pos);
        const type = readAscii(view, pos + 4, 4);
        if (size === 0) size = end - pos;
        if (size < 8 || pos + size > end) break;
        if (containers.has(type)) {
          walk(type === 'meta' ? pos + 12 : pos + 8, pos + size);
        } else if (['\xa9nam', '\xa9ART', '\xa9alb', '\xa9gen', 'covr'].includes(type)) {
          let sub = pos + 8;
          const atomEnd = pos + size;
          while (sub + 16 <= atomEnd) {
            const subSize = view.getUint32(sub);
            const subType = readAscii(view, sub + 4, 4);
            if (subSize < 16 || sub + subSize > atomEnd) break;
            if (subType === 'data') {
              const flag = view.getUint32(sub + 8);
              const payload = new Uint8Array(buffer, sub + 16, subSize - 16);
              if (type === '\xa9nam') meta.title = decodeBytes(payload, 3);
              else if (type === '\xa9ART') meta.artist = decodeBytes(payload, 3);
              else if (type === '\xa9alb') meta.album = decodeBytes(payload, 3);
              else if (type === '\xa9gen') meta.genre = decodeBytes(payload, 3);
              else if (type === 'covr' && !meta.coverUrl) {
                meta.coverUrl = bytesToDataOrObjectUrl(payload, flag === 14 ? 'image/png' : 'image/jpeg');
              }
            }
            sub += subSize;
          }
        }
        pos += size;
      }
    }
    walk(0, buffer.byteLength);
    return meta;
  }

  function parseWAV(buffer) {
    const view = new DataView(buffer);
    if (buffer.byteLength < 12 || readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') return null;
    const meta = {};
    let pos = 12;
    while (pos + 8 <= buffer.byteLength) {
      const id = readAscii(view, pos, 4);
      const size = view.getUint32(pos + 4, true);
      pos += 8;
      if (id === 'LIST' && pos + 4 <= buffer.byteLength && readAscii(view, pos, 4) === 'INFO') {
        let p = pos + 4;
        const end = Math.min(buffer.byteLength, pos + size);
        while (p + 8 <= end) {
          const subId = readAscii(view, p, 4);
          const subSize = view.getUint32(p + 4, true);
          p += 8;
          if (p + subSize > end) break;
          const text = decodeBytes(new Uint8Array(buffer, p, subSize), 0);
          if (subId === 'INAM') meta.title = text;
          else if (subId === 'IART') meta.artist = text;
          else if (subId === 'IPRD') meta.album = text;
          else if (subId === 'IGNR') meta.genre = text;
          p += subSize + (subSize % 2);
        }
        break;
      }
      pos += size + (size % 2);
    }
    return meta;
  }

  function parseBufferByExt(buffer, ext) {
    if (!buffer) return {};
    const ab = buffer instanceof ArrayBuffer
      ? buffer
      : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    try {
      if (ext === 'mp3') return parseID3v2(ab) || {};
      if (ext === 'flac') return parseFLAC(ab) || {};
      if (ext === 'm4a' || ext === 'mp4' || ext === 'aac') return parseMP4(ab) || {};
      if (ext === 'ogg' || ext === 'opus') return parseOGG(ab) || {};
      if (ext === 'wav') return parseWAV(ab) || {};
      return parseID3v2(ab) || {};
    } catch {
      return {};
    }
  }

  async function parseAudioFile(file) {
    const fallback = parseFilenameFallback(file.name);
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    let parsed = {};
    try {
      const buf = await file.slice(0, Math.min(file.size, 4 * 1024 * 1024)).arrayBuffer();
      parsed = parseBufferByExt(buf, ext);
    } catch {}
    return {
      title: parsed.title || fallback.title,
      artist: parsed.artist || fallback.artist,
      album: parsed.album || '',
      genre: parsed.genre || '',
      format: ext.toUpperCase() || 'AUDIO',
      coverUrl: parsed.coverUrl || null
    };
  }

  async function parseAudioPath(filePath, fileName) {
    const name = fileName || filePath.split(/[\\/]/).pop();
    const fallback = parseFilenameFallback(name);
    const ext = (name.split('.').pop() || '').toLowerCase();
    let parsed = {};
    try {
      if (global.ravenfall && global.ravenfall.readFileHeader) {
        const buf = await global.ravenfall.readFileHeader(filePath, 4 * 1024 * 1024);
        parsed = parseBufferByExt(buf, ext);
      }
    } catch {}
    return {
      title: parsed.title || fallback.title,
      artist: parsed.artist || fallback.artist,
      album: parsed.album || '',
      genre: parsed.genre || '',
      format: ext.toUpperCase() || 'AUDIO',
      coverUrl: parsed.coverUrl || null
    };
  }

  /* ---------------------- Color Extractor ---------------------- */
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return [h * 360, s, l];
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  function extractPaletteFromImage(imgUrl) {
    return new Promise((resolve) => {
      if (!imgUrl) return resolve(DEFAULT_PALETTE);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 48; canvas.height = 48;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, 48, 48);
          const data = ctx.getImageData(0, 0, 48, 48).data;
          const buckets = Array.from({ length: 12 }, () => ({ count: 0, r: 0, g: 0, b: 0, w: 0 }));
          for (let i = 0; i < data.length; i += 4) {
            const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
            if (l < 0.1 || l > 0.92) continue;
            const idx = Math.floor(h / 30) % 12;
            const w = 0.25 + s * 1.4;
            buckets[idx].count++; buckets[idx].w += w;
            buckets[idx].r += data[i] * w; buckets[idx].g += data[i + 1] * w; buckets[idx].b += data[i + 2] * w;
          }
          const ranked = buckets.filter((b) => b.count > 4).sort((a, b) => b.w - a.w);
          if (!ranked.length) return resolve(DEFAULT_PALETTE);

          const [h1, s1] = rgbToHsl(ranked[0].r / ranked[0].w, ranked[0].g / ranked[0].w, ranked[0].b / ranked[0].w);
          const g1 = hslToRgb(h1, Math.min(0.75, Math.max(0.45, s1)), 0.48);
          const h2 = ranked.length > 1
            ? rgbToHsl(ranked[1].r / ranked[1].w, ranked[1].g / ranked[1].w, ranked[1].b / ranked[1].w)[0]
            : (h1 + 45) % 360;
          const g2 = hslToRgb(h2, 0.55, 0.34);

          resolve({
            glow1: rgbToHex(...g1),
            glow2: rgbToHex(...g2),
            accent: rgbToHex(...hslToRgb(h1, Math.min(0.82, Math.max(0.55, s1)), 0.64)),
            accentRgb: `${g1[0]}, ${g1[1]}, ${g1[2]}`
          });
        } catch {
          resolve(DEFAULT_PALETTE);
        }
      };
      img.onerror = () => resolve(DEFAULT_PALETTE);
      img.src = imgUrl;
    });
  }

  global.PulseMetadata = {
    parseAudioFile,
    parseAudioPath,
    extractPaletteFromImage,
    DEFAULT_PALETTE
  };
})(window);
