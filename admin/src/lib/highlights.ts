// Instagram highlight groups ("Tin nổi bật"): seasons, big holidays and outfit styles.
// A product can belong to several. Ids are stable (stored in CONTENT.HIGHLIGHTS); labels can change.

export type HighlightGroup = 'season' | 'holiday' | 'style';

export interface Highlight {
  id: string;
  group: HighlightGroup;
  /** Short title (Instagram highlight titles are best kept ≤ 15 characters). */
  label: string;
  emoji: string;
  /** Cover gradient colours. */
  colors: [string, string];
  /** Hint for the AI. */
  hint: string;
}

export const HIGHLIGHT_GROUPS: { id: HighlightGroup; label: string }[] = [
  { id: 'season', label: 'Theo mùa' },
  { id: 'holiday', label: 'Ngày lễ lớn' },
  { id: 'style', label: 'Phong cách' },
];

export const HIGHLIGHTS: Highlight[] = [
  { id: 'xuan', group: 'season', label: 'Xuân', emoji: '🌸', colors: ['#f9c5d1', '#f497b6'], hint: 'mùa xuân: chất liệu nhẹ, màu pastel, áo khoác mỏng, cardigan' },
  { id: 'he', group: 'season', label: 'Hè', emoji: '☀️', colors: ['#ffe29a', '#ffb347'], hint: 'mùa hè: váy/áo mỏng, thoáng mát, hai dây, ngắn tay, đồ đi biển' },
  { id: 'thu', group: 'season', label: 'Thu', emoji: '🍂', colors: ['#f6c28b', '#c97b4a'], hint: 'mùa thu: áo len mỏng, cardigan, blazer, tông nâu be, layer' },
  { id: 'dong', group: 'season', label: 'Đông', emoji: '❄️', colors: ['#c9e4f6', '#7fb3e0'], hint: 'mùa đông: áo len dày, áo khoác, áo phao, măng tô, đồ giữ ấm' },
  { id: 'tet', group: 'holiday', label: 'Tết', emoji: '🧧', colors: ['#ff8a80', '#d32f2f'], hint: 'Tết Nguyên đán: đồ đẹp đi chúc Tết, màu đỏ/sáng, set đồ sang, áo dài' },
  { id: 'valentine', group: 'holiday', label: 'Valentine', emoji: '💝', colors: ['#ffb3c7', '#ff5c8a'], hint: '14/2: đồ hẹn hò nữ tính, váy xinh, tông hồng đỏ' },
  { id: '8-3', group: 'holiday', label: 'Mùng 8/3', emoji: '💐', colors: ['#f8bbd0', '#ce93d8'], hint: 'Quốc tế phụ nữ: đồ nữ tính, làm quà tặng' },
  { id: 'trung-thu', group: 'holiday', label: 'Trung thu', emoji: '🏮', colors: ['#ffd180', '#ff9100'], hint: 'Trung thu (tháng 9): đồ dạo phố buổi tối, mùa thu' },
  { id: '20-10', group: 'holiday', label: 'Ngày 20/10', emoji: '🌷', colors: ['#f48fb1', '#c2185b'], hint: 'Phụ nữ Việt Nam: đồ nữ tính, thanh lịch, làm quà tặng' },
  { id: 'halloween', group: 'holiday', label: 'Halloween', emoji: '🎃', colors: ['#ffb74d', '#5d4037'], hint: '31/10: đồ tông tối/đen, cá tính, đi chơi lễ hội' },
  { id: 'noel', group: 'holiday', label: 'Giáng sinh', emoji: '🎄', colors: ['#a5d6a7', '#c62828'], hint: 'Noel: đồ len, đỏ/xanh/trắng, ấm áp, đi chơi tối, tiệc cuối năm' },
  { id: 'tuu-truong', group: 'holiday', label: 'Tựu trường', emoji: '🎒', colors: ['#b3e5fc', '#4fc3f7'], hint: 'mùa tựu trường (tháng 8-9): đồ đi học trẻ trung, sinh viên' },
  { id: 'nam-moi', group: 'holiday', label: 'Năm mới', emoji: '🎆', colors: ['#b39ddb', '#4527a0'], hint: 'Tết Dương lịch 1/1: đồ tiệc countdown, đi chơi đầu năm, lấp lánh, sang' },
  { id: '30-4', group: 'holiday', label: 'Lễ 30/4 - 1/5', emoji: '🏖️', colors: ['#ffcc80', '#e53935'], hint: 'nghỉ lễ 30/4 - 1/5: đồ du lịch, đi biển, mát mẻ, chụp ảnh đẹp' },
  { id: '2-9', group: 'holiday', label: 'Quốc khánh', emoji: '⭐', colors: ['#ffd54f', '#d32f2f'], hint: 'Quốc khánh 2/9: đồ đỏ/vàng/trắng, dạo phố, du lịch nghỉ lễ' },
  { id: '20-11', group: 'holiday', label: 'Ngày 20/11', emoji: '📖', colors: ['#a5d6a7', '#2e7d6b'], hint: 'Nhà giáo Việt Nam: đồ thanh lịch, kín đáo, áo dài, cô giáo, quà tặng' },
  { id: 'cong-so', group: 'style', label: 'Công sở', emoji: '💼', colors: ['#d7ccc8', '#8d6e63'], hint: 'đi làm văn phòng: thanh lịch, blazer, sơ mi, chân váy, quần âu' },
  { id: 'han-quoc', group: 'style', label: 'Hàn Quốc', emoji: '🫶', colors: ['#e1bee7', '#9575cd'], hint: 'phong cách Hàn: layer, tông trung tính, form rộng, trẻ trung' },
  { id: 'tieu-thu', group: 'style', label: 'Tiểu thư', emoji: '🎀', colors: ['#fce4ec', '#f48fb1'], hint: 'tiểu thư/bánh bèo: nữ tính, ren, nơ, váy xòe, tweed' },
  { id: 'basic', group: 'style', label: 'Basic', emoji: '🤍', colors: ['#eeeeee', '#bdbdbd'], hint: 'basic/tối giản: dễ phối, màu trơn, mặc hằng ngày' },
  { id: 'vintage', group: 'style', label: 'Vintage', emoji: '📻', colors: ['#d7b899', '#8d6e63'], hint: 'vintage/retro: tông cổ điển, kẻ caro, tweed, măng tô' },
  { id: 'dao-pho', group: 'style', label: 'Dạo phố', emoji: '🛍️', colors: ['#c5e1a5', '#7cb342'], hint: 'đi chơi, dạo phố, cà phê: năng động, thoải mái' },
  { id: 'du-tiec', group: 'style', label: 'Dự tiệc', emoji: '🥂', colors: ['#ffe0b2', '#c9a227'], hint: 'dự tiệc, sự kiện: sang, lấp lánh, đầm, set cao cấp' },
  { id: 'ca-tinh', group: 'style', label: 'Cá tính', emoji: '🖤', colors: ['#9e9e9e', '#212121'], hint: 'cá tính/street style: tông đen, da, denim, phá cách' },
];

const BY_ID = new Map(HIGHLIGHTS.map((h) => [h.id, h]));

export function highlightById(id: string): Highlight | undefined {
  return BY_ID.get(id);
}

/** Keeps only known ids, in catalogue order, without duplicates. */
export function cleanHighlights(ids: readonly string[]): string[] {
  const set = new Set(ids);
  return HIGHLIGHTS.filter((h) => set.has(h.id)).map((h) => h.id);
}
