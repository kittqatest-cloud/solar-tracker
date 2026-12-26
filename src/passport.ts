// The cosmonaut's passport: a stamp for every world visited and mission flown, and a rank that grows
// with them. Everything stays in this browser.
export interface Stamp { id: string; name: string; how: string; group: "worlds" | "missions" | "sky"; art: string }

const orb = (id: string) => `<img src="textures/orbs/${id}.webp" alt="" loading="lazy" />`;
const pic = (d: string) => `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const world = (id: string, name: string): Stamp => ({ id: `w-${id}`, name, how: `Слетай сюда: раздел «Куда», ${name}`, group: "worlds", art: orb(id) });

export const STAMPS: Stamp[] = [
  world("sun", "Солнце"), world("mercury", "Меркурий"), world("venus", "Венера"), world("earth", "Земля"), world("moon", "Луна"), world("mars", "Марс"),
  world("jupiter", "Юпитер"), world("saturn", "Сатурн"), world("uranus", "Уран"), world("neptune", "Нептун"),
  { id: "w-moons", name: "Пять лун", how: "Побывай у пяти спутников Марса, Юпитера, Сатурна, Урана или Нептуна", group: "worlds", art: pic('<circle cx="16" cy="16" r="6"/><circle cx="5" cy="9" r="2"/><circle cx="26" cy="7" r="2.500"/><circle cx="27" cy="22" r="1.800"/><circle cx="7" cy="25" r="2.500"/><circle cx="17" cy="28" r="1.500"/>') },
  { id: "w-far", name: "Край системы", how: "Догони «Вояджер-1», «Вояджер-2» или «Новые горизонты»", group: "worlds", art: pic('<path d="M4 28C10 14 18 8 28 5"/><path d="m22 4 6 1-1 6"/><circle cx="6" cy="8" r="1"/><circle cx="24" cy="24" r="1"/><circle cx="14" cy="4" r="1"/>') },
  { id: "m-defend", name: "Защитник Земли", how: "Отведи астероид в миссии «Защити Землю»", group: "missions", art: pic('<path d="M16 3 27 7v8c0 7-5 12-11 14C10 27 5 22 5 15V7z"/><path d="m11 16 4 4 7-8"/>') },
  { id: "m-debris", name: "Чистая орбита", how: "Сожги старый спутник в миссии «Убери мусор»", group: "missions", art: pic('<path d="M3 27c8-5 18-5 26 0"/><path d="M13 8h6v8h-6zM4 9h9M19 9h9M4 14h9M19 14h9M16 16v4"/>') },
  { id: "m-moon", name: "Прилунение", how: "Посади корабль на Луну", group: "missions", art: pic('<path d="M10 7h12l2 6-3 5H11l-3-5zM11 18l-5 8M21 18l5 8M16 18v5M3 27h6M23 27h6"/>') },
  { id: "m-mars", name: "Семь минут", how: "Посади марсоход на Марс", group: "missions", art: pic('<path d="M4 12C6 5 26 5 28 12c-4-2-8-2-12 0-4-2-8-2-12 0zM4 12l9 10M28 12l-9 10M16 12v10M12 22h8v5h-8z"/>') },
  { id: "m-mining", name: "Грунт дома", how: "Привези грунт с астероида", group: "missions", art: pic('<path d="M7 14c0-6 5-10 11-9s9 6 8 12-7 10-12 9-7-6-7-12z"/><path d="M13 13h.01M19 11h.01M18 18h.01M13 20h.01"/>') },
  { id: "m-hubble", name: "Мастер", how: "Почини телескоп «Хаббл» хотя бы раз", group: "missions", art: pic('<path d="M10 11h13v10H10zM10 9v14M5 6l5 5M23 13h4v6h-4M14 21v6M14 11V5M19 21v6M19 11V5"/>') },
  { id: "m-docking", name: "Стыковка", how: "Причаль к МКС", group: "missions", art: pic('<path d="M3 12h9v8H3zM20 12h9v8h-9zM12 14h3v4h-3zM17 14h3v4h-3zM7 12V6M7 20v6M25 12V6M25 20v6"/>') },
  { id: "m-voyager", name: "Большой тур", how: "Доведи «Вояджер» до Нептуна", group: "missions", art: pic('<path d="M3 26C9 26 9 18 14 18s5-7 9-9"/><circle cx="6" cy="21" r="2.500"/><circle cx="17" cy="22" r="2"/><circle cx="26" cy="7" r="3"/>') },
  { id: "m-hunt", name: "Охотник за мирами", how: "Найди все четыре чужие планеты", group: "missions", art: pic('<circle cx="16" cy="11" r="8"/><circle cx="19" cy="13" r="2" fill="currentColor"/><path d="M3 26h8c2 0 2 3 5 3s3-3 5-3h8"/>') },
  { id: "m-comet", name: "Гарпун", how: "Сядь на комету", group: "missions", art: pic('<path d="M5 24c-2-5 3-9 7-8 3 0 4 1 7-1 3-3 7-3 9 0 2 4-1 7-4 7s-4 2-6 4c-4 3-11 3-13-2zM17 3v8M14 8l3 3 3-3"/>') },
  { id: "s-sky", name: "Наблюдатель", how: "Открой «Небо сегодня»", group: "sky", art: pic('<path d="M21 5a10 10 0 1 0 7 14A9 9 0 0 1 21 5zM7 4v4M5 6h4M25 9v3M23.500 10.500h3"/>') },
  { id: "s-events", name: "Очевидец", how: "Посмотри затмение 2027 года или пролёт Апофиса", group: "sky", art: pic('<circle cx="16" cy="16" r="7" fill="currentColor"/><path d="M16 3v3M16 26v3M3 16h3M26 16h3M7 7l2 2M23 23l2 2M25 7l-2 2M9 23l-2 2"/>') },
  { id: "s-sizes", name: "Великаны", how: "Пройди всё сравнение размеров", group: "sky", art: pic('<circle cx="5" cy="24" r="2"/><circle cx="12" cy="22" r="4"/><circle cx="23" cy="17" r="8"/>') },
  { id: "s-tour", name: "Экскурсант", how: "Дослушай экскурсию до конца", group: "sky", art: pic('<path d="M4 13v6h5l7 6V7l-7 6zM21 12c2 2 2 6 0 8M25 9c4 4 4 10 0 14"/>') },
];

export const RANKS: [number, string][] = [[0, "Курсант"], [3, "Лётчик"], [7, "Бортинженер"], [12, "Космонавт"], [17, "Исследователь"], [22, "Командир корабля"], [STAMPS.length, "Легенда космоса"]];
export function rankOf(n: number): { name: string; next: [number, string] | null; from: number } {
  let i = 0;
  while (i + 1 < RANKS.length && n >= RANKS[i + 1][0]) i++;
  return { name: RANKS[i][1], from: RANKS[i][0], next: RANKS[i + 1] ?? null };
}

const KEY = "passport";
interface Book { name: string; got: Record<string, string>; moons: string[] }
function read(): Book {
  try {
    const b = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Book> | null;
    return { name: b?.name ?? "", got: b?.got ?? {}, moons: b?.moons ?? [] };
  } catch { return { name: "", got: {}, moons: [] }; }
}
const write = (b: Book) => { try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* private mode */ } };
export const stampCount = () => STAMPS.filter((s) => read().got[s.id]).length;

/** Put stamps in; returns the new ones. */
export function earn(ids: string[]): Stamp[] {
  const b = read(), fresh = STAMPS.filter((s) => ids.includes(s.id) && !b.got[s.id]);
  if (!fresh.length) return [];
  for (const s of fresh) b.got[s.id] = new Date().toISOString().slice(0, 10);
  write(b);
  return fresh;
}
/** A visit to a moon; the stamp comes with the fifth different one. */
export function visitMoon(id: string): Stamp[] {
  const b = read();
  if (!b.moons.includes(id)) { b.moons.push(id); write(b); }
  return b.moons.length >= 5 ? earn(["w-moons"]) : [];
}

/** Missions already flown, from their saved results. */
export function flown(): string[] {
  const n = (k: string) => Number(localStorage.getItem(k) ?? 0), has = (k: string) => localStorage.getItem(k) !== null;
  let hunt = 0;
  try { hunt = (JSON.parse(localStorage.getItem("huntFound") ?? "[]") as string[]).length; } catch { /* nothing found yet */ }
  return ([
    ["m-defend", n("earthSaved") > 0], ["m-debris", n("removedTonnes") > 0], ["m-moon", n("moonBest") > 0], ["m-mars", has("marsBest")], ["m-mining", n("sampleGrams") > 0],
    ["m-hubble", n("hubbleFixed") > 0], ["m-docking", has("dockBest")], ["m-voyager", n("tourPlanets") > 3], ["m-hunt", hunt >= 4], ["m-comet", has("cometBest")],
  ] as [string, boolean][]).filter(([, ok]) => ok).map(([id]) => id);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export function passportHtml(): string {
  const b = read(), n = stampCount(), r = rankOf(n), left = r.next ? r.next[0] - n : 0;
  const word = (k: number) => (k % 10 === 1 && k % 100 !== 11 ? "штамп" : k % 10 > 1 && k % 10 < 5 && (k % 100 < 12 || k % 100 > 14) ? "штампа" : "штампов");
  const part = (g: Stamp["group"], title: string) => `<h3 class="sec">${title}</h3><div class="stamps">${STAMPS.filter((s) => s.group === g).map((s, i) => {
    const d = b.got[s.id];
    return `<button class="stamp${d ? " got" : ""}" data-stamp="${s.id}" style="--r:${((i * 37) % 15) - 7}deg"><i>${s.art}</i><b>${s.name}</b><small>${d ? d.split("-").reverse().join(".") : ""}</small></button>`;
  }).join("")}</div>`;
  return `<div class="kind">Паспорт космонавта</div>
    <div class="pass-head"><input id="pass-name" maxlength="24" placeholder="Впиши своё имя" aria-label="Имя космонавта" value="${esc(b.name)}" autocomplete="off" /><h2>${r.name}</h2>
    <div class="pass-bar"><i style="width:${r.next ? Math.round(((n - r.from) / (r.next[0] - r.from)) * 100) : 100}%"></i></div>
    <p class="secondary small">${n} из ${STAMPS.length}. ${r.next ? `До звания «${r.next[1]}» ещё ${left} ${word(left)}.` : "Собрано всё до последнего!"}</p></div>
    <p id="stamp-how" class="small" role="status">Нажми на пустой кружок, и узнаешь, как получить штамп.</p>
    ${part("worlds", "Миры")}${part("missions", "Миссии")}${part("sky", "Небо и открытия")}
    <p class="secondary small">Паспорт хранится только на этом устройстве.</p>`;
}
/** Wire the name field and the hints of a freshly drawn passport. */
export function bindPassport(root: HTMLElement): void {
  root.querySelector<HTMLInputElement>("#pass-name")!.addEventListener("input", (e) => { const b = read(); b.name = (e.target as HTMLInputElement).value; write(b); });
  root.querySelectorAll<HTMLElement>("[data-stamp]").forEach((x) => x.addEventListener("click", () => {
    const s = STAMPS.find((q) => q.id === x.dataset.stamp)!, d = read().got[s.id];
    root.querySelector("#stamp-how")!.innerHTML = `<b>${s.name}.</b> ${d ? "Штамп уже твой!" : `${s.how}.`}`;
  }));
}

let queue: string[] = [], showing = false;
/** Tell about new stamps one after another. */
export function celebrate(fresh: Stamp[], before: number): void {
  if (!fresh.length) return;
  queue.push(...fresh.map((s) => `<i class="stamp got"><i>${s.art}</i></i><span><b>Новый штамп</b>${s.name}</span>`));
  const now = rankOf(before + fresh.length).name;
  if (now !== rankOf(before).name) queue.push(`<span><b>Новое звание</b>${now}</span>`);
  if (!showing) next();
}
function next(): void {
  const html = queue.shift();
  showing = !!html;
  if (!html) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.innerHTML = html;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add("off"), 2900);
  setTimeout(() => { el.remove(); next(); }, 3300);
}
