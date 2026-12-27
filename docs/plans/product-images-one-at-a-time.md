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
2. **`e2e/product-images.spec.ts`:** the same desktop test records the upload requests' start and end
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
