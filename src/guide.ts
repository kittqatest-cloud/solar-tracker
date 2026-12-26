// "The tour with a narrator": the camera goes from the Sun to Neptune while a recorded voice tells a
// little about each world. With the sound off the same words stay on screen long enough to read.
export interface Stop { id: string; name: string; text: string }
export const TOUR: Stop[] = [
  { id: "sun", name: "Солнце", text: "Начнём с Солнца. Это звезда, огромный шар раскалённого газа. Оно в сто девять раз шире Земли и держит своим притяжением все планеты. Свет отсюда летит до нас чуть больше восьми минут." },
  { id: "mercury", name: "Меркурий", text: "Меркурий ближе всех к Солнцу. Днём здесь больше четырёхсот градусов жары, а ночью минус сто восемьдесят. Воздуха почти нет, и тепло сразу улетает в космос. Год длится всего восемьдесят восемь дней." },
  { id: "venus", name: "Венера", text: "Венера почти такая же большая, как Земля, но жить там нельзя. Густые облака держат тепло, как одеяло, и на поверхности жарче, чем в печке: четыреста шестьдесят пять градусов. А ещё она крутится в обратную сторону." },
  { id: "earth", name: "Земля", text: "А вот и наш дом. Это единственное место во Вселенной, где мы точно знаем: здесь есть жизнь. Больше двух третей планеты покрывает океан, поэтому из космоса она голубая." },
  { id: "moon", name: "Луна", text: "Луна — единственный другой мир, где побывали люди. По ней ходили двенадцать астронавтов. Их следы до сих пор лежат в пыли: там нет ни ветра, ни дождя, чтобы их стереть." },
  { id: "mars", name: "Марс", text: "Марс рыжий, потому что в его пыли много ржавчины. Здесь стоит самый высокий вулкан среди всех планет, Олимп: он в два с половиной раза выше Эвереста. Когда-то по Марсу текли реки, а теперь по дну высохших озёр ездят марсоходы." },
  { id: "jupiter", name: "Юпитер", text: "Юпитер — самая большая планета. Внутри него поместилось бы больше тысячи Земель. Твёрдой поверхности у него нет, только облака и газ. А Большое красное пятно — это буря шире нашей планеты." },
  { id: "saturn", name: "Сатурн", text: "Сатурн знаменит своими кольцами. Издалека они кажутся сплошными, но это миллиарды кусочков льда: от песчинок до глыб размером с дом. А сам Сатурн такой лёгкий, что не утонул бы в воде, найдись для него океан." },
  { id: "uranus", name: "Уран", text: "Уран лежит на боку и будто катится вокруг Солнца. Возможно, когда-то его опрокинул мощный удар. Каждое время года длится здесь двадцать один год. А голубым его делает газ метан." },
  { id: "neptune", name: "Нептун", text: "Нептун — самая далёкая планета. Его сначала нашли на бумаге: учёные вычислили, где искать, и только потом увидели в телескоп. Здесь дуют самые быстрые ветры среди планет: до двух тысяч километров в час." },
  { id: "end", name: "Вся семья", text: "Вот и вся наша семья планет. Дальше ледяные миры, кометы и дорога к звёздам. Теперь выбирай сам, куда лететь. Счастливого пути!" },
];
export const voiceOf = (id: string) => `${import.meta.env.BASE_URL}audio/tour/${id}.mp3`;
/** Time to read a text without hurry, ms. */
export const readingTime = (text: string) => 2500 + text.length * 62;

export interface GuideHooks {
  go(id: string): void;
  say(url: string): Promise<void>;
  hush(): void;
  preload(url: string): void;
  done(whole: boolean): void;
}
export function startGuide(root: HTMLElement, hooks: GuideHooks): () => void {
  const el = document.createElement("div");
  el.id = "guide";
  el.innerHTML = `<div class="gd-bar"><i></i></div><h2></h2><p aria-live="polite"></p><div class="actions"><button class="ghost" data-g="stop">Закончить</button><button class="ghost" data-g="back">Назад</button><button data-g="next">Дальше</button></div>`;
  root.appendChild(el);
  let k = -1, turn = 0, timer = 0;
  const stop = (whole: boolean) => {
    if (turn < 0) return;
    turn = -1;
    clearTimeout(timer);
    window.removeEventListener("keydown", key);
    hooks.hush();
    el.remove();
    hooks.done(whole);
  };
  const show = async (n: number) => {
    const mine = ++turn, s = TOUR[n];
    k = n;
    clearTimeout(timer);
    hooks.hush();
    hooks.go(s.id);
    el.querySelector("h2")!.textContent = s.name;
    el.querySelector("p")!.textContent = s.text;
    el.querySelector<HTMLElement>(".gd-bar i")!.style.width = `${((n + 1) / TOUR.length) * 100}%`;
    el.querySelector<HTMLButtonElement>("[data-g=back]")!.disabled = !n;
    el.querySelector("[data-g=next]")!.textContent = n === TOUR.length - 1 ? "Готово" : "Дальше";
    if (TOUR[n + 1]) hooks.preload(voiceOf(TOUR[n + 1].id));
    const wait = (ms: number) => new Promise<void>((r) => { timer = window.setTimeout(r, ms); });
    await wait(1100); // the camera is on its way
    if (mine !== turn) return;
    const t0 = performance.now();
    await hooks.say(voiceOf(s.id)).catch(() => undefined);
    if (mine !== turn) return;
    const spent = performance.now() - t0;
    await wait(spent > 3000 ? 1300 : Math.max(0, readingTime(s.text) - spent)); // no voice: time to read
    if (mine === turn) next();
  };
  const next = () => { if (k + 1 < TOUR.length) void show(k + 1); else stop(true); };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") stop(false); else if (e.key === "ArrowRight") next(); else if (e.key === "ArrowLeft" && k) void show(k - 1); };
  window.addEventListener("keydown", key);
  el.addEventListener("click", (e) => {
    const g = (e.target as HTMLElement).closest<HTMLElement>("[data-g]")?.dataset.g;
    if (g === "stop") stop(false); else if (g === "next") next(); else if (g === "back" && k) void show(k - 1);
  });
  void show(0);
  return () => stop(false);
}
