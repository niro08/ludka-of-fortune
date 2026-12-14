// Локализация интерфейса: русский (по умолчанию) и татарский.
// Строка берётся по ключу из DICT. Значение — строка с подстановками {имя} или функция (vars) => строка,
// если нужны склонения. Для ключей, которых нет в татарском, берётся русский текст.

export const LANGS = Object.freeze({ ru: 'Русский', tt: 'Татарча' });
const STORAGE_KEY = 'lof-lang';

const hasWindow = typeof window !== 'undefined';

function readStored() {
  try {
    const v = hasWindow ? window.localStorage.getItem(STORAGE_KEY) : null;
    return v && Object.hasOwn(LANGS, v) ? v : 'ru';
  } catch {
    return 'ru';
  }
}

let current = readStored();

export const getLang = () => current;

export function setLang(lang) {
  if (!Object.hasOwn(LANGS, lang)) return;
  current = lang;
  try {
    if (hasWindow) window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // хранилище недоступно: язык не запомнится
  }
}

/** Русская форма слова по числу: 1 сектор, 2 сектора, 5 секторов. */
export function plural(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

const ru = {
  'lang.button': 'Язык: Русский',
  'lang.label': 'Переключить язык',
  'sound.on': 'Звук: вкл',
  'sound.off': 'Звук: выкл',
  'home.title': 'В главное меню',
  'stepper.aria': 'Шаги',
  'step.lobby': 'Матч',
  'step.map': 'Карта',
  'step.event': 'Событие',
  'step.amount': 'Сумма',
  'step.ticket': 'Билет',
  'err.server': (v) => `Ошибка сервера (${v.status})`,
  'err.load': 'Не удалось загрузить матчи: {message}',
  'err.serverDown': 'Сервер недоступен. Запустите: node server.js',

  'lobby.title': 'На каком событии будем грабить бука?',
  'lobby.loading': 'Загрузка матчей…',
  'lobby.empty': 'Матчей пока нет.',
  'lobby.other': 'Другие матчи',
  'lobby.refresh': 'Обновить список матчей',
  'lobby.listFrom': 'Список от {when}',
  'lobby.staleBanner': 'Не удалось обновить список ({reason}). Показан сохранённый от {when}.',
  'lobby.demoBanner': 'ДЕМО-РЕЖИМ: расписание условное ({reason}).',
  'lobby.noSource': 'источник не задан',
  'match.finished': 'Завершён',
  'match.statsTitle': 'По матчу:',
  'match.noBets': 'По этому матчу ставок пока нет.',
  'match.soon': 'Скоро',
  'bets.title': 'История ставок',
  'bets.empty': '· пока пусто',
  'bets.summary': '· {n} шт., сумма {staked}, возможный выигрыш {possible} · зашло {won}, не зашло {lost}, ожидает {pending} · баланс {balance}',
  'bets.clear': 'Очистить историю',
  'bets.clearConfirm': 'Очистить историю ставок?',
  'bets.loadErr': 'Не удалось загрузить историю: {message}',
  'bets.recorded': 'Ставка записана в историю',
  'bets.notRecorded': 'Ставка не записана: {message}',
  'bets.statusErr': 'Не удалось сохранить статус: {message}',
  'bets.delete': 'Удалить',
  'bets.deleteConfirm': 'Удалить эту ставку из истории?',
  'bets.deleteErr': 'Не удалось удалить ставку: {message}',
  'bets.status.pending': 'ожидает',
  'bets.status.won': 'зашла',
  'bets.status.lost': 'не зашла',
  'bets.btnWon': 'Зашла',
  'bets.btnLost': 'Не зашла',
  'common.map': 'Карта {n}',
  'common.odds': 'Коэффициент',

  'map.title': 'Выберите карту',
  'map.aria': 'Карта',
  'map.back': '← К матчам',
  'map.pick': 'Выберите карту: Map 1, Map 2 или Map 3.',
  'map.enter': 'Карта {n}: введите коэффициенты и нажмите «Собрать колесо №1».',
  'manual.title': 'Коэффициенты · Карта',
  'manual.count': 'Заполнено: {n} (нужно {min}–{max})',
  'manual.hint': 'Названия можно править. Строки без коэффициента пропускаются. Нужно от {min} до {max} заполненных событий.',
  'manual.rowLabel': 'Событие {i}',
  'manual.oddsLabel': 'Коэффициент для «{name}»',
  'manual.del': 'Удалить событие',
  'manual.delLabel': 'Удалить событие {i}',
  'manual.add': '+ Добавить событие',
  'manual.live': 'Подтянуть из Polymarket',
  'manual.demo': 'Демо-коэффициенты',
  'manual.apply': 'Собрать колесо №1 →',
  'manual.paste': 'Вставить списком',
  'manual.pasteHint': 'По одной строке на событие: «название — коэффициент». Совпавшие названия обновятся, новые добавятся.',
  'manual.pasteApply': 'Применить список',
  'manual.pasteEmpty': 'Список пуст: вставьте строки вида «название — коэффициент».',
  'manual.pasteNone': 'Ни одна строка не разобрана: {list}.',
  'manual.pasteDone': 'Обновлено: {updated}, добавлено: {added}.',
  'manual.loaded': ({ pool, total }) => `Колесо №1: ${pool} ${plural(pool, 'сектор', 'сектора', 'секторов')} из ${total} загруженных.`,
  'manual.banner': 'Коэффициенты введены вручную. Проверьте их перед использованием.',
  'manual.demoDone': ({ filled }) => `Демо-коэффициенты подставлены в ${filled} ${plural(filled, 'строка', 'строки', 'строк')}.`,
  'manual.demoKept': 'Строки с Polymarket или введённые вручную не тронуты ({kept}).',
  'manual.demoWarn': 'Это условные цифры, проверьте их.',
  'manual.liveReq': 'Запрашиваю Polymarket…',
  'manual.liveNo': 'Polymarket: {reason}. Введите коэффициенты вручную.',
  'manual.liveOk': 'Polymarket «{title}»: заполнено {n}.',
  'manual.liveMissing': 'Не получено: {list}.',
  'manual.liveWarn': 'Цены — середина стакана, ликвидность тонкая: проверьте перед использованием.',
  'manual.liveDown': 'Polymarket недоступен: {message}',
  'parse.bad': 'Не разобрано: {list}.',
  'blacklist.skipped': ({ n }) => `Пропущено маркетов из чёрного списка групп: ${n}.`,
  'rules.autoAdded': ({ list }) => `Добавлены правила групп: ${list} (вероятность 67%).`,
  'filter.label': 'Фильтр по команде',
  'filter.aria': 'Фильтр по команде',
  'filter.off': 'Выкл',
  'filter.hint': ({ team1, team2 }) => `К1 — ${team1}, К2 — ${team2}. Маркеты без упоминания команды в колесе не попадают.`,
  'filter.tooFew': ({ team }) => `По команде «${team}» меньше 2 маркетов. Фильтр не включён.`,
  'banner.cdn': 'Не загрузились библиотеки GSAP / canvas-confetti с CDN. Проверьте интернет и обновите страницу.',

  'rules.summary': 'Вероятности групп маркетов',
  'rules.hint': 'Группа — все маркеты, название которых начинается с указанного текста. Вероятность задаёт ширину секторов группы на колесе: чем выше вероятность, тем шире сектор. Вероятность 0 — группа на колесе не попадает. Правила общие для всех матчей и карт.',
  'rules.empty': 'Правил пока нет: все маркеты на колесе одинаковой ширины (вероятность 100%).',
  'rules.prefix': 'Начало названия группы',
  'rules.chance': 'Вероятность, %',
  'rules.add': 'Добавить правило',
  'rules.del': 'Удалить правило',
  'rules.bad': 'Укажите начало названия группы и вероятность от 0 до 100.',
  'rules.placeholder': 'Тотал убийств команды на карте',
  'rules.saved': 'Правила сохранены. Применятся при следующей сборке колеса и замене выпавшего маркета.',

  'wheelList.busy': 'Колесо крутится, дождитесь остановки.',
  'wheelList.empty': 'Список пуст.',
  'wheelList.errors': 'Колесо не обновлено: {errors}.',
  'wheelList.done': ({ total, n }) => `Список заменил все маркеты (${total}), на колесе ${n} ${plural(n, 'сектор', 'сектора', 'секторов')}.`,
  'pick.tooFew': 'Правила вероятностей оставили меньше 2 секторов. Поднимите вероятности или добавьте маркеты.',

  'event.title': 'Колесо №1 · Событие ставки',
  'event.hint': 'Крутите, чтобы выбрать рынок и коэффициент.',
  'event.wheelAria': 'Колесо выбора события',
  'event.picked': 'Выбрано событие',
  'event.next': 'Далее: колесо суммы →',
  'size.label': 'Секторов на колесе',
  'size.hint': 'загружено {total}, удалено {removed}, на колесе {n}',
  'list.summary': 'Обновить колесо списком',
  'list.hint': 'По одной строке на событие: «название — коэффициент». Список полностью заменит все маркеты. Колесо перемешается заново.',
  'list.apply': 'Обновить колесо',

  'amount.title': 'Колесо №2 · Сумма ставки',
  'amount.min': 'Сумма ОТ',
  'amount.max': 'Сумма ДО',
  'amount.build': 'Сформировать сектора',
  'header.map': 'Карта {n}',
  'amount.wheelAria': 'Колесо выбора суммы',
  'amount.picked': 'Сумма ставки',
  'amount.next': 'Далее: билет →',
  'amount.intSum': 'Суммы должны быть целыми числами',
  'amount.minSum': 'Минимальная сумма должна быть ≥ 1',
  'amount.maxLimit': 'Максимум {max}',
  'amount.toGtFrom': '«ДО» должно быть больше «ОТ»',
  'amount.narrow': 'Диапазон слишком узкий: нужно минимум {min} разных сумм',
  'amount.noSectors': 'Не удалось построить сектора',

  'ticket.kicker': 'Золотой билет',
  'ticket.match': 'Матч и карта',
  'ticket.event': 'Выбранное событие',
  'ticket.source': 'Источник линии',
  'ticket.amount': 'Сумма ставки',
  'ticket.win': 'Потенциальный выигрыш',
  'ticket.formula': 'Сумма × Кэф',
  'ticket.foot': 'Демо-режим: условные единицы, реальных ставок не делается.',
  'ticket.manual': 'Вручную',
  'ticket.rerollAmount': 'Перекрутить сумму',
  'ticket.rerollEvent': 'Перекрутить событие',
  'ticket.newMatch': 'Новый матч',

  'wheel.aria': 'Колесо фортуны',
  'wheel.spinAria': 'Крутить колесо',
  'wheel.busy': 'Колесо уже вращается',
  'wheel.noSectors': 'Сектора не заданы',
  'wheel.minSectors': 'Нужно минимум 2 сектора',

  'row.noName': ({ i }) => `Строка ${i}: укажите название события`,
  'row.badOdds': ({ name }) => `«${name}»: коэффициент должен быть числом от 1.01 до 100`,
  'pool.count': ({ n, min, max }) => `Заполнено ${n}, нужно ${min}–${max} событий`,
};

const tt = {
  'lang.button': 'Тел: Татарча',
  'lang.label': 'Телне алыштыру',
  'sound.on': 'Аваз: кабызылган',
  'sound.off': 'Аваз: сүндерелгән',
  'home.title': 'Төп менюга',
  'stepper.aria': 'Адымнар',
  'step.lobby': 'Матч',
  'step.map': 'Карта',
  'step.event': 'Вакыйга',
  'step.amount': 'Сумма',
  'step.ticket': 'Билет',
  'err.server': ({ status }) => `Сервер хатасы (${status})`,
  'err.load': 'Матчларны йөкләү мөмкин түгел: {message}',
  'err.serverDown': 'Сервер элемтәдә түгел. Эшләтегез: node server.js',

  'lobby.title': 'Кайсы вакыйгада букны талап итәбез?',
  'lobby.loading': 'Матчлар йөкләнә…',
  'lobby.empty': 'Әлегә матчлар юк.',
  'lobby.other': 'Башка матчлар',
  'lobby.refresh': 'Матчлар исемлеген яңарту',
  'lobby.listFrom': 'Исемлек: {when}',
  'lobby.staleBanner': 'Исемлекне яңартып булмады ({reason}). {when} вакытта сакланган исемлек күрсәтелә.',
  'lobby.demoBanner': 'ДЕМО-РЕЖИМ: расписание шартлы ({reason}).',
  'lobby.noSource': 'чыганак билгеләнмәгән',
  'match.finished': 'Тәмамланды',
  'match.statsTitle': 'Матч буенча:',
  'match.noBets': 'Бу матч буенча ставкалар әле юк.',
  'match.soon': 'Тиздән',
  'bets.title': 'Ставкалар тарихы',
  'bets.empty': '· әлегә буш',
  'bets.summary': '· {n} дана, сумма {staked}, мөмкин утыш {possible} · уңды {won}, уңмады {lost}, көтелә {pending} · баланс {balance}',
  'bets.clear': 'Тарихны чистарту',
  'bets.clearConfirm': 'Ставкалар тарихын чистартасызмы?',
  'bets.loadErr': 'Тарихны йөкләп булмады: {message}',
  'bets.recorded': 'Ставка тарихка язылды',
  'bets.notRecorded': 'Ставка язылмады: {message}',
  'bets.statusErr': 'Статусны саклап булмады: {message}',
  'bets.delete': 'Бетерү',
  'bets.deleteConfirm': 'Бу ставканы тарихтан бетерергәме?',
  'bets.deleteErr': 'Ставканы бетерү булмады: {message}',
  'bets.status.pending': 'көтелә',
  'bets.status.won': 'уңды',
  'bets.status.lost': 'уңмады',
  'bets.btnWon': 'Уңды',
  'bets.btnLost': 'Уңмады',
  'common.map': 'Карта {n}',
  'common.odds': 'Коэффициент',

  'map.title': 'Картаны сайлагыз',
  'map.aria': 'Карта',
  'map.back': '← Матчларга',
  'map.pick': 'Картаны сайлагыз: Map 1, Map 2 яки Map 3.',
  'map.enter': 'Карта {n}: коэффициентларны кертегез һәм «Колесо №1 җыю» төймәсенә басыгыз.',
  'manual.title': 'Коэффициентлар · Карта',
  'manual.count': 'Тутырылды: {n} (кирәк {min}–{max})',
  'manual.hint': 'Исемнәрне төзәтергә мөмкин. Коэффициентсыз юллар сикереп үтелә. {min}дән {max}гә кадәр тутырылган вакыйга кирәк.',
  'manual.rowLabel': 'Вакыйга {i}',
  'manual.oddsLabel': '«{name}» коэффициенты',
  'manual.del': 'Вакыйганы бетерү',
  'manual.delLabel': '{i} нче вакыйганы бетерү',
  'manual.add': '+ Вакыйга өстәү',
  'manual.live': 'Polymarket\'тан алу',
  'manual.demo': 'Демо-коэффициентлар',
  'manual.apply': 'Колесо №1 җыю →',
  'manual.paste': 'Исемлек белән кертү',
  'manual.pasteHint': 'Һәр вакыйга өчен бер юл: «исем — коэффициент». Тап килгән исемнәр яңараячак, яңалары өстәләчәк.',
  'manual.pasteApply': 'Исемлекне куллану',
  'manual.pasteEmpty': 'Исемлек буш: «исем — коэффициент» төрендәге юлларны кертегез.',
  'manual.pasteNone': 'Бер юл да аңлашылмады: {list}.',
  'manual.pasteDone': 'Яңартылды: {updated}, өстәлде: {added}.',
  'manual.loaded': ({ pool, total }) => `Колесо №1: ${total} йөкләнгәннән ${pool} сектор.`,
  'manual.banner': 'Коэффициентлар кулдан кертелде. Кулланыр алдыннан тикшерегез.',
  'manual.demoDone': ({ filled }) => `Демо-коэффициентлар ${filled} юлга куелды.`,
  'manual.demoKept': 'Polymarket яки кулдан кертелгән {kept} юл үзгәртелмәде.',
  'manual.demoWarn': 'Бу шартлы саннар, тикшерегез.',
  'manual.liveReq': 'Polymarket\'тан сорыйм…',
  'manual.liveNo': 'Polymarket: {reason}. Коэффициентларны кулдан кертегез.',
  'manual.liveOk': 'Polymarket «{title}»: тутырылды {n}.',
  'manual.liveMissing': 'Алынмады: {list}.',
  'manual.liveWarn': 'Бәяләр — стаканның урта бәясе, ликвидлык түбән: кулланыр алдыннан тикшерегез.',
  'manual.liveDown': 'Polymarket элемтәдә түгел: {message}',
  'parse.bad': 'Аңлашылмады: {list}.',
  'blacklist.skipped': ({ n }) => `Кара исемлектәге төркемнәрдән читләтелде: ${n}.`,
  'rules.autoAdded': ({ list }) => `Төркем кагыйдәләре өстәлде: ${list} (ихтималлык 67%).`,
  'filter.label': 'Команда буенча фильтр',
  'filter.aria': 'Команда буенча фильтр',
  'filter.off': 'Сүнгән',
  'filter.hint': ({ team1, team2 }) => `К1 — ${team1}, К2 — ${team2}. Команда искә алынмаган маркетлар колесога кермәй.`,
  'filter.tooFew': ({ team }) => `«${team}» командасы буенча маркетлар 2дән азрак. Фильтр кабызылмады.`,
  'banner.cdn': 'GSAP / canvas-confetti китапханәләре CDN\'tan йөкләнмәде. Интернетны тикшерегез һәм битне яңартыгыз.',

  'rules.summary': 'Маркет группаларының ихтималлыгы',
  'rules.hint': 'Төркем — исеме күрсәтелгән текст белән башлана торган барлык маркетлар. Ихтималлык колесодагы төркем секторының киңлеге белән билгеләнә: ихтималлык канчалык зур, сектор шулкадәр киң. Ихтималлык 0 — төркем колесога эләкми. Кагыйдәләр барлык матчлар һәм карталар өчен уртак.',
  'rules.empty': 'Кагыйдәләр әлегә юк: барлык маркетлар 100% ихтималлык белән колесога керә.',
  'rules.prefix': 'Төркем исеменең башы',
  'rules.chance': 'Ихтималлык, %',
  'rules.add': 'Кагыйдә өстәү',
  'rules.del': 'Кагыйдәне бетерү',
  'rules.bad': 'Төркем исеменең башын һәм 0дән 100гә кадәр ихтималлык языгыз.',
  'rules.placeholder': 'Тотал убийств команды на карте',
  'rules.saved': 'Кагыйдәләр сакланды. Колесо җыйганда һәм төшкән маркетны алыштырганда кулланылачак.',

  'wheelList.busy': 'Колесо әйләнә, туктавын көтегез.',
  'wheelList.empty': 'Исемлек буш.',
  'wheelList.errors': 'Колесо яңартылмады: {errors}.',
  'wheelList.done': ({ total, n }) => `Исемлек барлык маркетларны алыштырды (${total}), колесода ${n} сектор.`,
  'pick.tooFew': 'Ихтималлык кагыйдәләре кимендә 2 сектор калдырмады. Ихтималлыкны күтәрегез яки маркетлар өстәгез.',

  'event.title': 'Колесо №1 · Ставка вакыйгасы',
  'event.hint': 'Базарны һәм коэффициентны сайлар өчен әйләндерегез.',
  'event.wheelAria': 'Вакыйга сайлау колесосы',
  'event.picked': 'Сайланган вакыйга',
  'event.next': 'Алга: сумма колесосы →',
  'size.label': 'Колесодагы секторлар',
  'size.hint': 'йөкләнгән {total}, бетерелгән {removed}, колесода {n}',
  'list.summary': 'Колесоны исемлек белән яңарту',
  'list.hint': 'Һәр вакыйга өчен бер юл: «исем — коэффициент». Исемлек барлык маркетларны тулысынча алыштыра. Колесо яңадан аралаштырыла.',
  'list.apply': 'Колесоны яңарту',

  'amount.title': 'Колесо №2 · Ставка суммасы',
  'amount.min': 'Суммадан',
  'amount.max': 'Суммага кадәр',
  'amount.build': 'Секторларны төзү',
  'header.map': 'Карта {n}',
  'amount.wheelAria': 'Сумма сайлау колесосы',
  'amount.picked': 'Ставка суммасы',
  'amount.next': 'Алга: билет →',
  'amount.intSum': 'Суммалар бөтен сан булырга тиеш',
  'amount.minSum': 'Иң кечкенә сумма ≥ 1 булырга тиеш',
  'amount.maxLimit': 'Максимум {max}',
  'amount.toGtFrom': '«Суммага кадәр» «Суммадан»нан зуррак булырга тиеш',
  'amount.narrow': 'Диапазон бик тар: кимендә {min} төрле сумма кирәк',
  'amount.noSectors': 'Секторларны төзеп булмады',

  'ticket.kicker': 'Алтын билет',
  'ticket.match': 'Матч һәм карта',
  'ticket.event': 'Сайланган вакыйга',
  'ticket.source': 'Линия чыганагы',
  'ticket.amount': 'Ставка суммасы',
  'ticket.win': 'Мөмкин булган утыш',
  'ticket.formula': 'Сумма × Коэф',
  'ticket.foot': 'Демо-режим: шартлы берәмлекләр, чын ставкалар ясалмый.',
  'ticket.manual': 'Кулдан',
  'ticket.rerollAmount': 'Суманы әйләндерү',
  'ticket.rerollEvent': 'Вакыйганы әйләндерү',
  'ticket.newMatch': 'Яңа матч',

  'wheel.aria': 'Фортуна колесосы',
  'wheel.spinAria': 'Колесоны әйләндерү',
  'wheel.busy': 'Колесо инде әйләнә',
  'wheel.noSectors': 'Секторлар билгеләнмәгән',
  'wheel.minSectors': 'Кимендә 2 сектор кирәк',

  'row.noName': ({ i }) => `${i} нче юл: вакыйга исемен языгыз`,
  'row.badOdds': ({ name }) => `«${name}»: коэффициент 1.01дән 100гә кадәр сан булырга тиеш`,
  'pool.count': ({ n, min, max }) => `Тутырылды ${n}, кирәк ${min}–${max} вакыйга`,
};

export const DICT = { ru, tt };

/**
 * Перевод строки. Подстановки: t('manual.count', { n: 3, min: 12, max: 300 }).
 * Если ключа нет ни в одном языке, возвращается сам ключ (виден в интерфейсе и легко находится).
 */
export function t(key, vars = {}) {
  const entry = DICT[current]?.[key] ?? DICT.ru[key];
  if (entry === undefined) return key;
  if (typeof entry === 'function') return entry(vars);
  return entry.replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : `{${k}}`));
}

/** Проставляет переводы в статичную разметку: data-i18n (текст), data-i18n-title/-aria/-placeholder. */
export function applyI18n(root = document) {
  if (!root?.querySelectorAll) return;
  document.documentElement.lang = current;
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
}
