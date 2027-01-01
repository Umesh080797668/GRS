/** Words for the extra questions, and the label picker they share. */
export type FormLang = 'en' | 'si' | 'ta';

export const pickLabel = (label: { en: string; si?: string; ta?: string }, lang: FormLang) => label[lang]?.trim() || label.en;

const WORDS = {
  yes: { en: 'Yes', si: 'ඔව්', ta: 'ஆம்' },
  no: { en: 'No', si: 'නැත', ta: 'இல்லை' },
  pleaseAnswer: { en: 'Please answer', si: 'කරුණාකර පිළිතුරු දෙන්න', ta: 'தயவுசெய்து பதிலளிக்கவும்' },
  houseNotSaved: {
    en: 'House saved, but its extra answers were not. Add them from Houses > Edit.',
    si: 'නිවස සුරැකිණි, නමුත් අමතර පිළිතුරු සුරැකුණේ නැත. නිවාස > සංස්කරණය මගින් එක් කරන්න.',
    ta: 'வீடு சேமிக்கப்பட்டது, ஆனால் மேலதிக பதில்கள் சேமிக்கப்படவில்லை. வீடுகள் > திருத்து மூலம் சேர்க்கவும்.',
  },
  recordNotSaved: {
    en: 'Record saved, but its extra answers were not. Add them from Records > Edit.',
    si: 'වාර්තාව සුරැකිණි, නමුත් අමතර පිළිතුරු සුරැකුණේ නැත. වාර්තා > සංස්කරණය මගින් එක් කරන්න.',
    ta: 'பதிவு சேமிக்கப்பட்டது, ஆனால் மேலதிக பதில்கள் சேமிக்கப்படவில்லை. பதிவுகள் > திருத்து மூலம் சேர்க்கவும்.',
  },
  answersNotSaved: {
    en: 'These extra answers are not saved yet. Retry before leaving this page',
    si: 'මෙම අමතර පිළිතුරු තවම සුරැකී නැත. පිටුවෙන් ඉවත් වීමට පෙර නැවත උත්සාහ කරන්න',
    ta: 'இந்த மேலதிக பதில்கள் இன்னும் சேமிக்கப்படவில்லை. பக்கத்தை விட்டு வெளியேறும் முன் மீண்டும் முயற்சிக்கவும்',
  },
  loadFailed: { en: 'Extra questions could not be loaded', si: 'අමතර ප්‍රශ්න පූරණය කළ නොහැකි විය', ta: 'மேலதிக கேள்விகளை ஏற்ற முடியவில்லை' },
  retrySave: { en: 'Retry', si: 'නැවත උත්සාහ කරන්න', ta: 'மீண்டும் முயற்சி' },
  answersTitle: { en: 'Extra question answers', si: 'අමතර ප්‍රශ්නවල පිළිතුරු', ta: 'மேலதிக கேள்விகளின் பதில்கள்' },
  download: { en: 'Download all answers (CSV)', si: 'සියලු පිළිතුරු බාගන්න (CSV)', ta: 'அனைத்து பதில்களையும் பதிவிறக்கு (CSV)' },
  form: { en: 'Form', si: 'පෝරමය', ta: 'படிவம்' },
  question: { en: 'Question', si: 'ප්‍රශ්නය', ta: 'கேள்வி' },
  version: { en: 'Version', si: 'අනුවාදය', ta: 'பதிப்பு' },
  answer: { en: 'Answer', si: 'පිළිතුර', ta: 'பதில்' },
  count: { en: 'Count', si: 'ගණන', ta: 'எண்ணிக்கை' },
  client: { en: 'Client', si: 'පුද්ගලයා', ta: 'நபர்' },
  household: { en: 'Household', si: 'නිවස', ta: 'வீடு' },
  sda_profile: { en: 'Pethikada', si: 'පැතිකඩ', ta: 'வள விபரம்' },
  sda_school: { en: 'School', si: 'පාසල', ta: 'பாடசாலை' },
  sda_institute: { en: 'Vocational institute', si: 'වෘත්තීය පුහුණු ආයතනය', ta: 'தொழிற்பயிற்சி நிறுவனம்' },
  sda_plan: { en: 'Programme plan', si: 'වැඩසටහන් සැලැස්ම', ta: 'நிகழ்ச்சித் திட்டம்' },
  sda_activity: { en: 'Activity', si: 'ක්‍රියාකාරකම', ta: 'செயற்பாடு' },
  sda_upcoming: { en: 'Upcoming programme', si: 'ඉදිරි වැඩසටහන', ta: 'வரவிருக்கும் நிகழ்ச்சி' },
} satisfies Record<string, Record<FormLang, string>>;

export const formText = (key: keyof typeof WORDS, lang: FormLang) => WORDS[key][lang];
