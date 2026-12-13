// Moon and spacecraft positions, plus the descriptive texts shown in the UI.
import { DEG, type Elements, positionAt, type Vec3 } from "./orbit";
import type { SpacecraftData } from "./data";

/** Geocentric ecliptic position of the Moon (AU), mean-element model, ~1-2 deg accuracy. */
export function moonGeocentric(jd: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const d = jd - 2_451_545.0;
  const meanAnomaly = 134.963 + 13.064993 * d;
  const node = 125.045 - 0.0529538 * d;
  const longPerigee = 83.353 + 0.111404 * d;
  const el: Elements = {
    a: 384_400 / 149_597_870.7,
    e: 0.0549,
    i: 5.145 * DEG,
    node: node * DEG,
    peri: (longPerigee - node) * DEG,
    m0: meanAnomaly * DEG,
    epoch: jd,
  };
  return positionAt(el, jd, out);
}

/** Linear interpolation in the Horizons samples; null outside the covered time range. */
export function spacecraftGeocentric(sc: SpacecraftData, jd: number, out: Vec3 = [0, 0, 0]): Vec3 | null {
  const s = sc.samples;
  if (s.length === 0 || jd < s[0][0] || jd > s[s.length - 1][0]) return null;
  let lo = 0;
  let hi = s.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (s[mid][0] <= jd) lo = mid;
    else hi = mid;
  }
  const t = s[hi][0] === s[lo][0] ? 0 : (jd - s[lo][0]) / (s[hi][0] - s[lo][0]);
  for (let k = 0; k < 3; k++) out[k] = s[lo][k + 1] + (s[hi][k + 1] - s[lo][k + 1]) * t;
  return out;
}

export interface TelescopeInfo {
  agency: string;
  launch: string;
  orbit: string;
  what: string;
  active: boolean;
}

export const TELESCOPES: Record<string, TelescopeInfo> = {
  jwst: {
    agency: "NASA, ESA, CSA", launch: "25.12.2021",
    orbit: "Гало-орбита вокруг точки Лагранжа L2, ~1,5 млн км от Земли",
    what: "Самый большой космический телескоп: зеркало 6,5 м, смотрит в инфракрасном свете на первые галактики и атмосферы экзопланет.",
    active: true,
  },
  euclid: {
    agency: "ESA", launch: "01.07.2023",
    orbit: "Гало-орбита вокруг точки L2",
    what: "Составляет 3D-карту миллиардов галактик, чтобы понять тёмную материю и тёмную энергию.",
    active: true,
  },
  gaia: {
    agency: "ESA", launch: "19.12.2013",
    orbit: "Работала у точки L2; в 2025 году выключена и уведена на орбиту вокруг Солнца",
    what: "Измерила положения и движения почти двух миллиардов звёзд — самая точная карта Галактики.",
    active: false,
  },
  tess: {
    agency: "NASA", launch: "18.04.2018",
    orbit: "Вытянутая орбита вокруг Земли в резонансе с Луной, виток ~13,7 суток",
    what: "Ищет планеты у соседних звёзд по крошечным затмениям.",
    active: true,
  },
  chandra: {
    agency: "NASA", launch: "23.07.1999",
    orbit: "Вытянутая орбита вокруг Земли, до ~134 000 км, виток ~64 часа",
    what: "Рентгеновский телескоп: видит чёрные дыры, остатки сверхновых и горячий газ скоплений галактик.",
    active: true,
  },
  hubble: {
    agency: "NASA, ESA", launch: "24.04.1990",
    orbit: "Низкая орбита, ~500 км над Землёй, виток ~95 минут",
    what: "Легендарный телескоп с зеркалом 2,4 м; работает больше 35 лет.",
    active: true,
  },
  spitzer: {
    agency: "NASA", launch: "25.08.2003",
    orbit: "Вокруг Солнца, медленно отстаёт от Земли",
    what: "Инфракрасный телескоп; выключен 30.01.2020, но продолжает лететь по своей орбите.",
    active: false,
  },
  kepler: {
    agency: "NASA", launch: "07.03.2009",
    orbit: "Вокруг Солнца, следом за Землёй",
    what: "Нашёл больше 2600 подтверждённых экзопланет; выключен 30.10.2018.",
    active: false,
  },
};

