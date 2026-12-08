// Fetches a vendor's icon ONCE and saves a copy under public/logos/, so the
// site can show it without any visitor's browser calling a third party.
//
// Until November 2026 every vendor logo was an <img> pointing at Google's
// favicon service, so each visitor's browser told Google which page of a
// privacy site it was on. The pictures are the same ones. They are now copies
// this site serves itself.
//
// Usage:
//   node scripts/fetch-vendor-logos.mjs openai.com anthropic.com
//   node scripts/fetch-vendor-logos.mjs --out some/other/folder openai.com
//
// For each domain it asks Google's favicon service for the 64px icon (the
// request the site used to make from every visitor's browser), checks that the
// answer is one complete PNG or JPEG and nothing else, and writes:
//   public/logos/<domain>.png    (.jpg for the few icons Google serves as JPEG)
//   public/logos/sources.json    where each file came from, when, its SHA-256
//
// Then point the entry's logo_url at /logos/<file>, in src/data/models.ts and
// in the models table. test/vendor-logos.test.ts fails the build if a file
// and its record disagree, or if the bundled data names a picture that is not
// in the folder.
//
// This script is the only thing that calls Google, and only when a person runs
// it. Nothing in the build, the weekly scan or the site does.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crc32, inflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const LOGO_DIR = join(__dirname, '..', 'public', 'logos');
export const SOURCES_FILE = 'sources.json';

/** The size the site asks for. Google answers with this or the nearest it has. */
export const ICON_SIZE = 64;
/** Far above any real icon (the largest fetched so far is under 8 KB). */
export const MAX_BYTES = 32 * 1024;

/**
 * A plain host name: lower-case labels joined by dots. It becomes a file name
 * and part of a URL, so nothing else is let through (no slash, no "..", no
 * query string).
 */
