# Контракт Quiz API

Версия контракта: 0.1. HTTP и Socket.io обслуживаются одним сервером, по умолчанию `http://localhost:3000`. Формат данных — JSON. Контент и сообщения об ошибках — на казахском. UUID и PIN передаются строками; `createdAt` — ISO 8601 UTC, временные метки раунда — Unix milliseconds.

## Авторизация и CORS

REST: `Authorization: Bearer <sessionToken>` обязателен на всех перечисленных маршрутах, кроме создания гостя. Отсутствующий, неверный или неизвестный токен даёт 401. Токены не включаются в публичные профили.

Socket.io 4: путь `/socket.io`, стандартный namespace `/`. Middleware `io.use` проверяет `handshake.auth.sessionToken` в User до подключения. Неверный либо неизвестный токен приводит к `connect_error` с `message: "UNAUTHORIZED"`. Авторизация выполняется заново на каждом подключении, включая reconnect. Никаких доверенных `userId`, очков или времени ответа от клиента сервер не принимает.

```ts
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from './types';
const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io('http://localhost:3000', {
  auth: { sessionToken },
});
socket.emit('create_room', { isPublic: true, topic: 'all' }, result => {
  if (result.ok) console.log(result.data.pin);
});
```

Origin проверяется для HTTP, polling и WebSocket upgrade. Разрешены значения `CORS_ORIGINS`, по умолчанию localhost:8501 и 127.0.0.1:8501. Запросы без Origin разрешены для серверных клиентов. Cookies и credentials не используются. Socket.io ограничивает пакет 16 KiB; лимит действий — 100 событий на сокет за 10 секунд. Все входные объекты событий строгие: неизвестные поля отвергаются.

## REST: общие интерфейсы

```ts
interface Profile {
  id: string; name: string; tag: string; avatarColor: string; createdAt: string;
}
interface GuestRequest { name: string }
interface GuestResponse extends Profile { sessionToken: string }
interface Friendship {
  id: string; requesterId: string; addresseeId: string;
  status: 'pending' | 'accepted'; createdAt: string;
}
interface FriendshipWithProfiles extends Friendship { requester: Profile; addressee: Profile }
interface FriendsResponse {
  friends: Profile[];
  incoming: FriendshipWithProfiles[];
  outgoing: FriendshipWithProfiles[];
}
interface PublicQuestion {
  id: string; topic: string; difficulty: string; questionTextKz: string;
  codeSnippet: string | null; optionsKz: string[]; // ровно четыре строки
}
interface SoloAnswerRequest { questionId: string; selectedIndex: number; timeLeftMs: number }
interface SoloAnswerResponse {
  isCorrect: boolean; correctIndex: number; explanationKz: string; pointsEarned: number;
}
interface ScoreHistory {
  id: string; userId: string; mode: string; score: number;
  correctCount: number; totalCount: number; createdAt: string;
}
interface LeaderboardEntry { rank: number; user: Profile; score: number }
interface ApiErrorResponse {
  error: { code: string; message: string; details?: { path: (string | number)[]; code: string }[] };
}
```

| Метод, путь | Вход | Успешный ответ |
| --- | --- | --- |
| `POST /api/auth/guest` | `GuestRequest`, имя после trim длиной 2–20; начинается с Unicode-буквы/цифры, далее буквы, цифры, пробел, `.`, `_`, `'`, `’`, `-` | 201 `GuestResponse` |
| `GET /api/auth/me` | — | 200 `Profile` |
| `GET /api/users/search` | `q`: непустая строка до 100 символов, имя или точное `name#tag`; `#` кодировать как `%23` | 200 `Profile[]`, максимум 50, без себя, без учёта регистра казахских букв |
| `POST /api/friends/request` | `{ addresseeId: string }`, UUID | 201 `Friendship` для новой заявки; 200 для существующей либо автоматически принятой встречной |
| `POST /api/friends/accept` | `{ friendshipId: string }`, UUID | 200 `Friendship`; принять может только адресат, повтор принятия возвращает ту же запись |
| `GET /api/friends` | — | 200 `FriendsResponse` |
| `GET /api/solo/questions` | `topic=all`, `limit=50` по умолчанию; limit — целое 1–100 | 200 `PublicQuestion[]`; перемешивание до применения limit |
| `POST /api/solo/answer` | `SoloAnswerRequest`; selectedIndex — целое 0–3; timeLeftMs — целое 0–60000 | 200 `SoloAnswerResponse` |
| `POST /api/solo/submit` | `{}` или без тела, клиентские итоги запрещены | 201 `ScoreHistory`, повтор 200 с той же записью |
| `GET /api/leaderboard` | `limit=50` по умолчанию, целое 1–100; `mode=all` по умолчанию, допустимы `all`, `solo`, `multiplayer`, `blitz_survival` | 200 `LeaderboardEntry[]`, лучший результат каждого игрока среди выбранных режимов |
| `GET /api/rooms/public` | — | 200 `PublicRoom[]`, публичные непустые комнаты в фазе waiting, не находящиеся в процессе старта |

