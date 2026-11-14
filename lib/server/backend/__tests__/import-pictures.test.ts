import { MAX_PICTURE_BYTES, pictureProblem, uploadPictures, type PictureSteps } from '../import-pictures';

function steps(options: { fail?: string[]; huge?: string[] } = {}) {
  const uploaded: string[] = [];
  const destroyed: string[] = [];
  const pictureSteps: PictureSteps = {
    upload: async (link) => {
      if (options.fail?.includes(link)) throw { message: `Resource not found - ${link}`, http_code: 404 };
      const publicId = `shop/${uploaded.length + 1}`;
      uploaded.push(publicId);
      return { url: `https://res.cloudinary.com/shop/image/upload/v1/${publicId}.jpg`, publicId, bytes: options.huge?.includes(link) ? MAX_PICTURE_BYTES + 1 : 5000 };
    },
    destroy: async (publicId) => {
      destroyed.push(publicId);
    },
  };
  return { pictureSteps, uploaded, destroyed };
}

const jobs = [
  { key: 0, row: 2, source: 'https://cdn.example.com/a.jpg' },
  { key: 3, row: 7, source: 'https://cdn.example.com/b.png' },
];
const quiet = () => {};

test('uploads every picture and keeps them by change', async () => {
  const { pictureSteps, destroyed } = steps();
  const result = await uploadPictures(jobs, pictureSteps, quiet);
  expect(result.errors).toEqual([]);
  expect([...result.uploaded.keys()].sort()).toEqual([0, 3]);
  expect(result.uploaded.get(3)?.url).toMatch(/^https:\/\/res\.cloudinary\.com\/shop\//);
  expect(destroyed).toEqual([]);
});

test('one failed link: every problem by row, and the pictures already uploaded are deleted again', async () => {
  const { pictureSteps, uploaded, destroyed } = steps({ fail: ['https://cdn.example.com/b.png'] });
  const result = await uploadPictures(jobs, pictureSteps, quiet);
  expect(result.uploaded.size).toBe(0);
  expect(result.errors).toEqual([
    {
      row: 7,
      message:
        "The picture at “https://cdn.example.com/b.png” couldn't be loaded (nothing was found at that link). Use a direct link to a JPG, PNG, GIF or WebP picture (the address usually ends in .jpg or .png).",
    },
  ]);
  expect(destroyed).toEqual(uploaded);
});

test('a picture over 4 MB is refused and deleted', async () => {
  const { pictureSteps, destroyed } = steps({ huge: ['https://cdn.example.com/a.jpg'] });
  const result = await uploadPictures(jobs, pictureSteps, quiet);
  expect(result.errors).toEqual([{ row: 2, message: 'The picture at “https://cdn.example.com/a.jpg” is larger than 4 MB. Use a smaller picture.' }]);
  expect(destroyed).toHaveLength(2);
});

test("Cloudinary's reasons in the admin's words", () => {
  expect(pictureProblem('https://x.example/page', { message: 'Image file format html not allowed' })).toContain('(it isn’t a JPG, PNG, GIF or WebP picture)');
  expect(pictureProblem('https://x.example/a.jpg', { error: { message: 'Invalid image file' } })).toContain('(it isn’t a JPG, PNG, GIF or WebP picture)');
  expect(pictureProblem('https://x.example/', { message: 'Resource not found - Error in loading https://x.example/ - HTML response' })).toContain(
    '(the link opens a web page, not a picture)',
  );
  expect(pictureProblem('https://x.example/a.jpg', new Error('socket hang up'))).toBe(
    "The picture at “https://x.example/a.jpg” couldn't be loaded. Use a direct link to a JPG, PNG, GIF or WebP picture (the address usually ends in .jpg or .png).",
  );
});