export const DOMAIN = /^(?=.{4,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** What a logo_url that points at one of these files looks like. */
export const LOGO_PATH = /^\/logos\/([a-z0-9.-]+\.(?:png|jpg))$/;

export const sourceUrl = (domain) => `https://www.google.com/s2/favicons?domain=${domain}&sz=${ICON_SIZE}`;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Chunks that decide how the picture is drawn. Anything else (text, dates,
// EXIF, animation frames, private chunks) has no business in a 64px icon, and
// the file is refused, not quietly kept.
const ALLOWED_CHUNKS = new Set([
    'IHDR', 'PLTE', 'IDAT', 'IEND',
    'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'pHYs',
]);

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Bytes of filtered image data a PNG of this shape inflates to. */
function expectedRawLength({ width, height, bitDepth, colourType, interlace }) {
    const bitsPerPixel = CHANNELS[colourType] * bitDepth;
    const rows = (w, h) => (w > 0 && h > 0 ? h * (1 + Math.ceil((w * bitsPerPixel) / 8)) : 0);
    if (interlace === 0) return rows(width, height);
    // Adam7: seven reduced images, each with its own rows.
    const passes = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
    return passes.reduce((total, [x0, y0, dx, dy]) => (
        total + rows(Math.ceil((width - x0) / dx), Math.ceil((height - y0) / dy))
    ), 0);
}

/**
 * Read a PNG from start to finish and say what it is, or throw with the reason
 * it is not acceptable.
 *
 * "Complete PNG and nothing else" means: the signature, a valid IHDR first,
 * every chunk's checksum correct, only chunk types an icon needs, image data
 * that inflates to exactly the size the header promises, IEND last, and not one
 * byte after it. That rules out a truncated download, an HTML error page saved
 * as .png, and a file with something else appended to it.
 */
export function inspectPng(bytes) {
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    if (buf.length < PNG_SIGNATURE.length || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
        throw new Error('not a PNG (wrong signature)');
    }

    const chunks = [];
    const idat = [];
    let header = null;
    let offset = 8;
    let ended = false;

    while (offset < buf.length) {
        if (ended) throw new Error('data after the end of the image');
        if (offset + 12 > buf.length) throw new Error('cut off in the middle of a chunk');
        const length = buf.readUInt32BE(offset);
        const type = buf.toString('latin1', offset + 4, offset + 8);
        const dataEnd = offset + 8 + length;
        if (dataEnd + 4 > buf.length) throw new Error(`chunk ${JSON.stringify(type)} runs past the end of the file`);
        if (!ALLOWED_CHUNKS.has(type)) throw new Error(`unexpected chunk ${JSON.stringify(type)}`);
        if (crc32(buf.subarray(offset + 4, dataEnd)) !== buf.readUInt32BE(dataEnd)) {
            throw new Error(`chunk ${type} fails its checksum`);
        }
        const data = buf.subarray(offset + 8, dataEnd);

        if (chunks.length === 0) {
            if (type !== 'IHDR' || length !== 13) throw new Error('does not start with a valid IHDR chunk');
            header = {
                width: data.readUInt32BE(0),
                height: data.readUInt32BE(4),
                bitDepth: data[8],
                colourType: data[9],
                interlace: data[12],
            };
            if (!(header.colourType in CHANNELS) || ![1, 2, 4, 8, 16].includes(header.bitDepth)
                || data[10] !== 0 || data[11] !== 0 || header.interlace > 1) {
                throw new Error('IHDR describes a kind of PNG that does not exist');
            }
            if (header.width < 1 || header.height < 1 || header.width > 4096 || header.height > 4096) {
                throw new Error(`implausible size ${header.width}x${header.height}`);
            }
        } else if (type === 'IHDR') {
            throw new Error('more than one IHDR chunk');
        }
        if (type === 'IDAT') idat.push(data);
        if (type === 'IEND') ended = true;

        chunks.push(type);
        offset = dataEnd + 4;
    }

    if (!header) throw new Error('no chunks');
    if (!ended) throw new Error('no IEND chunk: the file is cut short');
    if (idat.length === 0) throw new Error('no image data');

    const expected = expectedRawLength(header);
    let raw;
    try {
        // maxOutputLength: a tiny file that claims to inflate to gigabytes stops here.
        raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected + 1 });
    } catch (err) {
        throw new Error(`image data does not decompress (${err.code ?? err.message})`);
    }
    if (raw.length !== expected) {
        throw new Error(`image data is ${raw.length} bytes, the header promises ${expected}`);
    }

    return { ...header, chunks };
}

// The segments a plain baseline JPEG is made of. No EXIF, no comments, no
// colour profiles: Google's service does not send them, and an icon needs none.
const JPEG_SEGMENTS = { 0xe0: 'APP0', 0xdb: 'DQT', 0xc0: 'SOF0', 0xc4: 'DHT', 0xdd: 'DRI', 0xda: 'SOS' };

/**
 * The same job as inspectPng, for the few icons Google serves as JPEG.
 *
 * A JPEG has no checksums, so this cannot prove the picture decodes. It does
 * prove the file is laid out as one baseline JPEG from the first byte to the
 * last: start-of-image, a JFIF header, only the segment types above, exactly
 * one frame, image data, the end-of-image marker, and nothing after it.
 */
export function inspectJpeg(bytes) {
    const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('not a JPEG (wrong signature)');

    const segments = [];
    let frame = null;
    let offset = 2;

    for (;;) {
        if (offset + 2 > buf.length) throw new Error('no end-of-image marker: the file is cut short');
        if (buf[offset] !== 0xff) throw new Error('expected a segment marker');
        const marker = buf[offset + 1];
        offset += 2;
        if (marker === 0xd9) {
            if (offset !== buf.length) throw new Error('data after the end of the image');
            break;
        }
        const name = JPEG_SEGMENTS[marker];
        if (!name) throw new Error(`unexpected segment 0xff${marker.toString(16)}`);
        if (offset + 2 > buf.length) throw new Error(`segment ${name} is cut short`);
        const length = buf.readUInt16BE(offset);
        if (length < 2 || offset + length > buf.length) throw new Error(`segment ${name} runs past the end of the file`);

        if (segments.length === 0 && (name !== 'APP0' || buf.toString('latin1', offset + 2, offset + 7) !== 'JFIF\0')) {
            throw new Error('does not start with a JFIF header');
        }
        if (name === 'SOF0') {
            if (frame) throw new Error('more than one frame');
            if (length < 8) throw new Error('frame header is too short');
            frame = { height: buf.readUInt16BE(offset + 3), width: buf.readUInt16BE(offset + 5) };
            if (frame.width < 1 || frame.height < 1) throw new Error(`implausible size ${frame.width}x${frame.height}`);
        }
        segments.push(name);
        offset += length;

        if (name === 'SOS') {
            if (!frame) throw new Error('image data before the frame header');
            // The compressed picture runs up to the next real marker. Inside it,
            // FF 00 is an ordinary FF byte and FF D0-D7 are restart points.
            for (;;) {
                const at = buf.indexOf(0xff, offset);
                if (at === -1 || at + 1 >= buf.length) throw new Error('image data is cut short');
                const next = buf[at + 1];
                if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { offset = at + 2; continue; }
                offset = at;
                break;
            }
        }
    }

    if (!frame) throw new Error('no frame header');
    if (!segments.includes('SOS')) throw new Error('no image data');
    return { ...frame, segments };
}

/**
 * Checks a file is an icon this site should serve, whichever of the two formats
 * it is. Returns the extension the file must carry and its size in pixels.
 */
export function inspectLogo(bytes) {
    if (bytes.length > MAX_BYTES) throw new Error(`${bytes.length} bytes is too large for an icon`);
    const isJpeg = bytes.length > 1 && bytes[0] === 0xff && bytes[1] === 0xd8;
    const { width, height } = isJpeg ? inspectJpeg(bytes) : inspectPng(bytes);
    // Not required to be square: a couple of real icons are a pixel off, and the
    // pages scale to fit either way.
    if (width > ICON_SIZE || height > ICON_SIZE) {
        throw new Error(`${width}x${height} is larger than the ${ICON_SIZE}px asked for`);
    }
    return { ext: isJpeg ? 'jpg' : 'png', width, height };
}

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function readSources(dir = LOGO_DIR) {
    const file = join(dir, SOURCES_FILE);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

/** One file per line, sorted, so a diff shows exactly which icons changed. */
export function formatSources(sources) {
    const lines = Object.keys(sources).sort().map(
        (name) => `  ${JSON.stringify(name)}: ${JSON.stringify(sources[name]).replace(/([,:])(?=")/g, '$1 ').replace(/":(?=\d)/g, '": ')}`,
    );
    return `{\n${lines.join(',\n')}\n}\n`;
}

async function fetchLogo(domain) {
    const url = sourceUrl(domain);
    const response = await fetch(url, {
        redirect: 'follow',
        // A generic name on purpose: nothing about this project goes to Google.
        headers: { 'User-Agent': 'favicon-fetch/1.0', Accept: 'image/png,image/jpeg' },
        signal: AbortSignal.timeout(20_000),
    });
    // With no icon on file Google answers 404 and a generic globe. That globe is
    // not the vendor's logo, so it is not saved: the entry keeps its letter tile.
    if (response.status === 404) throw new Error('Google has no icon for this domain (it answered 404)');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const type = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const bytes = Buffer.from(await response.arrayBuffer());
    const icon = inspectLogo(bytes);
    // The header and the bytes must tell the same story.
    if (type !== (icon.ext === 'jpg' ? 'image/jpeg' : 'image/png')) {
        throw new Error(`the file is a ${icon.ext} but it was sent as ${type || 'no content type'}`);
    }
    return { bytes, icon, url };
}

async function main(argv) {
    const args = [...argv];
    let outDir = LOGO_DIR;
    const outFlag = args.indexOf('--out');
    if (outFlag !== -1) {
        const [, value] = args.splice(outFlag, 2);
        if (!value) throw new Error('--out needs a folder');
        outDir = resolve(value);
    }
    const domains = [...new Set(args)];
    if (domains.length === 0) {
        console.error('Usage: node scripts/fetch-vendor-logos.mjs [--out <folder>] <domain> [<domain> ...]');
        return 2;
    }
    const bad = domains.filter((d) => !DOMAIN.test(d));
    if (bad.length) {
        console.error(`Not a plain lower-case domain name: ${bad.join(', ')}`);
        return 2;
    }

    mkdirSync(outDir, { recursive: true });
    const sources = readSources(outDir);
    const today = new Date().toISOString().slice(0, 10);
    const failed = [];

    for (const domain of domains) {
        try {
            const { bytes, icon, url } = await fetchLogo(domain);
            const name = `${domain}.${icon.ext}`;
            const other = `${domain}.${icon.ext === 'jpg' ? 'png' : 'jpg'}`;
            if (sources[other]) {
                // One picture per domain. Changing format would leave every
                // logo_url that names the old file pointing at a stale copy.
                throw new Error(`Google now serves a ${icon.ext}, but ${other} is on file. Remove it and its record first, then update each logo_url`);
            }
            const hash = sha256(bytes);
            const before = sources[name]?.sha256;
            writeFileSync(join(outDir, name), bytes);
            sources[name] = {
                source: url,
                // Keep the first date if the picture has not changed since.
                fetched: before === hash ? sources[name].fetched : today,
                width: icon.width,
                height: icon.height,
                bytes: bytes.length,
                sha256: hash,
            };
            const note = before === undefined ? 'saved' : before === hash ? 'unchanged' : 'UPDATED (the picture changed)';
            console.log(`${name.padEnd(34)} ${`${icon.width}x${icon.height}`.padStart(5)} ${String(bytes.length).padStart(6)} bytes  ${note}`);
        } catch (err) {
            failed.push(domain);
            console.error(`${domain.padEnd(34)} NOT SAVED: ${err.message}`);
        }
        // Be polite: one request at a time with a short pause.
        await new Promise((done) => setTimeout(done, 150));
    }

    writeFileSync(join(outDir, SOURCES_FILE), formatSources(sources));
    if (failed.length) {
        console.error(`\n${failed.length} of ${domains.length} not saved: ${failed.join(', ')}`);
        console.error('Leave those entries without a logo_url. They show the letter tile.');
        return 1;
    }
    return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main(process.argv.slice(2)).then(
        (code) => { process.exitCode = code; },
        (err) => { console.error(err.message); process.exitCode = 2; },
    );
}
