# Plan: product pictures upload one at a time

## Why

The Deploy run for `84a090d` (W5, documentation only) stopped at its end-to-end gate. One test failed:
`e2e/product-images.spec.ts` "desktop: the admin adds 1, 3, then 5 pictures, sets the cover and deletes
one". After two more pictures were chosen, "5 of 5 pictures" never appeared. Nothing was deployed: the
backup, the migrations, the Vercel deploy and the smoke test were skipped, so production still runs W3.
The same suite passed on the pull request half an hour earlier.

The cause is a race in `components/admin/product-images.tsx`, not in the test:

- For a product that exists, `addFiles` starts every chosen file at once (`for (const file of accepted)
void upload(file)`).
- Each `POST /api/products/:id/images` answer carries the product's whole list, read after its own insert
  (`lib/server/backend/controllers/product-images.ts` `create`).
- Each answer replaces the list (`setImages(data.images)`). When the earlier request's answer, holding an
  older list without the other picture, arrives last, it overwrites the newer one. The form then shows
  "4 of 5 pictures" while five are stored; the file input is enabled again, and a sixth upload is refused
  by the server.

The server is safe: the insert trigger locks the product row (`perform 1 ... for update`), so two uploads
can't both pass the limit or share a position. A new product's pending pictures already upload one at a
time (`uploadPendingImages`), so only the existing-product path is affected.

## Change

1. **`components/admin/product-images.tsx`:** the chosen files still all appear at once (their tiles and
   progress bars, and the count, which disables the input at five). They are sent one after another, in
   the order chosen: a promise chain in a ref, each send starting when the one before has answered.
   Because every answer then reads the list after every earlier insert, the last answer to arrive is the
   newest list. A refused file (wrong type) is shown with its error and not sent, as before. A send
   never rejects the chain (its failures are shown on its tile, as before).
2. **`e2e/product-images.spec.ts`** (superseded by the plan review below, which counts in the page): the same desktop test records the upload requests' start and end
   (`request`, `requestfinished` and `requestfailed` for `POST /api/products/7/images`) and expects them to
   alternate: no upload starts before the one before it has finished. Without the fix this fails every
   time, as two files chosen together start together; it doesn't depend on which answer is faster. The
   test's other assertions stay as they are.

No API, database, migration or env change. The admin waits slightly longer when choosing several
pictures at once (each picture is under 4 MB, and the shop adds at most five).

## Tests

- `./run-tests.sh`, lint and `npm run build`.
- The changed spec locally, repeated (`--repeat-each`), and the whole spec file.
- The pull request runs the full end-to-end suite (`run-e2e`); once merged, the Deploy workflow runs it
  again before deploying both W5 and this change.

## Plan review

An independent read-only review read the failed run's artifact (`error-context.md` and the trace of Deploy
run 52179730446) and found that the cause above is not the one that happened:

- **What failed.** The page showed "4 of 5 pictures" with the alert "A product can have at most 5
  pictures: only 1 more can be added", and only four uploads were sent: eraser-5 was dropped in the
  browser. The answers for eraser-2 and eraser-3 came back in order.
- **The cause: a picture counted twice.** The count is `images.length + inFlight`. When eraser-2's answer
  already listed eraser-3's row (stored meanwhile) while eraser-3 still counted as uploading, the count
  said four. The test chose eraser-4 and eraser-5 in that window, so `addFiles` saw room for one.
- **The stale answer is real too, but didn't happen here.** A local probe that held the second upload
  until the first answer was read, then delivered that first answer last, showed "1 of 5 pictures" with
  two stored on the old code, and "2 of 5" with the fix.
- One at a time fixes both, because no answer can then hold the row of another upload still on its way.
  The alternatives fall short: merging the lists by id can't represent a delete, a refetch at the end
  leaves the double count, and "ignore older answers" assumes the order sent is the order stored.

Its other findings, all taken:

- **A cover or delete change while uploads are queued** could cross their answers. The cover and delete
  buttons are disabled while any upload is pending, and the file input while a change runs, so the two
  never overlap.
- **One upload that never ends would hold back the rest.** `uploadWithProgress` gets a time limit
  (3 minutes: a 4 MB picture over a slow connection) and fails with the usual message when it passes.
  Each queued send catches its own failure, so the chain always goes on.
