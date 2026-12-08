/**
 * Trilingual strings for the SDA (Level 3) modules:
 * Sampath Pethikada update, monthly programme plan, activities, upcoming programmes.
 * Merged into TRANSLATIONS (see translations.ts). Tuple order: [en, si, ta].
 */
type Row = [string, string, string];

const ROWS: Record<string, Row> = {
  // Navigation
  'nav.sda_pethikada': ['Sampath Pethikada', 'සම්පත් පෙට්ටිකඩ', 'சம்பத் பெட்டிக்கடை'],
  'nav.sda_plan': ['Monthly Programme Plan', 'මාසික වැඩසටහන් සැලැස්ම', 'மாதாந்த நிகழ்ச்சித் திட்டம்'],
  'nav.sda_activities': ['Monthly Activities', 'මාසික ක්‍රියාකාරකම්', 'மாதாந்த செயற்பாடுகள்'],
  'nav.sda_upcoming': ['Upcoming Programmes', 'ඉදිරි වැඩසටහන්', 'எதிர்வரும் நிகழ்ச்சிகள்'],

  // Common
  'sda.loading': ['Loading…', 'පූරණය වෙමින්…', 'ஏற்றுகிறது…'],
  'sda.save': ['Save', 'සුරකින්න', 'சேமி'],
  'sda.saving': ['Saving…', 'සුරකිමින්…', 'சேமிக்கிறது…'],
  'sda.saved': ['Saved successfully', 'සාර්ථකව සුරකින ලදී', 'வெற்றிகரமாக சேமிக்கப்பட்டது'],
  'sda.cancel': ['Cancel', 'අවලංගු කරන්න', 'ரத்து செய்'],
  'sda.close': ['Close', 'වසන්න', 'மூடு'],
  'sda.delete': ['Delete', 'මකන්න', 'நீக்கு'],
  'sda.edit': ['Edit', 'සංස්කරණය', 'திருத்து'],
  'sda.add': ['Add', 'එක් කරන්න', 'சேர்'],
  'sda.confirm_delete': ['Delete this record?', 'මෙම වාර්තාව මකන්නද?', 'இந்தப் பதிவை நீக்கவா?'],
  'sda.select': ['Select…', 'තෝරන්න…', 'தேர்ந்தெடுக்கவும்…'],
  'sda.officer': ['Officer', 'නිලධාරියා', 'அதிகாரி'],
  'sda.ds_division': ['DS Division', 'ප්‍රාදේශීය ලේකම් කොට්ඨාශය', 'பிரதேச செயலக பிரிவு'],
  'sda.district': ['District', 'දිස්ත්‍රික්කය', 'மாவட்டம்'],
  'sda.month': ['Month', 'මාසය', 'மாதம்'],
  'sda.year': ['Year', 'වර්ෂය', 'ஆண்டு'],
  'sda.total': ['Total', 'එකතුව', 'மொத்தம்'],
  'sda.actions': ['Actions', 'ක්‍රියා', 'செயல்கள்'],
  'sda.serial_no': ['No.', 'අනු අංකය', 'இல.'],
  'sda.date': ['Date', 'දිනය', 'திகதி'],
  'sda.time': ['Time', 'වේලාව', 'நேரம்'],
  'sda.only_sda': [
    'This page is available to SDA accounts only.',
    'මෙම පිටුව SDA ගිණුම් සඳහා පමණි.',
    'இந்தப் பக்கம் SDA கணக்குகளுக்கு மட்டுமே.',
  ],
  'sda.yes': ['Yes', 'ඔව්', 'ஆம்'],
  'sda.no': ['No', 'නැත', 'இல்லை'],

  // Months
  'sda.m.1': ['January', 'ජනවාරි', 'ஜனவரி'],
  'sda.m.2': ['February', 'පෙබරවාරි', 'பெப்ரவரி'],
  'sda.m.3': ['March', 'මාර්තු', 'மார்ச்'],
  'sda.m.4': ['April', 'අප්‍රේල්', 'ஏப்ரல்'],
  'sda.m.5': ['May', 'මැයි', 'மே'],
  'sda.m.6': ['June', 'ජූනි', 'ஜூன்'],
  'sda.m.7': ['July', 'ජූලි', 'ஜூலை'],
  'sda.m.8': ['August', 'අගෝස්තු', 'ஆகஸ்ட்'],
  'sda.m.9': ['September', 'සැප්තැම්බර්', 'செப்டம்பர்'],
  'sda.m.10': ['October', 'ඔක්තෝබර්', 'அக்டோபர்'],
  'sda.m.11': ['November', 'නොවැම්බර්', 'நவம்பர்'],
  'sda.m.12': ['December', 'දෙසැම්බර්', 'டிசம்பர்'],

  // Mediums / types / streams
  'sda.medium.sinhala': ['Sinhala', 'සිංහල', 'சிங்களம்'],
  'sda.medium.tamil': ['Tamil', 'දෙමළ', 'தமிழ்'],
  'sda.medium.english': ['English', 'ඉංග්‍රීසි', 'ஆங்கிலம்'],
  'sda.medium.sinhala_tamil': ['Sinhala & Tamil', 'සිංහල සහ දෙමළ', 'சிங்களம் & தமிழ்'],
  'sda.medium.tamil_english': ['Tamil & English', 'දෙමළ සහ ඉංග්‍රීසි', 'தமிழ் & ஆங்கிலம்'],
  'sda.medium.sinhala_english': ['Sinhala & English', 'සිංහල සහ ඉංග්‍රීසි', 'சிங்களம் & ஆங்கிலம்'],
  'sda.medium.trilingual': [
    'Triple language (Sinhala, Tamil, English)',
    'ත්‍රිභාෂා (සිංහල, දෙමළ, ඉංග්‍රීසි)',
    'மும்மொழி (சிங்களம், தமிழ், ஆங்கிலம்)',
  ],
  'sda.type.government': ['Government', 'රජයේ', 'அரசு'],
  'sda.type.private': ['Private', 'පෞද්ගලික', 'தனியார்'],
  'sda.type.semi_government': ['Semi-government', 'අර්ධ රාජ්‍ය', 'அரை அரசு'],
  'sda.type.ngo': ['NGO', 'රාජ්‍ය නොවන සංවිධාන', 'அரசு சாரா நிறுவனம்'],
  'sda.stream.art': ['Art', 'කලා', 'கலை'],
  'sda.stream.mathematics': ['Mathematics', 'ගණිත', 'கணிதம்'],
  'sda.stream.bio_science': ['Bio Science', 'ජීව විද්‍යා', 'உயிரியல் விஞ்ஞானம்'],
  'sda.stream.commerce': ['Commerce', 'වාණිජ', 'வணிகம்'],
  'sda.stream.et': ['Engineering Technology (ET)', 'ඉංජිනේරු තාක්ෂණවේදය (ET)', 'பொறியியல் தொழில்நுட்பம் (ET)'],
  'sda.stream.bst': ['Bio-system Technology (BST)', 'ජෛව පද්ධති තාක්ෂණවේදය (BST)', 'உயிர் முறைமை தொழில்நுட்பம் (BST)'],
  'sda.stream.vocational': ['Vocational', 'වෘත්තීය', 'தொழில்சார்'],

  // Sampath Pethikada
  'sda.pk.title': ['Sampath Pethikada Update', 'සම්පත් පෙට්ටිකඩ යාවත්කාලීන කිරීම', 'சம்பத் பெட்டிக்கடை புதுப்பிப்பு'],
  'sda.pk.subtitle': [
    'Keep your division’s schools, vocational institutes and industry information up to date.',
    'ඔබේ කොට්ඨාශයේ පාසල්, වෘත්තීය ආයතන සහ කර්මාන්ත තොරතුරු යාවත්කාලීනව තබා ගන්න.',
    'உங்கள் பிரிவின் பாடசாலைகள், தொழிற்பயிற்சி நிறுவனங்கள் மற்றும் தொழிற்றுறை தகவல்களை புதுப்பித்து வைக்கவும்.',
  ],
  'sda.pk.date_of_update': ['Date of update', 'යාවත්කාලීන කළ දිනය', 'புதுப்பித்த திகதி'],
  'sda.pk.sec_schools': ['1. Schools', '1. පාසල්', '1. பாடசாலைகள்'],
  'sda.pk.sec_institutes': ['2. Vocational institutes', '2. වෘත්තීය ආයතන', '2. தொழிற்பயிற்சி நிறுவனங்கள்'],
  'sda.pk.sec_industries': ['3. Information of industries', '3. කර්මාන්ත පිළිබඳ තොරතුරු', '3. தொழிற்றுறை தகவல்கள்'],
  'sda.pk.sec_self': [
    '4. Self-employment opportunities in the division',
    '4. කොට්ඨාශයේ ස්වයං රැකියා අවස්ථා',
    '4. பிரிவிலுள்ள சுயதொழில் வாய்ப்புகள்',
  ],
  'sda.pk.sec_population': ['5. Total population of the division', '5. කොට්ඨාශයේ මුළු ජනගහනය', '5. பிரிவின் மொத்த மக்கள்தொகை'],
  'sda.pk.sec_gn': ['6. Number of GN divisions', '6. ග්‍රාම නිලධාරී කොට්ඨාශ ගණන', '6. கிராம சேவகர் பிரிவுகளின் எண்ணிக்கை'],
  'sda.pk.system_gn_count': ['GN divisions in the system', 'පද්ධතියේ ඇති ග්‍රාම නිලධාරී කොට්ඨාශ', 'அமைப்பிலுள்ள கிராம சேவகர் பிரிவுகள்'],
  'sda.pk.save_profile': ['Save division information', 'කොට්ඨාශ තොරතුරු සුරකින්න', 'பிரிவு தகவலைச் சேமி'],

  'sda.pk.add_school': ['Add school', 'පාසලක් එක් කරන්න', 'பாடசாலையைச் சேர்'],
  'sda.pk.edit_school': ['Edit school', 'පාසල සංස්කරණය', 'பாடசாலையைத் திருத்து'],
  'sda.pk.school_type': ['Government / Private / Semi', 'රජයේ / පෞද්ගලික / අර්ධ රාජ්‍ය', 'அரசு / தனியார் / அரை அரசு'],
  'sda.pk.school_name': ['Name of school', 'පාසලේ නම', 'பாடசாலையின் பெயர்'],
  'sda.pk.medium': ['Medium', 'මාධ්‍යය', 'மொழிமூலம்'],
  'sda.pk.up_to_ol': ['Up to O/L', 'සා/පෙළ දක්වා', 'சா/த வரை'],
  'sda.pk.up_to_al': ['Up to A/L', 'උ/පෙළ දක්වා', 'உ/த வரை'],
  'sda.pk.al_streams': ['A/L subject streams', 'උ/පෙළ විෂය ධාරා', 'உ/த பாடத்துறைகள்'],
  'sda.pk.art_subjects': ['Art subjects', 'කලා විෂයන්', 'கலைப் பாடங்கள்'],
  'sda.pk.vocational_subjects': ['Vocational subjects', 'වෘත්තීය විෂයන්', 'தொழில்சார் பாடங்கள்'],
  'sda.pk.students_by_grade': ['Number of students in class', 'පන්තිවල සිසුන් සංඛ්‍යාව', 'வகுப்புகளிலுள்ள மாணவர் எண்ணிக்கை'],
  'sda.pk.grade': ['Grade', 'ශ්‍රේණිය', 'தரம்'],
  'sda.pk.empty_schools': ['No schools added yet.', 'තවම පාසල් එක් කර නැත.', 'இன்னும் பாடசாலைகள் சேர்க்கப்படவில்லை.'],

  'sda.pk.no_institute': [
    'No vocational institute in the division',
    'කොට්ඨාශයේ වෘත්තීය ආයතන නොමැත',
    'பிரிவில் தொழிற்பயிற்சி நிறுவனங்கள் இல்லை',
  ],
  'sda.pk.no_institute_blocked': [
    'Remove the listed institutes before selecting this option.',
    'මෙම විකල්පය තෝරන්නට පෙර ලැයිස්තුගත ආයතන ඉවත් කරන්න.',
    'இந்த விருப்பத்தைத் தேர்ந்தெடுக்கும் முன் பட்டியலிடப்பட்ட நிறுவனங்களை நீக்கவும்.',
  ],
  'sda.pk.add_institute': ['Add vocational institute', 'වෘත්තීය ආයතනයක් එක් කරන්න', 'தொழிற்பயிற்சி நிறுவனத்தைச் சேர்'],
  'sda.pk.edit_institute': ['Edit vocational institute', 'වෘත්තීය ආයතනය සංස්කරණය', 'தொழிற்பயிற்சி நிறுவனத்தைத் திருத்து'],
  'sda.pk.institute_name': ['Name of vocational institute', 'වෘත්තීය ආයතනයේ නම', 'தொழிற்பயிற்சி நிறுவனத்தின் பெயர்'],
  'sda.pk.tvec_reg_no': ['TVEC registration no.', 'TVEC ලියාපදිංචි අංකය', 'TVEC பதிவு எண்'],
  'sda.pk.courses': ['Course details', 'පාඨමාලා විස්තර', 'பாடநெறி விவரங்கள்'],
  'sda.pk.add_course': ['Add course', 'පාඨමාලාවක් එක් කරන්න', 'பாடநெறியைச் சேர்'],
  'sda.pk.course_name': ['Course name', 'පාඨමාලාවේ නම', 'பாடநெறியின் பெயர்'],
  'sda.pk.qualification': ['NVQ / Non-NVQ', 'NVQ / NVQ නොවන', 'NVQ / NVQ அல்லாத'],
  'sda.pk.nvq': ['NVQ', 'NVQ', 'NVQ'],
  'sda.pk.non_nvq': ['Non-NVQ', 'NVQ නොවන', 'NVQ அல்லாத'],
  'sda.pk.language': ['Language', 'භාෂාව', 'மொழி'],
  'sda.pk.duration': ['Course duration', 'පාඨමාලා කාලය', 'பாடநெறிக் காலம்'],
  'sda.pk.start_date': ['Start', 'ආරම්භය', 'தொடக்கம்'],
  'sda.pk.end_date': ['End', 'අවසානය', 'முடிவு'],
  'sda.pk.dropouts': ['Total drop-outs (last year)', 'පසුගිය වසරේ මුළු අතහැර ගිය ගණන', 'கடந்த ஆண்டின் மொத்த இடைவிலகல்'],
  'sda.pk.empty_institutes': ['No vocational institutes added yet.', 'තවම වෘත්තීය ආයතන එක් කර නැත.', 'இன்னும் நிறுவனங்கள் சேர்க்கப்படவில்லை.'],

  'sda.pk.ind_lt50': ['3.1 Less than 50 employees', '3.1 සේවකයින් 50ට අඩු', '3.1 50க்குக் குறைவான ஊழியர்கள்'],
  'sda.pk.ind_50_100': ['3.2 50 to 100 employees', '3.2 සේවකයින් 50 – 100', '3.2 50 முதல் 100 ஊழியர்கள்'],
  'sda.pk.ind_100_500': ['3.3 100 to 500 employees', '3.3 සේවකයින් 100 – 500', '3.3 100 முதல் 500 ஊழியர்கள்'],
  'sda.pk.ind_gt500': ['3.4 More than 500 employees', '3.4 සේවකයින් 500ට වැඩි', '3.4 500க்கு மேற்பட்ட ஊழியர்கள்'],
  'sda.pk.ind_none': ['3.5 No industries', '3.5 කර්මාන්ත නොමැත', '3.5 தொழிற்றுறைகள் இல்லை'],
  'sda.pk.ind_count_hint': ['Number of industries', 'කර්මාන්ත ගණන', 'தொழிற்றுறைகளின் எண்ணிக்கை'],

  // Plan
  'sda.plan.title': ['Monthly Programme Plan', 'මාසික වැඩසටහන් සැලැස්ම', 'மாதாந்த நிகழ்ச்சித் திட்டம்'],
  'sda.plan.subtitle': [
    'Expected number of programmes and beneficiaries for each month.',
    'එක් එක් මාසය සඳහා අපේක්ෂිත වැඩසටහන් සහ ප්‍රතිලාභීන් සංඛ්‍යාව.',
    'ஒவ்வொரு மாதத்துக்கும் எதிர்பார்க்கப்படும் நிகழ்ச்சிகள் மற்றும் பயனாளிகளின் எண்ணிக்கை.',
  ],
  'sda.plan.programme': ['Programme', 'වැඩසටහන', 'நிகழ்ச்சி'],
  'sda.plan.programmes': ['Programmes', 'වැඩසටහන්', 'நிகழ்ச்சிகள்'],
  'sda.plan.beneficiaries': ['Beneficiaries', 'ප්‍රතිලාභීන්', 'பயனாளிகள்'],
  'sda.plan.save': ['Save plan', 'සැලැස්ම සුරකින්න', 'திட்டத்தைச் சேமி'],
  'sda.plan.unsaved': ['You have unsaved changes', 'සුරැකී නැති වෙනස්කම් ඇත', 'சேமிக்கப்படாத மாற்றங்கள் உள்ளன'],

  // Shared programme-entry form
  'sda.entry.programme': ['Activity (programme)', 'ක්‍රියාකාරකම (වැඩසටහන)', 'செயற்பாடு (நிகழ்ச்சி)'],
  'sda.entry.beneficiaries': ['No. of beneficiaries', 'ප්‍රතිලාභීන් සංඛ්‍යාව', 'பயனாளிகளின் எண்ணிக்கை'],
  'sda.entry.target_beneficiaries': ['Targeted beneficiaries', 'ඉලක්කගත ප්‍රතිලාභීන් සංඛ්‍යාව', 'இலக்கு பயனாளிகள் எண்ணிக்கை'],
  'sda.entry.plan_ref': ['Plan ref.', 'සැලැස්ම අංකය', 'திட்ட இல.'],
  'sda.entry.place': ['Place', 'ස්ථානය', 'இடம்'],
  'sda.entry.activity_text': ['Description (please specify)', 'විස්තරය (සඳහන් කරන්න)', 'விவரம் (குறிப்பிடவும்)'],
  'sda.entry.free_place': ['Place (optional)', 'ස්ථානය (අවශ්‍ය නම්)', 'இடம் (விருப்பத்துக்குரியது)'],
  'sda.entry.district_secretariat': ['District Secretariat', 'දිස්ත්‍රික් ලේකම් කාර්යාලය', 'மாவட்டச் செயலகம்'],
  'sda.entry.no_place': ['No place needed for this entry.', 'මෙම සටහනට ස්ථානයක් අවශ්‍ය නැත.', 'இந்தப் பதிவுக்கு இடம் தேவையில்லை.'],
  'sda.entry.remarks': ['Other remarks', 'වෙනත් කරුණු', 'ஏனைய குறிப்புகள்'],
  'sda.entry.gn_division': ['GN division', 'ග්‍රාම නිලධාරී කොට්ඨාශය', 'கிராம சேவகர் பிரிவு'],
  'sda.entry.school': ['School', 'පාසල', 'பாடசாலை'],
  'sda.entry.exact_place': ['Exact place name', 'නිශ්චිත ස්ථානයේ නම', 'சரியான இடத்தின் பெயர்'],
  'sda.entry.ds_office': ['DS Office', 'ප්‍රාදේශීය ලේකම් කාර්යාලය', 'பிரதேச செயலகம்'],
  'sda.entry.school_or_gn_hint': [
    'Select a school, a GN division, or both.',
    'පාසලක්, ග්‍රාම නිලධාරී කොට්ඨාශයක් හෝ දෙකම තෝරන්න.',
    'பாடசாலை, கிராம சேவகர் பிரிவு அல்லது இரண்டையும் தேர்ந்தெடுக்கவும்.',
  ],
  'sda.entry.no_schools': [
    'No schools yet — add them in Sampath Pethikada first.',
    'තවම පාසල් නැත — මුලින් සම්පත් පෙට්ටිකඩ තුළ එක් කරන්න.',
    'இன்னும் பாடசாலைகள் இல்லை — முதலில் சம்பத் பெட்டிக்கடையில் சேர்க்கவும்.',
  ],
  'sda.entry.empty': ['No entries for this month.', 'මෙම මාසය සඳහා සටහන් නැත.', 'இந்த மாதத்துக்கு பதிவுகள் இல்லை.'],
  'sda.entry.required': ['Please fill the required fields.', 'අවශ්‍ය ක්ෂේත්‍ර පුරවන්න.', 'தேவையான புலங்களை நிரப்பவும்.'],

  // Activities
  'sda.act.title': ['Monthly Activities', 'මාසික ක්‍රියාකාරකම්', 'மாதாந்த செயற்பாடுகள்'],
  'sda.act.subtitle': [
    'Record the activities you carried out. Activities are chosen from the programme list.',
    'ඔබ සිදු කළ ක්‍රියාකාරකම් සටහන් කරන්න. ක්‍රියාකාරකම් වැඩසටහන් ලැයිස්තුවෙන් තෝරන්න.',
    'நீங்கள் மேற்கொண்ட செயற்பாடுகளைப் பதிவு செய்யவும். செயற்பாடுகள் நிகழ்ச்சிப் பட்டியலிலிருந்து தெரிவு செய்யப்படும்.',
  ],
  'sda.act.add': ['Add activity', 'ක්‍රියාකාරකමක් එක් කරන්න', 'செயற்பாட்டைச் சேர்'],
  'sda.act.edit': ['Edit activity', 'ක්‍රියාකාරකම සංස්කරණය', 'செயற்பாட்டைத் திருத்து'],
  'sda.act.where': ['Place implemented', 'ක්‍රියාත්මක කළ ස්ථානය', 'செயற்படுத்திய இடம்'],

  // Upcoming
  'sda.up.title': ['Upcoming Programmes', 'ඉදිරි වැඩසටහන්', 'எதிர்வரும் நிகழ்ச்சிகள்'],
  'sda.up.subtitle': [
    'Plan the programmes you will carry out. Cancelled programmes need a reason.',
    'ඔබ ක්‍රියාත්මක කිරීමට නියමිත වැඩසටහන් සැලසුම් කරන්න. අවලංගු කළ වැඩසටහන් සඳහා හේතුවක් අවශ්‍යයි.',
    'நீங்கள் நடத்தவுள்ள நிகழ்ச்சிகளைத் திட்டமிடுங்கள். ரத்து செய்யப்பட்டவற்றுக்கு காரணம் அவசியம்.',
  ],
  'sda.up.add': ['Add upcoming programme', 'ඉදිරි වැඩසටහනක් එක් කරන්න', 'எதிர்வரும் நிகழ்ச்சியைச் சேர்'],
  'sda.up.edit': ['Edit upcoming programme', 'ඉදිරි වැඩසටහන සංස්කරණය', 'எதிர்வரும் நிகழ்ச்சியைத் திருத்து'],
  'sda.up.where': ['Proposed place', 'යෝජිත ස්ථානය', 'முன்மொழியப்பட்ட இடம்'],
  'sda.up.status': ['Status', 'තත්ත්වය', 'நிலை'],
  'sda.up.planned': ['Planned', 'සැලසුම් කළ', 'திட்டமிடப்பட்டது'],
  'sda.up.cancelled': ['Cancelled', 'අවලංගු කළ', 'ரத்து செய்யப்பட்டது'],
  'sda.up.cancel_programme': ['Cancel programme', 'වැඩසටහන අවලංගු කරන්න', 'நிகழ்ச்சியை ரத்து செய்'],
  'sda.up.reinstate': ['Reinstate', 'යළි සක්‍රීය කරන්න', 'மீண்டும் செயல்படுத்து'],
  'sda.up.cancel_reason': ['Reason for cancellation', 'අවලංගු කිරීමේ හේතුව', 'ரத்து செய்வதற்கான காரணம்'],
  'sda.up.cancel_reason_required': [
    'Please give the reason for cancelling this programme.',
    'මෙම වැඩසටහන අවලංගු කිරීමේ හේතුව සඳහන් කරන්න.',
    'இந்த நிகழ்ச்சியை ரத்து செய்வதற்கான காரணத்தைக் குறிப்பிடவும்.',
  ],
};

function pick(i: 0 | 1 | 2): Record<string, string> {
  return Object.fromEntries(Object.entries(ROWS).map(([k, v]) => [k, v[i]]));
}

export const SDA_TRANSLATIONS = {
  en: pick(0),
  si: pick(1),
  ta: pick(2),
};