Статусы REST-ошибок: 400 — валидация/JSON/заявка себе; 401 — авторизация; 403 — чужая заявка, запрещённый Origin или невыданный вопрос; 404 — игрок/заявка/маршрут не найден; 409 — конфликт или неверное состояние игры; 413 — большое тело; 415 — неподдерживаемая кодировка тела (`UNSUPPORTED_MEDIA_TYPE`); 500 — внутренняя ошибка; 503 — исчерпаны четырёхзначные теги. Профили, ответы авторизации и защищённые ответы имеют `Cache-Control: no-store`.

Во время активного мультиплеера (question/question_result) все `/api/solo/*` для этого игрока возвращают 409 `MULTIPLAYER_ACTIVE`, в том числе во время ожидания reconnect. Это блокирует получение решений через заранее начатую соло-игру. После game_over или выхода из комнаты соло снова доступно. Лидерборд `mode=all` сравнивает сырые лучшие баллы двух режимов; для сопоставимого соревнования используйте фильтр режима.

Соло остаётся отдельным режимом: 100 за верный ответ, 0 за неверный; клиентское время не влияет на баллы. Повтор того же ответа идемпотентен, изменение принятого ответа запрещено. Новая выдача вопросов начинает новую соло-игру; состояние живёт 2 часа в памяти. Пустая игра не сохраняется, досрочное завершение разрешено. Дружба не допускает двух встречных pending-записей: встречная заявка принимается транзакционно.

## Socket.io: типы комнаты и раунда

Актуальные экспортируемые типы: `src/multiplayer/types.ts`. Индекс вопроса начинается с 0; до старта он равен -1. Рейтинг сортируется по score по убыванию, затем по id. В нём остаются выбывшие после старта участники с `active: false`, чтобы результаты не потерялись.

```ts
type Phase = 'waiting' | 'question' | 'question_result' | 'game_over';
type Presence = 'online' | 'in_game' | 'offline';
interface Player extends Profile {
  connected: boolean; active: boolean; score: number; streak: number; correctCount: number;
}
interface CreateRoomRequest {
  gameMode?: "classic" | "blitz_survival";
  isPublic?: boolean; topic?: string; questionTimeSec?: number; maxPlayers?: number;
}
interface CreateRoomInput {
  gameMode?: "classic" | "blitz_survival";
  isPublic: boolean; topic: string; questionTimeSec: number; maxPlayers: number;
}
interface PublicRoom extends CreateRoomInput {
  pin: string; hostId: string | null; playerCount: number;
}
interface RoomState extends CreateRoomInput {
  pin: string; hostId: string | null; phase: Phase; questionIndex: number;
  totalQuestions: number; players: Player[]; resultsSaved: boolean;
}
interface QuestionEvent {
  pin: string; questionIndex: number; totalQuestions: number; question: PublicQuestion;
  questionStartedAt: number; endsAt: number; serverNow: number;
}
interface ResultEvent {
  pin: string; questionIndex: number; correctIndex: number; explanationKz: string;
  ranking: Player[]; serverNow: number;
}
interface SessionSnapshot {
  roomState: RoomState; currentQuestion: QuestionEvent | null; result: ResultEvent | null;
  endsAt: number | null; serverNow: number; hasAnsweredCurrent: boolean;
  score: number; streak: number; players: Player[];
}
interface AnswerRecord {
  selectedIndex: number; receivedAt: number; isCorrect: boolean; pointsEarned: number;
} // только на сервере, не передаётся клиентам
interface PresenceEvent { userId: string; status: Presence; serverNow: number }
interface ActionError { code: string; message: string }
type Ack<T = undefined> = { ok: true; data: T } | { ok: false; error: ActionError };
```

