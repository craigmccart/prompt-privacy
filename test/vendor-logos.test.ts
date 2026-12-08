// vendor-logos.test.ts — vendor logos are files this site serves itself.
// Run: node --test test/vendor-logos.test.ts   (Node strips the types)
//
// Until November 2026 every logo was loaded from Google's favicon service, so
// each visitor's browser told Google which page of a privacy site it was on.
// These tests keep that from coming back through the bundled data, and keep
// the icon folder honest: every file is a complete PNG or JPEG, and every file
// has a record of where it came from that still matches it. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
    DOMAIN, LOGO_DIR, LOGO_PATH, SOURCES_FILE,
    formatSources, inspectJpeg, inspectLogo, inspectPng, readSources, sha256, sourceUrl,
} from '../scripts/fetch-vendor-logos.mjs';
import { models } from '../src/data/models.ts';

const IMAGE = /^([a-z0-9.-]+)\.(png|jpg)$/;
// Files an operating system leaves in a folder by itself. They are not ours and
// are never committed, so they are not counted. Anything else unexpected fails.
const OS_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);
const onDisk = readdirSync(LOGO_DIR).filter((name) => !OS_FILES.has(name)).sort();
const images = onDisk.filter((name) => IMAGE.test(name));
const sources: Record<string, any> = readSources();
const read = (name: string) => readFileSync(join(LOGO_DIR, name));

test('the logo folder holds icons, their record and the note explaining them, nothing else', () => {
    const others = onDisk.filter((name) => !IMAGE.test(name));
    assert.deepEqual(others, ['README.md', SOURCES_FILE]);
    assert.ok(images.length > 0);
    for (const name of images) {
        assert.match(IMAGE.exec(name)![1], DOMAIN, `${name} is not named after a plain domain`);
    }
});

test('every icon is one complete PNG or JPEG, 64px or smaller, with the right extension', () => {
    for (const name of images) {
        const icon = inspectLogo(read(name));
        assert.equal(icon.ext, IMAGE.exec(name)![2], `${name} has the wrong extension for its contents`);
    }
});

test('every icon has a record of where it came from, and the record still matches the file', () => {
    assert.deepEqual(Object.keys(sources).sort(), images);
    for (const name of images) {
        const bytes = read(name);
        const record = sources[name];
        const icon = inspectLogo(bytes);
        assert.equal(record.sha256, sha256(bytes), `${name} changed without its record`);
        assert.equal(record.bytes, bytes.length);
        assert.deepEqual([record.width, record.height], [icon.width, icon.height]);
        assert.equal(record.source, sourceUrl(IMAGE.exec(name)![1]));
        assert.match(record.fetched, /^\d{4}-\d{2}-\d{2}$/);
    }
});

test('the record file is in the order and layout the fetch script writes', () => {
    // A Windows checkout may hold the file with CRLF line endings.
    const onDiskText = readFileSync(join(LOGO_DIR, SOURCES_FILE), 'utf8').split(String.fromCharCode(13)).join('');
    assert.equal(onDiskText, formatSources(sources));
});

test('one picture per domain', () => {
    const domains = images.map((name) => IMAGE.exec(name)![1]);
    assert.equal(new Set(domains).size, domains.length);
});

test('every bundled logo_url is a file in the logo folder, never an address on another site', () => {
    const withLogo = models.filter((m) => m.logo_url !== undefined);
    assert.ok(withLogo.length > 50, 'expected most bundled entries to have a logo');
    for (const model of withLogo) {
        const match = LOGO_PATH.exec(model.logo_url!);
        assert.ok(match, `${model.name}: ${model.logo_url} is not /logos/<file>`);
        assert.ok(images.includes(match[1]), `${model.name}: ${model.logo_url} is not in public/logos`);
    }
});

