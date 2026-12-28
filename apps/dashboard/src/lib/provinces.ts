type Names = { en: string; si: string; ta: string };

const PROVINCES: [Names, string[]][] = [
  [{ en: 'Western Province', si: 'බස්නාහිර පළාත', ta: 'மேல் மாகாணம்' }, ['colombo', 'gampaha', 'kalutara']],
  [{ en: 'Central Province', si: 'මධ්‍යම පළාත', ta: 'மத்திய மாகாணம்' }, ['kandy', 'matale', 'nuwaraeliya']],
  [{ en: 'Southern Province', si: 'දකුණු පළාත', ta: 'தென் மாகாணம்' }, ['galle', 'matara', 'hambantota']],
  [{ en: 'Northern Province', si: 'උතුරු පළාත', ta: 'வட மாகாணம்' }, ['jaffna', 'kilinochchi', 'mannar', 'vavuniya', 'mullaitivu']],
  [{ en: 'Eastern Province', si: 'නැගෙනහිර පළාත', ta: 'கிழக்கு மாகாணம்' }, ['batticaloa', 'ampara', 'trincomalee']],
  [{ en: 'North Western Province', si: 'වයඹ පළාත', ta: 'வட மேல் மாகாணம்' }, ['kurunegala', 'puttalam']],
  [{ en: 'North Central Province', si: 'උතුරු මැද පළාත', ta: 'வட மத்திய மாகாணம்' }, ['anuradhapura', 'polonnaruwa']],
  [{ en: 'Uva Province', si: 'ඌව පළාත', ta: 'ஊவா மாகாணம்' }, ['badulla', 'monaragala', 'moneragala']],
  [{ en: 'Sabaragamuwa Province', si: 'සබරගමුව පළාත', ta: 'சப்ரகமுவ மாகாணம்' }, ['ratnapura', 'kegalle']],
];

/** The province a district belongs to, by its English name. */
export function provinceOf(district: string): Names | undefined {
  const key = district.toLowerCase().replace(/[^a-z]/g, '');
  return PROVINCES.find(([, districts]) => districts.includes(key))?.[0];
}
