import {
  bulkIds,
  MAX_BULK,
  NOT_IN_DELETED,
  purgeArchivedProduct,
  restoreArchivedProduct,
  runBulk,
  type PurgeSteps,
  type RestoreSteps,
} from '../archive-actions';

// Deleted items in memory: what each step was asked to do is recorded in `calls`.
function world(options: { failDestroy?: boolean; shared?: string[]; restoredMeanwhile?: number[]; gallery?: Record<number, string[]> } = {}) {
  const archived = new Map([
    [8, { id: 8, name: 'Stapler', category_id: 2, image_file_public_id: 'bdh/test/stapler' }],
    [11, { id: 11, name: 'Legacy Product', category_id: 4, image_file_public_id: null }],
    [12, { id: 12, name: 'Twin Pen', category_id: 2, image_file_public_id: 'bdh/test/shared' }],
  ]);
  const categories = new Map([
    [2, { name: 'General Store', deleted_at: null }],
    [4, { name: 'Legacy Category', deleted_at: '2026-10-01T09:00:00' }],
  ]);
  const calls: string[] = [];
  const purge: PurgeSteps = {
    archived: async (id) => archived.get(id) ?? null,
    imageShared: async (publicId) => (options.shared ?? []).includes(publicId),
    otherImages: async (id) => options.gallery?.[id] ?? [],
    destroyImage: async (publicId) => {
      calls.push(`destroy ${publicId}`);
      if (options.failDestroy) throw new Error('Cloudinary is down');
    },
    purge: async (id) => {
      calls.push(`purge ${id}`);
      if (options.restoredMeanwhile?.includes(id)) return false;
      return archived.delete(id);
    },
  };
  const restore: RestoreSteps = {
    archived: async (id) => archived.get(id) ?? null,
    category: async (id) => categories.get(id) ?? null,
    restore: async (id) => {
      calls.push(`restore ${id}`);
      archived.delete(id);
    },
  };
  return { archived, calls, purge, restore };
}

const quiet = () => {};

describe('permanent delete', () => {
  test('removes every picture of the product, cover first, keeping a shared one', async () => {
    const { calls, purge } = world({ gallery: { 8: ['bdh/test/stapler-2', 'bdh/test/shared'] }, shared: ['bdh/test/shared'] });
    expect((await purgeArchivedProduct(8, purge, quiet)).ok).toBe(true);
    expect(calls).toEqual(['destroy bdh/test/stapler', 'destroy bdh/test/stapler-2', 'purge 8']);
  });

  test('removes the image from Cloudinary first, then the product', async () => {
    const { calls, purge, archived } = world();
    expect(await purgeArchivedProduct(8, purge, quiet)).toEqual({
      id: 8,
      name: 'Stapler',
      ok: true,
      status: 200,
      message: '“Stapler” is permanently deleted.',
    });
    expect(calls).toEqual(['destroy bdh/test/stapler', 'purge 8']);
    expect(archived.has(8)).toBe(false);
  });

  test('a product without an image is deleted without calling Cloudinary', async () => {
    const { calls, purge } = world();
    expect((await purgeArchivedProduct(11, purge, quiet)).ok).toBe(true);
    expect(calls).toEqual(['purge 11']);
  });

  test('when Cloudinary fails, nothing is deleted and the product keeps its image', async () => {
    const { calls, purge, archived } = world({ failDestroy: true });
    const log = jest.fn();
    const result = await purgeArchivedProduct(8, purge, log);
    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(result.message).toBe("“Stapler” was not deleted: its image couldn't be removed from image storage. Nothing was changed. Please try again.");
    expect(calls).toEqual(['destroy bdh/test/stapler']);
    expect(archived.get(8)?.image_file_public_id).toBe('bdh/test/stapler');
    expect(log).toHaveBeenCalledWith('[backend] could not delete image', 'bdh/test/stapler', expect.any(Error));
  });

  test('an image another product or a category also uses is kept', async () => {
    const { calls, purge } = world({ shared: ['bdh/test/shared'] });
    expect((await purgeArchivedProduct(12, purge, quiet)).ok).toBe(true);
    expect(calls).toEqual(['purge 12']);
  });

  test('only products in Deleted items: a live or unknown one is refused, untouched', async () => {
    const { calls, purge } = world();
    expect(await purgeArchivedProduct(1, purge, quiet)).toEqual({ id: 1, name: null, ok: false, status: 404, message: NOT_IN_DELETED });
    expect(calls).toEqual([]);
  });

  test('a product restored meanwhile is not deleted', async () => {
    const { purge } = world({ restoredMeanwhile: [11] });
    expect(await purgeArchivedProduct(11, purge, quiet)).toMatchObject({ ok: false, status: 409, message: '“Legacy Product” is no longer in Deleted items.' });
  });
});

