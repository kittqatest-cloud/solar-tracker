// Missions: facts and small physics models for the "Missions" section (texts in Russian).

// ---------- defend the Earth: a DART-like kinetic impactor ----------

/** NASA DART (2022): 580 kg at 6.1 km/s; momentum enhancement β ≈ 3.6 measured at Dimorphos. */
export const DART = { massKg: 580, speedMs: 6100, beta: 3.6 };

export interface Deflection {
  dvMs: number; // velocity change of the asteroid, m/s
  missKm: number; // shift along the track at the impact date
  captureKm: number; // Earth's effective radius including gravitational focusing
  saved: boolean;
}

/**
 * Along-track push Δv applied t before the encounter shifts the arrival point by about
 * 3·Δv·t (a standard rule of thumb for small along-track changes). Earth's gravity pulls
 * passing bodies in, so a miss must exceed R·sqrt(1 + v_esc² / v_inf²).
 */
export function deflect(asteroidMassKg: number, probes: number, yearsBefore: number, vInfKms: number): Deflection {
  const dvMs = (DART.beta * DART.massKg * DART.speedMs * probes) / asteroidMassKg;
  const t = yearsBefore * 365.25 * 86400;
  const missKm = (3 * dvMs * t) / 1000;
  const captureKm = 6371 * Math.sqrt(1 + (11.19 / Math.max(vInfKms, 0.5)) ** 2);
  return { dvMs, missKm, captureKm, saved: missKm > captureKm };
}

export function asteroidMassKg(diameterM: number, density = 2000): number {
  return (density * Math.PI * diameterM ** 3) / 6;
}

// ---------- composition (spectral classes) ----------

export type CompGroup = "C" | "S" | "X" | "V";

export const COMPOSITION: Record<CompGroup, { name: string; color: [number, number, number]; text: string; density: number }> = {
  C: { name: "Углистый (C)", color: [0.45, 0.55, 0.75], density: 1300, text: "Тёмный, богат углеродом и водой, связанной в минералах. Вода — это питьё, кислород и ракетное топливо для будущих экспедиций." },
  S: { name: "Каменный (S)", color: [0.85, 0.7, 0.45], density: 2700, text: "Силикатные камни с вкраплениями железа и никеля. Самый частый тип среди околоземных астероидов." },
  X: { name: "Тип X, возможно металл", color: [0.8, 0.82, 0.86], density: 3500, text: "Часто металлический: железо, никель, иногда платиновые металлы. Но тип X бывает и не металлическим — точно скажет только зонд." },
  V: { name: "Базальтовый (V)", color: [0.75, 0.45, 0.65], density: 3000, text: "Кусочек коры большого астероида Веста, выбитый ударом. Похож на застывшую лаву." },
};

/** Spectral class (SMASSII or Tholen) to a broad composition group. */
export function compGroup(spec: string | null | undefined): CompGroup | null {
  if (!spec) return null;
  const c = spec.trim()[0]?.toUpperCase();
  if (!c) return null;
  if ("CBDTFG".includes(c)) return "C";
  if ("SQKLAOR".includes(c)) return "S";
  if ("XMEP".includes(c)) return "X";
  if (c === "V") return "V";
  return null;
}

/** Missions that brought pieces of asteroids to Earth or are on their way. */
export const SAMPLE_MISSIONS = [
  { name: "Hayabusa (Япония)", pdes: "25143", target: "Итокава, тип S", text: "Первым привёз частицы астероида: в 2010 году капсула вернулась с крошечными пылинками каменного астероида Итокава." },
  { name: "Hayabusa2 (Япония)", pdes: "162173", target: "Рюгу, тип C", text: "Выстрелил в астероид Рюгу медным снарядом, собрал грунт и в 2020 году вернул на Землю 5,4 грамма. В нём нашли воду в минералах и органические молекулы." },
  { name: "OSIRIS-REx (NASA)", pdes: "101955", target: "Бенну, тип B (углистый)", text: "Коснулся Бенну «рукой» и в 2023 году доставил 121,6 грамма грунта — самый большой образец астероида на Земле. В нём есть вода в минералах и углерод." },
  { name: "Psyche (NASA)", pdes: null, target: "Психея, тип M", text: "Летит к металлическому астероиду Психея в главном поясе, прибытие в 2029 году. Это может быть обнажённое ядро древней планеты." },
];