test('the browser is told to load pictures only from this site', () => {
    const config = JSON.parse(readFileSync(join(LOGO_DIR, '..', '..', 'vercel.json'), 'utf8'));
    const policies: string[] = config.headers
        .flatMap((rule: any) => rule.headers)
        .filter((header: any) => header.key === 'Content-Security-Policy')
        .map((header: any) => header.value);
    assert.ok(policies.length > 0, 'vercel.json sets no Content-Security-Policy');
    for (const policy of policies) {
        const imgSrc = policy.split(';').map((part) => part.trim()).find((part) => part.startsWith('img-src'));
        // 'self' is the logo folder and data: is for inline icons. No https:
        // and no host names, so a logo address on another site does not load.
        assert.equal(imgSrc, "img-src 'self' data:");
    }
});

test('no page or bundled data loads a picture from the favicon service', () => {
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(
        (entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]),
    );
    const src = join(LOGO_DIR, '..', '..', 'src');
    for (const file of walk(src)) {
        // An address that would be fetched, not a mention: a comment or help
        // text may name the service, a logo value or image address may not.
        assert.doesNotMatch(
            readFileSync(file, 'utf8'),
            /https?:\/\/[a-z0-9.-]*(?:google\.com\/s2\/favicons|gstatic\.com\/favicon)/i,
            file,
        );
    }
});

// ---- the checks themselves: a bad file must be refused ----

const png = read(images.find((name) => name.endsWith('.png'))!);
const jpg = read(images.find((name) => name.endsWith('.jpg'))!);

test('a PNG with anything after it is refused', () => {
    assert.throws(() => inspectPng(Buffer.concat([png, Buffer.from('<script>alert(1)</script>')])), /after the end|cut off/);
});

test('a PNG cut short is refused', () => {
    assert.throws(() => inspectPng(png.subarray(0, png.length - 12)), /cut short|IEND/);
    assert.throws(() => inspectPng(png.subarray(0, 40)));
});

test('a PNG with a damaged byte fails its checksum', () => {
    const damaged = Buffer.from(png);
    damaged[damaged.length - 20] ^= 0xff;
    assert.throws(() => inspectPng(damaged), /checksum/);
});

test('a PNG carrying a text chunk is refused', () => {
    const data = Buffer.from('Comment\0hello');
    const body = Buffer.concat([Buffer.from('tEXt'), data]);
    const chunk = Buffer.alloc(body.length + 8);
    chunk.writeUInt32BE(data.length, 0);
    body.copy(chunk, 4);
    // The checksum is wrong on purpose: the chunk type is refused before it matters.
    const withText = Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
    assert.throws(() => inspectPng(withText), /unexpected chunk "tEXt"/);
});

test('a web page saved as an icon is refused', () => {
    const html = Buffer.from('<!doctype html><html><body>Not found</body></html>');
    assert.throws(() => inspectLogo(html), /not a PNG/);
});

test('a JPEG with anything after it, or cut short, is refused', () => {
    assert.throws(() => inspectJpeg(Buffer.concat([jpg, Buffer.from('extra')])), /after the end/);
    assert.throws(() => inspectJpeg(jpg.subarray(0, jpg.length - 2)), /cut short/);
});

test('a JPEG carrying EXIF data is refused', () => {
    const exif = Buffer.from([0xff, 0xe1, 0x00, 0x04, 0x45, 0x78]);
    const at = 2 + 2 + jpg.readUInt16BE(4); // after start-of-image and the JFIF header
    assert.throws(() => inspectJpeg(Buffer.concat([jpg.subarray(0, at), exif, jpg.subarray(at)])), /unexpected segment 0xffe1/);
});

test('an icon larger than 64px is refused', () => {
    const big = Buffer.from(jpg);
    const sof = big.indexOf(Buffer.from([0xff, 0xc0]));
    big.writeUInt16BE(128, sof + 5); // height
    assert.throws(() => inspectLogo(big), /larger than the 64px/);
});

test('only a plain domain name can become a file name', () => {
    for (const ok of ['openai.com', 'aws.amazon.com', 'talkie-ai.com', 'x.ai']) assert.match(ok, DOMAIN);
    for (const bad of ['', 'com', 'OpenAI.com', '../etc/passwd', 'a.com/b', 'a.com?x=1', 'a..com', '-a.com', 'a.com&sz=1', 'a b.com']) {
        assert.doesNotMatch(bad, DOMAIN);
    }
});