Настройки по умолчанию: isPublic=false, topic="all", questionTimeSec=20, maxPlayers=30. Время — целое 5–120 секунд, лимит игроков — целое 2–30, topic — непустая строка до 100 символов. PIN уникален среди существующих комнат и состоит из шести цифр. `all` включает весь банк; другая тема выбирается точным совпадением. Все выбранные вопросы перемешиваются и используются в игре, без ограничения количества. Старт возможен и с одним игроком для проверки подключения. Позднее присоединение после старта запрещено, восстановление существующей сессии разрешено.

## Клиент → сервер

События получают один объект payload и необязательный callback подтверждения. Для событий без параметров передавайте `{}`. Отсутствующий payload, null и посторонние поля отвергаются с `VALIDATION_ERROR`. Успешные команды управления возвращают `data: null`, а не снимок. Если callback не передан, ошибка приходит отдельным `action_error`. Успешный `submit_answer` подтверждает только приём, не раскрывая правильность ответа.

```ts
interface ClientToServerEvents {
  create_room(payload: CreateRoomRequest, ack?: (r: Ack<RoomState>) => void): void;
  join_room(payload: { pin: string }, ack?: (r: Ack<RoomState>) => void): void;
  leave_room(payload: Record<string, never>, ack?: (r: Ack<null>) => void): void;
  kick_player(payload: { userId: string }, ack?: (r: Ack<null>) => void): void;
  start_game(payload: Record<string, never>, ack?: (r: Ack<null>) => void): void;
  next_question(payload: Record<string, never>, ack?: (r: Ack<null>) => void): void;
  submit_answer(payload: { questionIndex: number; selectedIndex: number }, ack?: (r: Ack<{ accepted: boolean }>) => void): void;
  invite_friend(payload: { friendId: string }, ack?: (r: Ack<null>) => void): void;
}
```

| Событие | Правила |
| --- | --- |
| create_room | Одна активная комната на пользователя; максимум 1000 существующих комнат на процесс |
| join_room | PIN обязателен и для приватной комнаты. Повтор входа в свою комнату возвращает состояние. Лимит включает игроков в 90-секундном ожидании reconnect |
| leave_room | Явный выход немедленно отменяет право восстановления. Ведущий передаёт права первому подключённому активному игроку |
| kick_player | Только ведущий; UUID цели; себя исключать нельзя. Повторный вход исключённого игрока запрещён до удаления комнаты |
| start_game | Только ведущий, только waiting, без параллельного повторного старта; при пустой теме NO_QUESTIONS |
| next_question | Только ведущий. В question досрочно завершает ответ и показывает результат. В question_result запускает следующий вопрос либо game_over |
| submit_answer | questionIndex — неотрицательное целое, selectedIndex — целое 0–3. Повторный, устаревший, опоздавший ответ или ответ вне активной игры возвращает accepted=false без начислений |
| invite_friend | Отправитель должен находиться в waiting-комнате. Получатель должен иметь принятую дружбу и статус online. Приглашение не добавляет в комнату: получатель вызывает join_room |

Коды ошибок событий: `VALIDATION_ERROR`, `UNAUTHORIZED` (connect_error), `RATE_LIMIT`, `ALREADY_IN_ROOM`, `ROOM_LIMIT`, `ROOM_NOT_FOUND`, `KICKED`, `GAME_STARTED`, `ROOM_FULL`, `SELF_KICK`, `PLAYER_NOT_FOUND`, `INVALID_PHASE`, `ROOM_CHANGED`, `NO_QUESTIONS`, `NOT_IN_ROOM`, `HOST_ONLY`, `NOT_FRIENDS`, `FRIEND_UNAVAILABLE`, `INTERNAL_ERROR`. Начальная загрузка статусов может прислать `PRESENCE_FAILED` через action_error.