export const PLANET_FACTS: Record<string, string> = {
  mercury: "Ближайшая к Солнцу планета. Год там длится 88 земных суток.",
  venus: "Самая горячая планета: около +465 °C из-за плотной атмосферы.",
  earth: "Наш дом. Приблизь камеру — увидишь Луну и космические телескопы.",
  mars: "Красная планета. Там сейчас работают марсоходы.",
  jupiter: "Самая большая планета. Её притяжение формирует пояс астероидов.",
  saturn: "Планета с самыми яркими кольцами.",
  uranus: "Вращается, «лёжа на боку».",
  neptune: "Самая далёкая планета; ветры там до 2000 км/ч.",
};

export interface SatelliteInfo { ru: string; en: string; fact: string; partial?: boolean }

/** Major moons of the other planets: names and a short fact for the card. */
export const SATELLITES: Record<string, SatelliteInfo> = {
  phobos: { ru: "Фобос", en: "Phobos", fact: "Облетает Марс быстрее, чем Марс вращается, и медленно падает на него: через ~50 млн лет разрушится." },
  deimos: { ru: "Деймос", en: "Deimos", fact: "Крошечная картофелина 12 км в поперечнике, с Марса выглядит как яркая звезда." },
  io: { ru: "Ио", en: "Io", fact: "Самое вулканическое тело Солнечной системы: больше 400 действующих вулканов." },
  europa: { ru: "Европа", en: "Europa", fact: "Под ледяной корой — солёный океан, где может быть жизнь. Туда летит зонд Europa Clipper." },
  ganymede: { ru: "Ганимед", en: "Ganymede", fact: "Самый большой спутник в Солнечной системе: больше Меркурия, есть своё магнитное поле." },
  callisto: { ru: "Каллисто", en: "Callisto", fact: "Самая изрытая кратерами поверхность: она почти не менялась 4 млрд лет." },
  mimas: { ru: "Мимас", en: "Mimas", fact: "Огромный кратер Гершель делает его похожим на «Звезду Смерти»." },
  enceladus: { ru: "Энцелад", en: "Enceladus", fact: "Из трещин на южном полюсе бьют гейзеры воды из подлёдного океана." },
  tethys: { ru: "Тефида", en: "Tethys", fact: "Почти целиком из водяного льда; через него тянется каньон Итака длиной 2000 км." },
  dione: { ru: "Диона", en: "Dione", fact: "Покрыта яркими ледяными обрывами высотой в сотни метров." },
  rhea: { ru: "Рея", en: "Rhea", fact: "Второй по размеру спутник Сатурна, ледяной и сильно избитый кратерами." },
  titan: { ru: "Титан", en: "Titan", fact: "Плотная оранжевая атмосфера, озёра и реки из жидкого метана. В 2028 году туда полетит вертолёт Dragonfly." },
  iapetus: { ru: "Япет", en: "Iapetus", fact: "Одна половина чёрная как уголь, другая белая как снег; по экватору — горный хребет." },
  miranda: { ru: "Миранда", en: "Miranda", partial: true, fact: "Лоскутная поверхность с обрывом Верона-Рупес — около 20 км, самый высокий известный обрыв." },
  ariel: { ru: "Ариэль", en: "Ariel", partial: true, fact: "Самый яркий спутник Урана, с длинными долинами-разломами." },
  umbriel: { ru: "Умбриэль", en: "Umbriel", partial: true, fact: "Самый тёмный из крупных спутников Урана; на нём загадочное светлое кольцо Вунда." },
  titania: { ru: "Титания", en: "Titania", partial: true, fact: "Крупнейший спутник Урана, с каньонами длиной в сотни километров." },
  oberon: { ru: "Оберон", en: "Oberon", partial: true, fact: "Самый далёкий из крупных спутников Урана, старый и кратерированный." },
  triton: { ru: "Тритон", en: "Triton", partial: true, fact: "Летит в обратную сторону — вероятно, захваченный объект пояса Койпера. На нём азотные гейзеры." },
};