describe('restore', () => {
  test('back in the shop, image untouched; its category must be live', async () => {
    const { calls, restore } = world();
    expect(await restoreArchivedProduct(8, restore)).toEqual({ id: 8, name: 'Stapler', ok: true, status: 200, message: '“Stapler” is back in the shop.' });
    expect(await restoreArchivedProduct(11, restore)).toMatchObject({
      ok: false,
      status: 422,
      message: 'Restore the category “Legacy Category” first: “Legacy Product” belongs to it.',
    });
    expect(await restoreArchivedProduct(99, restore)).toMatchObject({ ok: false, status: 404, message: NOT_IN_DELETED });
    expect(calls).toEqual(['restore 8']);
  });
});

describe('a selection', () => {
  test('each product is reported; one failing does not stop the others', async () => {
    const { restore } = world();
    const report = await runBulk([8, 11, 99], (id) => restoreArchivedProduct(id, restore), 'restored', quiet);
    expect(report).toEqual({
      message: '1 product restored, 2 failed.',
      succeeded: 1,
      failed: 2,
      results: [
        { id: 8, name: 'Stapler', ok: true, message: '“Stapler” is back in the shop.' },
        { id: 11, name: 'Legacy Product', ok: false, message: 'Restore the category “Legacy Category” first: “Legacy Product” belongs to it.' },
        { id: 99, name: null, ok: false, message: NOT_IN_DELETED },
      ],
    });
  });

  test('permanent delete: a Cloudinary failure keeps that product, the others go', async () => {
    const { purge, archived } = world({ failDestroy: true });
    const report = await runBulk([11, 8], (id) => purgeArchivedProduct(id, purge, quiet), 'permanently deleted', quiet);
    expect(report).toMatchObject({ message: '1 product permanently deleted, 1 failed.', succeeded: 1, failed: 1 });
    expect([...archived.keys()]).toEqual([8, 12]);
  });

  test('an error along the way is reported with its product', async () => {
    const report = await runBulk(
      [3, 4],
      async (id) => {
        if (id === 3) throw new Error('database down');
        return { id, name: 'Ruler', ok: true, status: 200, message: '“Ruler” is back in the shop.' };
      },
      'restored',
      quiet,
    );
    expect(report.message).toBe('1 product restored, 1 failed.');
    expect(report.results[0]).toEqual({ id: 3, name: null, ok: false, message: 'Product 3 could not be changed. Please try again.' });
    const none = await runBulk([3], async () => ({ id: 3, name: null, ok: false, status: 404, message: NOT_IN_DELETED }), 'restored', quiet);
    expect(none.message).toBe('No products restored: 1 failed.');
    const all = await runBulk([1, 2], async (id) => ({ id, name: 'Pen', ok: true, status: 200, message: 'ok' }), 'permanently deleted', quiet);
    expect(all.message).toBe('2 products permanently deleted.');
  });

  test('ids: positive whole numbers, without repeats, at most 100', () => {
    expect(bulkIds([8, '11', 8])).toEqual([8, 11]);
    for (const bad of [[], 'abc', [0], [-1], [1.5], ['x'], [null], {}, undefined]) expect(bulkIds(bad)).toBeNull();
    expect(bulkIds(Array.from({ length: MAX_BULK }, (_, i) => i + 1))).toHaveLength(MAX_BULK);
    expect(bulkIds(Array.from({ length: MAX_BULK + 1 }, (_, i) => i + 1))).toBeNull();
  });
});