## Сервер → клиент

```ts
interface ServerToClientEvents {
  session_ready(payload: { user: Profile; status: Presence; serverNow: number }): void;
  friends_presence(payload: PresenceEvent[]): void;
  friend_status(payload: PresenceEvent): void;
  friend_invite(payload: { pin: string; from: Profile; topic: string; serverNow: number }): void;
  room_state(payload: RoomState): void;
  question(payload: QuestionEvent): void;
  question_result(payload: ResultEvent): void;
  game_over(payload: { roomState: RoomState; ranking: Player[]; serverNow: number }): void;
  session_restored(payload: SessionSnapshot): void;
  room_left(payload: { pin: string; reason: 'left' | 'kicked' | 'reconnect_timeout' }): void;
  room_closed(payload: { pin: string }): void;
  results_save_error(payload: { pin: string; code: 'SAVE_FAILED'; message: string }): void;
  action_error(payload: ActionError): void;
}
```

`session_ready` приходит после авторизации. `friends_presence` — начальный список статусов принятых друзей, `friend_status` — последующие изменения. offline означает отсутствие подключённых сокетов, in_game — подключение и фазу question/question_result, online — остальные подключённые состояния, включая лобби и game_over. Несколько вкладок объединяются по userId; offline выставляется только после отключения последнего сокета.

`room_state` приходит при изменении состава/связи/ведущего и после сохранения итогов. `question` самостоятельно означает переход в question, `question_result` — в question_result; отдельный room_state для этих переходов не обязателен. `game_over` содержит финальный снимок. Каждое событие question отправляется всем активным участникам, включая ведущего; в нём нет correctIndex и explanationKz. Эти поля раскрываются в question_result и в result восстановленной сессии, если раунд уже закончен.

## Таймер, очки, финал

Во время question общие `players` в room_state, ответе join_room и session_restored содержат score/streak/correctCount на начало раунда. Так изменение чужого счёта не раскрывает правильность ответа. Отдельные поля `score` и `streak` в session_restored возвращают актуальные личные значения восстанавливающегося игрока. После question_result весь рейтинг актуален.

Серверное `endsAt = questionStartedAt + questionTimeSec * 1000`. Клиент отображает оставшееся время с поправкой `serverNow - Date.now()` на момент получения; значение `timeLeftMs` в мультиплеере не принимается. Сетевая задержка может влиять на точность отображения, но не меняет серверный дедлайн.

При ответе сервер записывает Date.now(). Время приёма строго меньше endsAt; пакет ровно на дедлайне отклоняется. Для правильного ответа:

```ts
remaining = clamp((endsAt - receivedAt) / (endsAt - questionStartedAt), 0, 1);
streak = previousStreak + 1;
points = Math.round(500 + 500 * remaining) + Math.min(streak, 5) * 100;
```

Первый правильный ответ серии получает бонус +100, второй +200, шестой и далее +500. Сама серия хранит фактическое количество правильных ответов, ограничивается только бонус. Неверный ответ и пропуск дают 0 и сбрасывают серию. Пропуск фиксируется при завершении раунда. Все расчёты целочисленные, клиентские значения очков игнорируются.

Комната хранит `answers: Map<userId, AnswerRecord>` для текущего индекса. При дедлайне либо ответах всех **подключённых активных** игроков сервер синхронно меняет фазу, отменяет round timeout и рассылает result. При нуле подключённых игроков не применяется автоматическое правило «все ответили»: раунд ждёт своего дедлайна. Таймеры защищены проверкой комнаты, фазы и индекса, поэтому запоздалый callback прошлого раунда не завершает следующий.

Результат показывается 5 секунд, затем следующий вопрос/финал наступает автоматически. Ведущий может ускорить переход. По завершении последнего результата фаза game_over, автоматически сохраняются все участники, присутствовавшие на старте, в том числе отключившиеся, вышедшие и исключённые после старта. Если все явно выбыли раньше, игра завершается досрочно с текущими очками. totalCount равен числу вопросов выбранной игры, correctCount — числу фактически правильных ответов.

