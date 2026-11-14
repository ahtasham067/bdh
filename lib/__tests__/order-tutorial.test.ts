import { ORDER_TUTORIAL_VIDEO, orderTutorialVideoId, youtubeEmbedUrl, youtubeVideoId } from '../order-tutorial';

const ID = 'dQw4w9WgXcQ';

test('a bare video ID', () => {
  expect(youtubeVideoId(ID)).toBe(ID);
  expect(youtubeVideoId(`  ${ID}  `)).toBe(ID);
  expect(youtubeVideoId('a-b_c1234XY')).toBe('a-b_c1234XY');
});

test('every form of YouTube link', () => {
  for (const link of [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s`,
    `https://m.youtube.com/watch?feature=share&v=${ID}`,
    `http://www.youtube.com/watch?v=${ID}`,
    `www.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc123`,
    `youtu.be/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}?rel=0`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=shared`,
    `https://www.youtube.com/v/${ID}`,
  ]) {
    expect(youtubeVideoId(link)).toBe(ID);
  }
});

test('nothing, or anything that is not a YouTube video', () => {
  for (const value of [
    '',
    '   ',
    null,
    undefined,
    'not a url',
    'dQw4w9WgXc',
    'dQw4w9WgXcQQ',
    'dQw4w9WgX!Q',
    `https://vimeo.com/${ID}`,
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `https://evil.example/watch?v=${ID}`,
    `https://www.youtube.com/watch?v=short`,
    'https://www.youtube.com/watch',
    'https://www.youtube.com/channel/UC1234567890',
    'https://www.youtube.com/@bdhstore',
    `https://www.youtube.com/playlist?list=${ID}`,
    `javascript:alert(1)//youtu.be/${ID}`,
    `ftp://youtu.be/${ID}`,
  ]) {
    expect(youtubeVideoId(value)).toBeNull();
  }
});

test('the player URL is the privacy-enhanced embed, with no autoplay', () => {
  const url = youtubeEmbedUrl(ID);
  expect(url).toBe(`https://www.youtube-nocookie.com/embed/${ID}?rel=0`);
  expect(url).not.toContain('autoplay');
});

test('the configured tutorial, when set, is a YouTube video the page can play', () => {
  // A mistyped link would quietly show "coming soon" and hide the popup.
  if (ORDER_TUTORIAL_VIDEO.trim() !== '') expect(orderTutorialVideoId()).toMatch(/^[A-Za-z0-9_-]{11}$/);
});