// ---------- Hubble servicing missions ----------

export const HUBBLE_MISSIONS = [
  {
    id: "sm1", name: "Миссия 1 · «Очки» для Хаббла", flight: "Шаттл Endeavour, STS-61", dates: "2–13 декабря 1993",
    story: "После запуска оказалось, что главное зеркало отшлифовано с ошибкой в 2 микрона — в 50 раз тоньше волоса, но снимки вышли размытыми. Астронавты поставили «очки».",
    tasks: ["Установить корректор COSTAR — «очки» для приборов", "Заменить камеру на новую WFPC2 со встроенной коррекцией", "Поставить новые солнечные панели", "Заменить гироскопы"],
  },
  {
    id: "sm2", name: "Миссия 2 · Новые глаза", flight: "Шаттл Discovery, STS-82", dates: "11–21 февраля 1997",
    story: "Хаббл получил новые научные приборы и стал видеть в инфракрасном свете.",
    tasks: ["Установить спектрограф STIS", "Установить инфракрасную камеру NICMOS", "Заменить блок навигации", "Залатать теплоизоляцию"],
  },
  {
    id: "sm3a", name: "Миссия 3A · Спасение", flight: "Шаттл Discovery, STS-103", dates: "19–27 декабря 1999",
    story: "Гироскопы, которые помогают телескопу точно наводиться, ломались один за другим — Хаббл ушёл в безопасный режим. Срочная миссия под Рождество.",
    tasks: ["Заменить все шесть гироскопов", "Поставить новый бортовой компьютер", "Заменить датчик точного наведения", "Поставить новый передатчик"],
  },
  {
    id: "sm3b", name: "Миссия 3B · Новая камера", flight: "Шаттл Columbia, STS-109", dates: "1–12 марта 2002",
    story: "Хаббл получил камеру ACS, которая сделала знаменитые снимки самых далёких галактик.",
    tasks: ["Установить камеру ACS", "Поставить новые жёсткие солнечные панели", "Вернуть к жизни NICMOS — поставить ей холодильник", "Заменить блок питания"],
  },
  {
    id: "sm4", name: "Миссия 4 · Последний ремонт", flight: "Шаттл Atlantis, STS-125", dates: "11–24 мая 2009",
    story: "Последний визит людей к Хабблу. Астронавты чинили приборы, которые вообще не были рассчитаны на ремонт в космосе.",
    tasks: ["Установить камеру WFC3", "Установить спектрограф COS", "Починить камеру ACS прямо на орбите", "Починить спектрограф STIS", "Заменить батареи и гироскопы"],
  },
];

// ---------- landings on the Moon ----------

export interface Landing { id: string; label: string; name: string; who: string; date: string; lat: number; lon: number; crew?: string; text: string; farSide?: boolean }

