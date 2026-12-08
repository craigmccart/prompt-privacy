# Vendor logos

These are the small icons shown next to each AI tool. They are copies the site
serves itself.

## Why they are here

Until November 2026 each logo was an image address on Google's favicon service.
That meant every visitor's browser asked Google for the pictures, which told
Google which page of a privacy site was being read. Now the pictures are copies
in this folder.

The site's Content-Security-Policy also tells the browser to load pictures only
from this site (`img-src 'self' data:`). A logo address on another site would
not load.

## Where each file came from

Every file is named after the vendor's domain, for example `openai.com.png`.

Each one was fetched once, by a person running a script, from

    https://www.google.com/s2/favicons?domain=<domain>&sz=64

which is the same address the site used before, so the pictures did not change.
Google builds that icon from the vendor's own website. A few are smaller than
64 pixels, and four are JPEGs, because that is what Google has for them.

`sources.json` lists every file with the address it came from, the date, its
size and its SHA-256. A test (`test/vendor-logos.test.ts`) fails the build if a
file and its record disagree, or if a file is not one complete PNG or JPEG.

The icons are the trademarks of their owners. They are used only to show which
vendor an entry is about, and the repository's licence does not cover them.

## Adding or refreshing one

    node scripts/fetch-vendor-logos.mjs example.com

Then set the entry's `logo_url` to `/logos/example.com.png` (or `.jpg` if that
is what was saved), in `src/data/models.ts` and in the `models` table. Never
use an address on another site. An entry with no `logo_url` shows a letter
tile, which is fine.

If Google has no icon for a domain the script says so and saves nothing. Leave
that entry without a logo.