Сохранение транзакционное: `ScoreHistory.mode = "multiplayer"`. Каждому участнику при старте выделяется постоянный ID записи; повтор сохранения использует upsert, не создавая дубликатов. game_over отправляется сразу с resultsSaved=false; после записи приходит room_state с resultsSaved=true. При ошибке приходит results_save_error, повтор каждые 5 секунд до удаления комнаты. Перезапуск процесса теряет комнаты и ещё не сохранённые результаты; долговечная очередь сохранения не реализована.

## Reconnect, очистка и ограничения

После отключения последнего сокета игрок остаётся active=true, connected=false на 90 секунд. Он не блокирует правило «все подключённые ответили», но может получить пропуск при дедлайне. Ведущий сохраняет полномочия на время ожидания. Возврат с тем же токеном отменяет grace timeout, восстанавливает связь и даёт session_restored; дополнительная вкладка также получает этот снимок. Снимок включает вопрос, серверные временные метки, факт принятого ответа, счёт, серию, игроков, фазу и раскрытый результат только после завершения раунда. Повторно отвечать на уже принятый вопрос нельзя.

Через 90 секунд без reconnect игрок выбывает; ведущим становится первый подключённый активный игрок в порядке вступления. Если такого игрока нет, hostId=null; следующий восстановившийся активный игрок получает права. После истечения grace прежний участник не возвращается в начавшуюся игру. Явный leave/kick grace не предоставляют.

Пустые waiting-комнаты и завершённые комнаты удаляются через 10 минут. Возврат игроков в пустое лобби отменяет его очистку. При удалении освобождаются round/advance/cleanup/retry/grace-таймеры и ссылки membership, отправляется room_closed. Закрытие сервера отменяет таймеры через dispose. Незавершённая комната с оставшимся активным участником не удаляется только за отсутствие действий в лобби. Приватность PIN не заменяет авторизацию пользователя.

Движок рассчитан на один Node.js-процесс и стандартный адаптер Socket.io в памяти. Несколько процессов потребуют общего хранилища комнат, блокировок и распределённой доставки. Доставка событий не является долговечным журналом; при потере связи используйте снимок session_restored.

## Проверка

`npm test` запускает существующие node:test и Vitest. `npm run test:multiplayer` запускает только мультиплеер. Vitest проверяет формулу и streak, двойные/устаревшие ответы, дедлайн, ранний переход, отмену таймеров, reconnect, смену ведущего, очистку и повтор записи. Интеграционный тест подключает настоящие Socket.io-клиенты к HTTP-серверу и проверяет middleware, статусы, приглашение, REST-комнаты, несколько вкладок, восстановление и ScoreHistory в отдельной временной SQLite-БД.


## Блиц на выживание — gameMode: "blitz_survival"

create_room принимает опциональный gameMode: "classic" | "blitz_survival". По умолчанию classic; поле всегда возвращается в RoomState и PublicRoom. Существующие question/question_result/submit_answer/next_question относятся к classic. В блице next_question возвращает INVALID_PHASE, классический submit_answer — accepted=false. questionTimeSec хранится для совместимости, но не управляет блиц-таймерами.

start_game один раз перемешивает выбранную тему для комнаты. Все идут по одному порядку, но со своей скоростью: вопрос выбирается как questions[currentQuestionIndex % questions.length]. Индекс монотонно растёт и не сбрасывается при зацикливании. Подключённые на старте игроки получают банк 60000 мс; отключённые участники лобби считаются выбывшими и не получают дополнительного времени после старта.