/** Landing sites in selenographic coordinates (degrees, east positive). */
export const MOON_LANDINGS: Landing[] = [
  { id: "luna9", label: "Luna 9", name: "Луна-9", who: "СССР", date: "3 февраля 1966", lat: 7.08, lon: -64.37, text: "Первая мягкая посадка на Луну и первые снимки с её поверхности." },
  { id: "a11", label: "Apollo 11", name: "Аполлон-11", who: "США", date: "20 июля 1969", lat: 0.674, lon: 23.473, crew: "Нил Армстронг, Базз Олдрин", text: "Первые люди на Луне. «Это один маленький шаг для человека…»" },
  { id: "a12", label: "Apollo 12", name: "Аполлон-12", who: "США", date: "19 ноября 1969", lat: -3.012, lon: -23.422, crew: "Пит Конрад, Алан Бин", text: "Сели в двухстах метрах от зонда Surveyor 3 и сняли с него детали, чтобы изучить на Земле." },
  { id: "luna16", label: "Luna 16", name: "Луна-16", who: "СССР", date: "20 сентября 1970", lat: -0.513, lon: 56.364, text: "Первый автоматический аппарат, который привёз лунный грунт на Землю." },
  { id: "luna17", label: "Lunokhod 1", name: "Луна-17 и Луноход-1", who: "СССР", date: "17 ноября 1970", lat: 38.28, lon: -35.0, text: "Первый в мире планетоход: управлялся с Земли и проехал больше 10 км." },
  { id: "a14", label: "Apollo 14", name: "Аполлон-14", who: "США", date: "5 февраля 1971", lat: -3.645, lon: -17.471, crew: "Алан Шепард, Эдгар Митчелл", text: "Алан Шепард ударил по мячу для гольфа на Луне." },
  { id: "a15", label: "Apollo 15", name: "Аполлон-15", who: "США", date: "30 июля 1971", lat: 26.132, lon: 3.634, crew: "Дэвид Скотт, Джеймс Ирвин", text: "Впервые на Луне проехал луномобиль с астронавтами." },
  { id: "a16", label: "Apollo 16", name: "Аполлон-16", who: "США", date: "21 апреля 1972", lat: -8.973, lon: 15.5, crew: "Джон Янг, Чарльз Дьюк", text: "Первая высадка в лунных горах — на плато Декарта." },
  { id: "a17", label: "Apollo 17", name: "Аполлон-17", who: "США", date: "11 декабря 1972", lat: 20.191, lon: 30.772, crew: "Юджин Сернан, Харрисон Шмитт", text: "Последний раз люди стояли на Луне. Шмитт — единственный геолог, побывавший там." },
  { id: "luna21", label: "Lunokhod 2", name: "Луна-21 и Луноход-2", who: "СССР", date: "15 января 1973", lat: 25.85, lon: 30.45, text: "Луноход-2 проехал около 39 км — рекорд, который держался больше 40 лет." },
  { id: "luna24", label: "Luna 24", name: "Луна-24", who: "СССР", date: "18 августа 1976", lat: 12.714, lon: 62.213, text: "Пробурил грунт на глубину 2 метра и привёз его на Землю." },
  { id: "ce3", label: "Chang'e 3", name: "Чанъэ-3", who: "Китай", date: "14 декабря 2013", lat: 44.12, lon: -19.51, text: "Первая мягкая посадка за 37 лет; луноход «Юйту» («Нефритовый заяц»)." },
  { id: "ce4", label: "Chang'e 4", name: "Чанъэ-4", who: "Китай", date: "3 января 2019", lat: -45.44, lon: 177.6, farSide: true, text: "Первая посадка на обратной стороне Луны, которую с Земли никогда не видно." },
  { id: "ce5", label: "Chang'e 5", name: "Чанъэ-5", who: "Китай", date: "1 декабря 2020", lat: 43.06, lon: -51.92, text: "Привёз 1,7 кг лунного грунта — впервые с 1976 года." },
  { id: "ch3", label: "Chandrayaan-3", name: "Чандраян-3", who: "Индия", date: "23 августа 2023", lat: -69.37, lon: 32.32, text: "Первая посадка рядом с южным полюсом Луны, где в тёмных кратерах может быть лёд." },
  { id: "slim", label: "SLIM", name: "SLIM", who: "Япония", date: "19 января 2024", lat: -13.3, lon: 25.25, text: "Сел точнее всех — в пределах 100 метров от цели, хотя и перевернулся на нос." },
  { id: "im1", label: "Odysseus", name: "Odysseus (IM-1)", who: "США, частная компания", date: "22 февраля 2024", lat: -80.13, lon: 1.44, text: "Первая частная станция на Луне; при посадке завалилась на бок, но работала." },
  { id: "ce6", label: "Chang'e 6", name: "Чанъэ-6", who: "Китай", date: "1 июня 2024", lat: -41.63, lon: -153.99, farSide: true, text: "Первым привёз грунт с обратной стороны Луны." },
  { id: "bg1", label: "Blue Ghost", name: "Blue Ghost 1", who: "США, частная компания", date: "2 марта 2025", lat: 18.56, lon: 61.81, text: "Первая полностью успешная частная посадка на Луну." },
];
