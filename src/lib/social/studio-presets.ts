/**
 * What a person chooses instead of describing: how the camera moves, the lens, the light, the look and the effect.
 * Every choice adds plain English words to the request, so it works with any model and nobody has to know the terms.
 */
type Words = { ru: string; en: string; kk: string };
export type PresetGroup = "camera" | "shot" | "lens" | "light" | "look" | "effect" | "mood";
export type Preset = { id: string; group: PresetGroup; name: Words; words: string };
const at = (group: PresetGroup) => (id: string, ru: string, en: string, kk: string, words: string): Preset => ({ id, group, name: { ru, en, kk }, words });
const camera = at("camera"), shot = at("shot"), lens = at("lens"), light = at("light"), look = at("look"), effect = at("effect"), mood = at("mood");

export const PRESET_GROUPS: { id: PresetGroup; name: Words; /** One of them at a time. */ single: boolean }[] = [
  { id: "camera", name: { ru: "Движение камеры", en: "Camera move", kk: "Камера қозғалысы" }, single: false },
  { id: "shot", name: { ru: "План", en: "Shot", kk: "План" }, single: true },
  { id: "lens", name: { ru: "Объектив", en: "Lens", kk: "Объектив" }, single: true },
  { id: "light", name: { ru: "Свет", en: "Light", kk: "Жарық" }, single: true },
  { id: "look", name: { ru: "Стиль", en: "Look", kk: "Стиль" }, single: true },
  { id: "mood", name: { ru: "Настроение", en: "Mood", kk: "Көңіл күй" }, single: true },
  { id: "effect", name: { ru: "Эффект", en: "Effect", kk: "Эффект" }, single: true },
];