```ts
interface BlitzPlayer {
  userId: string; name: string; status: 'alive' | 'eliminated'; remainingMs: number;
  score: number; streak: number; answeredCount: number; currentQuestionIndex: number;
  eliminatedAt: number | null; survivalMs: number;
}
interface BlitzPersonal {
  roomPin: string; questionIndex: number; question: PublicQuestion | null;
  timeBankMs: number; questionStartedAt: number; endsAt: number;
  score: number; streak: number; serverNow: number; players: BlitzPlayer[];
}
interface BlitzNext extends BlitzPersonal {
  isCorrect: boolean; correctIndex: number; timeDeltaMs: number;
}
interface BlitzOver {
  roomPin: string; winnerId: string | null; ranking: BlitzPlayer[]; serverNow: number;
}
// Дополнения к ClientToServerEvents:
// blitz_submit_answer(payload: { roomPin: string; questionIndex: number; selectedIndex: number },
//   ack?: (r: Ack<{ accepted: boolean }>) => void): void;
// Дополнения к ServerToClientEvents:
// blitz_game_started(payload: BlitzPersonal): void;
// blitz_next_question(payload: BlitzNext): void;
// blitz_state_tick(payload: { roomPin: string; players: BlitzPlayer[]; serverNow: number }): void;
// blitz_player_eliminated(payload: { userId: string; name: string; score: number; answeredCount: number }): void;
// blitz_game_over(payload: BlitzOver): void;
```

blitz_game_started и blitz_next_question отправляются лично всем вкладкам соответствующего пользователя. В первом событии timeBankMs=60000. В последующих снимках timeBankMs — актуальный остаток на serverNow, endsAt — серверный дедлайн. PublicQuestion не содержит решения. correctIndex в BlitzNext относится только к предыдущему ответу. Остальные блиц-события рассылаются всем активным участникам комнаты, включая выбывших зрителей.

Ответ проверяется по авторизованному userId, roomPin, текущему личному индексу и статусу alive. Повтор старого индекса возвращает accepted=false. selectedIndex — целое 0–3, questionIndex — неотрицательное целое; посторонние поля запрещены. Время от клиента не принимается.

Сервер вычитает Date.now() - questionStartedAt из банка до проверки бонуса. Если остаток <=0, ответ отклоняется и игрок выбывает. Верный ответ добавляет 5000 мс (потолок 90000), увеличивает серию и даёт 150 + min(streak * 50, 350) очков. Ошибка отнимает 10000 мс (минимум 0), сбрасывает серию и не даёт очков. Принятый ответ увеличивает answeredCount, включая ошибку с выбыванием. Если игрок жив, сервер обновляет время начала, увеличивает индекс и отправляет следующий вопрос. При выбывании следующего вопроса нет: клиент получает blitz_player_eliminated и tick/финал.

Интервал 500 мс проверяет все банки по серверному времени; проверки также выполняются перед ответами, выходом, восстановлением соединения и выдачей снимка. Tick несёт свежие remainingMs, а не уменьшает банки на условные 500 мс. Истёкшие дедлайны обрабатываются хронологически, группами равного времени. После каждой группы проверяется финал: задержка event loop не превращает победу последнего выжившего в ничью. Одинаковые дедлайны последних игроков дают winnerId=null. При истечении eliminatedAt фиксируется на серверном дедлайне; при добровольном выходе или штрафе — в момент события. При исходных >=2 участниках конец наступает при <=1 живом; при одном — только после его выбывания. Рейтинг: сначала живой победитель, затем survivalMs по убыванию, score по убыванию, userId для разрешения равенства. На финале время фиксируется на моменте, когда условие окончания впервые выполнено; победитель не может получить дополнительные очки между дедлайном соперника и callback интервала.

Финал использует фазу game_over и событие blitz_game_over вместо классического game_over. Интервал очищается clearInterval при финале, удалении и dispose. Итоги сохраняются одной транзакцией через существующий механизм повтора со стабильными ID, mode="blitz_survival", totalCount=личный answeredCount. Подтверждение записи — room_state с resultsSaved=true. GET /api/leaderboard поддерживает mode=blitz_survival; mode=all включает новый режим.

Разрыв связи не останавливает личный таймер. session_restored сохраняет общую структуру и дополнительно содержит blitz?: BlitzPersonal; currentQuestion/result равны null, hasAnsweredCurrent=false (принятый ответ сразу сменяет индекс). Личные score/streak остаются актуальными. После финала blitz.question=null даже у победителя, банк и финальный рейтинг больше не изменяются. Явный leave/kick означает выбывание; дальнейший вход в начатый матч запрещён. Выбывший может смотреть матч до выхода. В активном блице сохраняется блокировка соло-эндпоинтов и действуют существующие правила авторизации, ведущего и очистки через 10 минут.