- **The test's request events can't prove the order.** Chromium doesn't promise the order of one
  request's end and the next one's start. The test counts in the page instead (`addInitScript` wraps
  `XMLHttpRequest`; a request ends at `readyState` 4, before `load`, so before the next one can start).
- **"5 of 5" now shows at once** (queued files count), so the test waits for every upload tile to go
  before it reads the API or sets the cover.
- **A refused file took room.** `addFiles` sliced the chosen files before leaving out the refused ones,
  so a valid file could be dropped with a misleading alert. Only the files that can be added count now,
  on a new product and on an edit.
- **Queued tiles said "Uploading" at 0%.** They say "Waiting to upload" until their turn.
- **Leaving the page.** Save goes to the list while files may still be queued. The queue goes on after
  the form is gone, as uploads already in flight did before; closing the tab stops it, as it stopped
  those. Recorded here, not changed.

## As built

- **`components/admin/product-images.tsx`:**
  - every chosen file shows at once, in order (a refused one with why); the others go up one at a time
    through a promise chain in a ref;
  - the cover and delete buttons wait for the uploads, and adding waits for a change;
  - queued tiles say "Waiting to upload";
  - refused files take no room;
  - the header comment says why.
- **`lib/client/upload.ts`:** `UPLOAD_TIMEOUT_MS` (180 seconds) and `ontimeout`. New
  `lib/client/__tests__/upload.test.ts` (a fake `XMLHttpRequest`): the token, the time limit, the progress
  and the answer; a timeout, an unreachable server and a stopped upload each fail.
- **`e2e/product-images.spec.ts`, the desktop test:**
  - the uploads counted in the page: five sent, never two at once;
  - a text file between two pictures shows its error, takes no room, and the other two are sent;
  - eraser-4 held back by a route: eraser-5 waits ("Waiting to upload"), the count already says five, and
    the cover and delete buttons are disabled;
  - after it, no alert, and the API lists five pictures in positions 1 to 5.

## Run

- **The cause shown first:** on the old code the probe (held answers, not committed) showed "1 of 5
  pictures" with two stored; with the fix, "2 of 5".
- **`e2e/product-images.spec.ts`:** 11 of 11 passed, then 220 of 220 with `--repeat-each=20`.
- **The test catches the bug.** Two mutations of the fix, each on a rebuilt stack:
  - starting every upload at once fails at "Waiting to upload eraser-5.png";
  - calling the upload before its tile exists fails at eraser-4's progress bar.
- **`lib/client/__tests__/upload.test.ts`:** 3 of 3 passed.
- **Checks:**
  - `./run-tests.sh` PASS: both type checks, Jest 1148 tests, the parity harness, the CI scripts, pgTAP
    and ESLint;
  - `npm run build` passes.

## After the code review

An independent review of the diff found no must-fix. Its should-fix items are fixed:

- **A new product's two messages.** When a choice holds a refused file and also more good files than
  there is room for, both messages show. The room message no longer gets lost.
- **The test reads the upload count with a poll.** `send()` follows a token read that could, near the
  token's expiry, wait for a refresh.
- **Only a POST takes the hold.** A GET of the list would no longer clear it.

Nits fixed: the `active` field typed in the test, the header comment (a new product uploads cover first),
and the plan's first test idea marked superseded.

Left as they are:

- **The time limit covers the whole request,** not idle time. A 4 MB picture would need a link under
  about 180 kbit/s to fail. The function's own 60 seconds is the tighter limit there, if Vercel doesn't
  buffer the body first (not checked).
- **Older behaviour, unchanged:** refused and failed tiles keep the alt text "Uploading …". Their previews
  are revoked only when the page goes.
- **Rare edges, unchanged:** opening the same product again while an old queue still runs gives two
  queues (the server still refuses a sixth picture, shown on its tile). Deleting the product while
  uploads wait leaves the rest failing quietly in the background.

Re-run after the fixes, on a rebuilt stack:

- `e2e/product-images.spec.ts` with `--repeat-each=8`: 88 of 88 passed;
- the other specs that upload files (`admin`, `audit-fixes`, `brands`, `bulk-products`,
  `category-import-export`, `import-export`): 45 of 45 passed.
