export const brand = {
  name: 'Sinh học cô Ngô Anh',
  shortName: 'Sinh học cô Ngô Anh',
  teacher: 'Cô Ngô Anh',
  subject: 'Sinh học',
  slogan: 'Khám phá sự sống, chinh phục tri thức.',
  support: 'Đồng hành cùng cô Ngô Anh trên hành trình khám phá thế giới Sinh học.',
  description: 'Nền tảng học Sinh học cùng cô Ngô Anh — học theo từng chủ đề, xem lại bài giảng và tiến bộ mỗi ngày.',
  faviconLabel: 'S',
} as const;

export const biologyDemoClasses = [
  { name: 'Sinh học 9', schedule: 'Thứ 3 · 19:30', color: 'lavender' as const },
  { name: 'Sinh học 10', schedule: 'Thứ 5 · 20:00', color: 'mint' as const },
  { name: 'Sinh học 11', schedule: 'Thứ 7 · 09:00', color: 'peach' as const },
  { name: 'Sinh học 12', schedule: 'Thứ 7 · 19:30', color: 'blue' as const },
  { name: 'Ôn thi tốt nghiệp THPT', schedule: 'Chủ nhật · 14:00', color: 'yellow' as const },
  { name: 'Chuyên đề di truyền học', schedule: 'Thứ 4 · 20:00', color: 'sage' as const },
  { name: 'Bồi dưỡng học sinh giỏi', schedule: 'Thứ 6 · 20:00', color: 'pink' as const },
];

export const biologyDemoLessons = [
  'Cấu trúc và chức năng của ADN.',
  'Quá trình nhân đôi ADN.',
  'Phiên mã và dịch mã.',
  'Quy luật di truyền Mendel.',
  'Đột biến gen.',
  'Cấu trúc tế bào.',
  'Quang hợp ở thực vật.',
  'Sinh thái học và môi trường.',
] as const;