export const PRESETS: readonly Preset[] = [
  camera("static", "Стоит на месте", "Static", "Қозғалмайды", "Locked-off static camera on a tripod, no camera movement"),
  camera("push-in", "Медленный наезд", "Push in", "Баяу жақындау", "The camera slowly dollies in towards the subject"),
  camera("pull-out", "Отъезд", "Pull out", "Алыстау", "The camera smoothly dollies out, revealing the surroundings"),
  camera("crash-zoom", "Резкий зум", "Crash zoom", "Шұғыл зум", "A sudden fast crash zoom into the subject"),
  camera("dolly-zoom", "Эффект головокружения", "Dolly zoom", "Бас айналу эффектісі", "A dolly zoom: the camera moves back while zooming in, the background warps behind the subject"),
  camera("orbit", "Облёт вокруг", "360 orbit", "Айнала ұшу", "The camera makes a full smooth 360-degree orbit around the subject"),
  camera("arc", "Дуга", "Arc", "Доға", "The camera arcs halfway around the subject at eye level"),
  camera("bullet-time", "Замершее время", "Bullet time", "Тоқтаған уақыт", "Bullet time: the action freezes in mid-air while the camera rotates around it"),
  camera("pan-left", "Поворот влево", "Pan left", "Солға бұрылу", "The camera pans smoothly to the left"),
  camera("pan-right", "Поворот вправо", "Pan right", "Оңға бұрылу", "The camera pans smoothly to the right"),
  camera("whip-pan", "Рывок в сторону", "Whip pan", "Күрт бұрылу", "A fast whip pan with motion blur"),
  camera("tilt-up", "Взгляд вверх", "Tilt up", "Жоғары қарау", "The camera tilts up from the ground to the top of the subject"),
  camera("tilt-down", "Взгляд вниз", "Tilt down", "Төмен қарау", "The camera tilts down slowly"),
  camera("truck", "Проезд сбоку", "Truck", "Қырынан жүру", "The camera trucks sideways alongside the subject with parallax in the foreground"),
  camera("follow", "Следом за героем", "Follow", "Кейіпкер соңынан", "A steady tracking shot follows the subject from behind"),
  camera("lead", "Перед героем", "Lead", "Кейіпкер алдында", "The camera moves backwards in front of the walking subject"),
  camera("crane-up", "Кран вверх", "Crane up", "Кран жоғары", "A crane shot rises high above the scene"),
  camera("crane-down", "Кран вниз", "Crane down", "Кран төмен", "A crane shot descends from above to eye level"),
  camera("fpv", "Полёт дрона", "FPV drone", "Дрон ұшуы", "A dynamic FPV drone flight diving and weaving through the scene"),
  camera("aerial", "С высоты", "Aerial", "Биіктен", "A wide aerial drone shot gliding over the location"),
  camera("top-down", "Сверху вниз", "Top down", "Тік жоғарыдан", "A straight top-down overhead view that slowly rotates"),
  camera("handheld", "С рук", "Handheld", "Қолдан", "Natural handheld camera with subtle shake"),
  camera("snorricam", "Камера на герое", "Body mount", "Кейіпкердегі камера", "A body-mounted camera fixed on the actor's face while the background moves"),
  camera("pov", "Из глаз", "POV", "Көзімен", "First-person point of view shot"),
  camera("through", "Сквозь предмет", "Fly through", "Зат арқылы", "The camera flies through an opening and into the scene beyond"),
  camera("roll", "Вращение", "Roll", "Айналу", "The camera rolls around its axis"),
  camera("hyperlapse", "Гиперлапс", "Hyperlapse", "Гиперлапс", "A hyperlapse moving fast through the place while time speeds up"),
  camera("timelapse", "Таймлапс", "Timelapse", "Таймлапс", "A timelapse with clouds, light and people rushing by"),
  camera("slow-motion", "Замедленно", "Slow motion", "Баяу", "Captured in ultra slow motion"),
  camera("rack-focus", "Перевод фокуса", "Rack focus", "Фокус ауысуы", "The focus racks from the foreground to the background"),
  camera("one-take", "Одним кадром", "One take", "Бір кадрмен", "One continuous unbroken take"),
  shot("extreme-close", "Деталь", "Extreme close-up", "Деталь", "Extreme close-up shot"), shot("close", "Крупный", "Close-up", "Ірі", "Close-up shot"), shot("medium", "Средний", "Medium", "Орташа", "Medium shot from the waist up"),
  shot("full", "В полный рост", "Full", "Толық бойы", "Full shot of the whole figure"), shot("wide", "Общий", "Wide", "Жалпы", "Wide establishing shot"), shot("low-angle", "Снизу", "Low angle", "Төменнен", "Low-angle shot looking up"),
  shot("high-angle", "Сверху", "High angle", "Жоғарыдан", "High-angle shot looking down"), shot("over-shoulder", "Из-за плеча", "Over the shoulder", "Иық артынан", "Over-the-shoulder shot"), shot("dutch", "С наклоном", "Dutch angle", "Қиғаш", "Tilted Dutch angle"),
  lens("wide-24", "24 мм, широкий", "24 mm wide", "24 мм, кең", "24mm wide-angle lens"), lens("normal-35", "35 мм, как глаз", "35 mm", "35 мм", "35mm lens"), lens("portrait-85", "85 мм, портрет", "85 mm portrait", "85 мм, портрет", "85mm portrait lens, shallow depth of field, creamy bokeh"),
  lens("anamorphic", "Анаморфот", "Anamorphic", "Анаморфот", "Anamorphic lens with oval bokeh and horizontal flares"), lens("macro", "Макро", "Macro", "Макро", "Macro lens showing tiny details"), lens("fisheye", "Рыбий глаз", "Fisheye", "Балық көз", "Fisheye lens"), lens("telephoto", "Телевик", "Telephoto", "Телеобъектив", "Long telephoto lens with compressed perspective"),
  light("golden-hour", "Золотой час", "Golden hour", "Алтын сағат", "Warm golden hour sunlight with long shadows"), light("blue-hour", "Синий час", "Blue hour", "Көк сағат", "Cool blue hour twilight"), light("neon", "Неон", "Neon", "Неон", "Neon signs reflecting on wet surfaces"),
  light("soft", "Мягкий", "Soft", "Жұмсақ", "Soft diffused window light"), light("hard", "Жёсткий", "Hard", "Қатты", "Hard directional light with crisp shadows"), light("backlight", "Контровой", "Backlight", "Қарсы жарық", "Strong backlight with a glowing rim around the subject"),
  light("candle", "Свечи", "Candlelight", "Шам", "Warm flickering candlelight"), light("studio", "Студия", "Studio", "Студия", "Clean studio lighting on a seamless background"), light("volumetric", "Лучи в дымке", "Light rays", "Тұмандағы сәуле", "Volumetric light rays through haze"), light("moon", "Лунный", "Moonlight", "Ай жарығы", "Cold moonlight at night"),
  look("cinema", "Кино", "Cinematic", "Кино", "Cinematic film look, rich colour grading, subtle film grain"), look("real", "Как в жизни", "Realistic", "Шынайы", "Photorealistic, natural colours, true-to-life detail"), look("noir", "Нуар", "Noir", "Нуар", "Black and white film noir with deep contrast"),
  look("vhs", "Кассета 90-х", "VHS", "90-жылдар кассетасы", "1990s VHS camcorder look with tape noise"), look("super8", "Плёнка 8 мм", "Super 8", "8 мм таспа", "Vintage Super 8 film, faded colours, light leaks"), look("anime", "Аниме", "Anime", "Аниме", "Hand-drawn anime style"),
  look("cartoon", "3D-мультфильм", "3D cartoon", "3D мультфильм", "Stylised 3D animated film look with soft shapes"), look("clay", "Пластилин", "Claymation", "Ермексаз", "Stop-motion claymation"), look("paper", "Бумага", "Paper craft", "Қағаз", "Layered paper cut-out animation"), look("watercolor", "Акварель", "Watercolour", "Акварель", "Living watercolour painting"),
  look("cyberpunk", "Киберпанк", "Cyberpunk", "Киберпанк", "Cyberpunk city aesthetics"), look("doc", "Документальный", "Documentary", "Деректі", "Observational documentary style"), look("ad", "Реклама товара", "Product ad", "Тауар жарнамасы", "Premium product commercial, macro details, spotless surfaces"), look("fashion", "Мода", "Fashion", "Сән", "High-fashion editorial film"), look("pixel", "Пиксели", "Pixel art", "Пиксель", "Animated pixel art"),
  mood("calm", "Спокойное", "Calm", "Тыныш", "Calm, unhurried mood"), mood("tense", "Напряжённое", "Tense", "Шиеленіс", "Tense, suspenseful mood"), mood("joy", "Радостное", "Joyful", "Қуанышты", "Joyful, energetic mood"), mood("dream", "Как во сне", "Dreamy", "Түстегідей", "Dreamlike, floating atmosphere"), mood("epic", "Эпичное", "Epic", "Эпикалық", "Epic, monumental mood"), mood("sad", "Грустное", "Melancholic", "Мұңды", "Quiet melancholic mood"),
  effect("rain", "Дождь", "Rain", "Жаңбыр", "Heavy rain with splashes"), effect("snow", "Снег", "Snow", "Қар", "Large snowflakes slowly falling"), effect("fog", "Туман", "Fog", "Тұман", "Thick drifting fog"), effect("fire", "Огонь", "Fire", "От", "Flames and glowing embers in the air"),
  effect("sparks", "Искры", "Sparks", "Ұшқын", "Showers of bright sparks"), effect("explosion", "Взрыв позади", "Blast behind", "Артта жарылыс", "A huge cinematic explosion in the background while the subject walks on"), effect("disintegrate", "Рассыпается", "Disintegrate", "Шашылу", "The subject disintegrates into drifting particles"), effect("levitate", "Парит", "Levitation", "Қалықтау", "The subject slowly levitates above the ground"),
  effect("morph", "Превращение", "Morph", "Түрлену", "The subject seamlessly morphs into something else"), effect("portal", "Портал", "Portal", "Портал", "A glowing portal opens"), effect("underwater", "Под водой", "Underwater", "Су астында", "Everything happens underwater with caustic light"), effect("petals", "Лепестки", "Petals", "Гүл жапырағы", "Flower petals swirl in the wind"), effect("glitch", "Помехи", "Glitch", "Кедергі", "Digital glitch distortions"), effect("giant", "Великан", "Giant", "Алып", "The subject is gigantic compared with the city around it"),
];
const BY_ID = new Map(PRESETS.map((item) => [item.id, item]));
export const presetOf = (id: string) => BY_ID.get(id);
export const presetWords = (ids: readonly string[]) => ids.map((id) => BY_ID.get(id)?.words).filter(Boolean).join(". ");