export interface RealEventText { place: string; text: string }

/** Real impacts: where they fell and what happened (confirmed facts only). */
export const REAL_EVENTS: Record<string, RealEventText> = {
  "2008 TC3": { place: "Судан, Нубийская пустыня", text: "Первый астероид, чьё падение предсказали заранее — примерно за 19 часов. Потом в пустыне нашли около 600 осколков: метеорит Альмахата Ситта." },
  "2014 AA": { place: "Атлантический океан", text: "Второй астероид, открытый до столкновения. Упал в океан у берегов Западной Африки." },
  "2018 LA": { place: "Ботсвана", text: "Огненный шар снимали на видео в ЮАР и Ботсване; в заповеднике потом нашли осколки." },
  "2019 MO": { place: "Карибское море, у Пуэрто-Рико", text: "Открыт обзорным телескопом ATLAS на Гавайях примерно за полдня до падения." },
  "2022 EB5": { place: "Норвежское море, у острова Ян-Майен", text: "Открыт всего за 2 часа до падения венгерским астрономом Кристианом Шарнецки." },
  "2022 WJ1": { place: "Онтарио, Канада", text: "Открыт за несколько часов; вспышку над Онтарио видели жители Канады и США." },
  "2023 CX1": { place: "Нормандия, Франция", text: "Открыт Кристианом Шарнецки за несколько часов до падения; осколки нашли во Франции — метеорит Сен-Пьер-ле-Вижер." },
  "2024 BX1": { place: "Под Берлином, Германия", text: "Открыт Кристианом Шарнецки примерно за 3 часа до падения; вскоре под Берлином нашли осколки — метеорит Рибек." },
  "2024 RW1": { place: "Остров Лусон, Филиппины", text: "Огненный шар над Филиппинами видели и снимали на видео." },
  "2024 XA1": { place: "Якутия, Россия", text: "Маленький астероид, открытый за несколько часов до падения; болид наблюдали над Якутией." },
  chelyabinsk: { place: "Челябинск, Россия", text: "Не был замечен заранее: летел со стороны Солнца. Ударная волна выбила стёкла примерно в 7 тысячах зданий, около 1,5 тысячи человек получили травмы, в основном от осколков стекла. Крупнейший обломок, около 650 кг, подняли со дна озера Чебаркуль." },
};

export const PLANET_GENITIVE: Record<string, string> = {
  mars: "Марса", jupiter: "Юпитера", saturn: "Сатурна", uranus: "Урана", neptune: "Нептуна",
};

export const CLASS_TEXT: Record<string, { name: string; text: string }> = {
  APO: { name: "Аполлон", text: "пересекает орбиту Земли, большая часть орбиты снаружи" },
  AMO: { name: "Амур", text: "подходит к орбите Земли снаружи, но не пересекает её" },
  ATE: { name: "Атон", text: "пересекает орбиту Земли, большая часть орбиты внутри" },
  IEO: { name: "Атира", text: "вся орбита внутри орбиты Земли" },
};

/** Russian names for well-known asteroids, used by the search box. */
export const SEARCH_ALIASES: Record<string, string> = {
  "апофис": "99942",
  "бенну": "101955",
  "эрос": "433",
  "дидим": "65803",
  "диморф": "65803",
  "рюгу": "162173",
  "итокава": "25143",
  "тоутатис": "4179",
  "фаэтон": "3200",
  "ганимед": "1036",
};
