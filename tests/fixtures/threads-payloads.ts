/**
 * Synthetic payloads that mirror the structure Threads served in December 2026
 * (GraphQL `mediaData.edges[].node.thread_items[].post` and SSR `__bbox` data islands).
 * URLs are fake; values are shaped like the real ones.
 */

const cdn = (name: string) => `https://cdn.example.test/v/t51/${name}?stp=dst-jpg&oh=SIGNED&oe=EXPIRES`;

function imageNode(name: string, w: number, h: number) {
  return {
    media_type: 1,
    original_width: w,
    original_height: h,
    image_versions2: {
      candidates: [
        { url: cdn(`${name}_1080sq.jpg`), width: 1080, height: 1080 }, // square crop – larger area than some originals
        { url: cdn(`${name}_full.jpg`), width: w, height: h },
        { url: cdn(`${name}_640.jpg`), width: 640, height: Math.round((640 * h) / w) },
      ],
    },
    video_versions: null,
  };
}

function videoNode(name: string) {
  return {
    media_type: 2,
    original_width: 720,
    original_height: 960,
    image_versions2: { candidates: [{ url: cdn(`${name}_thumb.jpg`), width: 720, height: 960 }] },
    video_versions: [
      { type: 101, url: `https://cdn.example.test/o1/v/${name}_480.mp4?oh=SIG`, width: 480, height: 640 },
      { type: 102, url: `https://cdn.example.test/o1/v/${name}_720.mp4?oh=SIG`, width: 720, height: 960 },
    ],
  };
}

function post(
  pk: string,
  code: string,
  takenAt: number,
  extra: Record<string, unknown>,
  opts: { user?: string; caption?: string | null; pinned?: boolean } = {},
) {
  const username = opts.user ?? 'oaao.studio';
  return {
    id: `${pk}_73843630233`,
    pk,
    code,
    user: { pk: '73843630233', username, is_verified: false },
    taken_at: takenAt,
    caption: opts.caption === null ? null : { text: opts.caption ?? `Caption of ${code}` },
    text_post_app_info: {
      pinned_post_info: { is_pinned_to_parent_post: false, is_pinned_to_profile: Boolean(opts.pinned) },
      share_info: { quoted_post: null, reposted_post: null },
    },
    like_count: 3,
    ...extra,
  };
}

export const CAPTION_WITH_FORMATTING = 'CẢ SET SHOP BÁN CÓ 450K THUI 🫠\nChất dày dặn.\n\n• Size: S/M\n🏷️ 450k\n=SUM(A1) +not a formula';

/** Carousel with images + a video (MIXED), pinned. */
export const mixedPinnedPost = post(
  '4057105416572595103',
  'DhNu-GDH2uf',
  1797864676,
  {
    media_type: 8,
    original_width: 1080,
    original_height: 1440,
    image_versions2: { candidates: [{ url: cdn('cover.jpg'), width: 1080, height: 1440 }] },
    video_versions: null,
    carousel_media: [imageNode('a', 1080, 1440), imageNode('b', 1200, 1600), videoNode('c')],
  },
  { caption: CAPTION_WITH_FORMATTING, pinned: true },
);

export const singleImagePost = post('4056144149632464905', 'DhKUZ0cnzgJ', 1797750084, imageNode('single', 1215, 1601));

export const singleVideoPost = post('4056118619725286143', 'DhKOmT3ksr_', 1797747040, videoNode('solo'));

/** Text-only thread (media_type 19). */
export const textPost = post(
  '4056079328357786810',
  'DhKFqi7kiS6',
  1797742356,
  { media_type: 19, image_versions2: { candidates: [] }, video_versions: null, carousel_media: null },
  { caption: 'Chỉ có chữ thôi 😄' },
);

/** Video whose direct URL is not provided (only a thumbnail). */
export const videoWithoutUrlPost = post('4056069528811491954', 'DhKDb8ZGFJy', 1797741188, {
  media_type: 2,
  original_width: 720,
  original_height: 960,
  image_versions2: { candidates: [{ url: cdn('thumbonly.jpg'), width: 720, height: 960 }] },
  video_versions: [],
});

/** A post that quotes another author's post (the quoted post must not be extracted on its own). */
export const quotingPost = post(
  '4056051864290072331',
  'DhJ_a5BkhcL',
  1797739082,
  { media_type: 19, image_versions2: { candidates: [] } },
  { caption: null },
);
(quotingPost.text_post_app_info as Record<string, unknown>).text_fragments = {
  fragments: [
    { fragment_type: 'plaintext', plaintext: 'Xem bài này ' },
    { fragment_type: 'mention', plaintext: '@someone' },
  ],
};
(quotingPost.text_post_app_info.share_info as Record<string, unknown>).quoted_post = post(
  '1111111111111111111',
  'QuotedCode1',
  1700000000,
  imageNode('quoted', 1000, 1000),
  { user: 'someone.else' },
);

export const otherAuthorPost = post('2222222222222222222', 'OtherCode22', 1797700000, imageNode('other', 1000, 1000), {
  user: 'someone.else',
});

export function graphqlFeed(posts: unknown[], hasNextPage: boolean) {
  return {
    data: {
      mediaData: {
        edges: posts.map((p, i) => ({ node: { thread_items: [{ post: p }], id: `edge${i}`, __typename: 'XDTThreadEdge' } })),
        page_info: { end_cursor: 'CURSOR', has_next_page: hasNextPage, has_previous_page: false, start_cursor: null },
      },
    },
    extensions: { is_final: true },
  };
}

/** Server-rendered data island shape (deeply nested __bbox wrappers). */
export function ssrIsland(posts: unknown[]) {
  return {
    require: [
      [
        'ScheduledServerJS',
        'handle',
        null,
        [{ __bbox: { require: [['RelayPrefetchedStreamCache', 'next', [], ['adp_key', { __bbox: { complete: true, result: graphqlFeed(posts, true) } }]]] } }],
      ],
    ],
  };
}