/** Ready ideas: a request, its presets and its shape. */
export type Template = { id: string; name: Words; prompt: Words; presets: string[]; aspect: "16:9" | "9:16" | "1:1"; seconds: number };
export const TEMPLATES: readonly Template[] = [
  { id: "product", name: { ru: "Ролик товара", en: "Product clip", kk: "Тауар ролигі" }, prompt: { ru: "Флакон духов на мокром чёрном камне, капли воды стекают по стеклу, вокруг медленно плывёт дымка", en: "A perfume bottle on wet black stone, water drops run down the glass, mist slowly drifts around", kk: "Дымқыл қара тас үстіндегі әтір құтысы, әйнекпен су тамшылары ағады, айналада тұман жүзеді" }, presets: ["arc", "macro", "backlight", "ad"], aspect: "1:1", seconds: 6 },
  { id: "place", name: { ru: "Полёт над местом", en: "Over a place", kk: "Жер үстімен ұшу" }, prompt: { ru: "Горное озеро на рассвете, над водой поднимается туман, лес отражается в воде", en: "A mountain lake at dawn, mist rises over the water, the forest is reflected in it", kk: "Таңғы тау көлі, су үстінен тұман көтеріледі, орман суда көрінеді" }, presets: ["aerial", "golden-hour", "real"], aspect: "16:9", seconds: 8 },
  { id: "hero", name: { ru: "Герой идёт", en: "A hero walks", kk: "Кейіпкер жүреді" }, prompt: { ru: "Женщина в длинном пальто идёт по ночной улице после дождя, вывески отражаются в лужах", en: "A woman in a long coat walks down a night street after rain, signs are reflected in puddles", kk: "Ұзын пальтолы әйел жаңбырдан кейінгі түнгі көшемен жүреді, маңдайшалар шалшықта көрінеді" }, presets: ["follow", "anamorphic", "neon", "cinema"], aspect: "16:9", seconds: 8 },
  { id: "story", name: { ru: "История на телефон", en: "Phone story", kk: "Телефонға тарих" }, prompt: { ru: "Бариста наливает молоко в чашку и рисует сердце, пар поднимается к окну", en: "A barista pours milk into a cup and draws a heart, steam rises towards the window", kk: "Бариста кеседегі сүтпен жүрек салады, бу терезеге көтеріледі" }, presets: ["push-in", "close", "soft"], aspect: "9:16", seconds: 6 },
  { id: "cartoon", name: { ru: "Мультфильм", en: "Cartoon", kk: "Мультфильм" }, prompt: { ru: "Рыжий лис в вязаном шарфе бежит по снежному лесу и ловит снежинки", en: "A red fox in a knitted scarf runs through a snowy forest catching snowflakes", kk: "Тоқыма бөкебайлы түлкі қарлы орманда жүгіріп, қар ұшқындарын ұстайды" }, presets: ["truck", "cartoon", "joy"], aspect: "16:9", seconds: 8 },
  { id: "freeze", name: { ru: "Замершее время", en: "Frozen time", kk: "Тоқтаған уақыт" }, prompt: { ru: "Танцор в прыжке, вокруг застыли брызги разноцветной краски", en: "A dancer in mid-jump, splashes of colourful paint hang frozen around", kk: "Секірген биші, айналасында түрлі түсті бояу шашырандысы қатып қалған" }, presets: ["bullet-time", "studio"], aspect: "16:9", seconds: 5 },
];
