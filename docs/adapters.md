# Адаптеры сайтов

Адаптер находит записи на странице и сообщает, что о них известно. Он нужен, если универсальный адаптер не видит записи конкретного сайта или путает их названия и каналы. Нужны исходный код проекта и доступ к сайту или сохранённая страница.

Код: `src/core/adapters`.

| Файл | Содержание |
|---|---|
| `types.ts` | Контракт `SiteAdapter` и `FoundAudio` |
| `generic.ts` | Универсальный адаптер для любой страницы |
| `index.ts` | Список адаптеров. Берётся первый подходящий |

## Контракт

```ts
interface SiteAdapter {
  id: string;
  matches(location: Location): boolean; // подходит ли адрес
  scan(root: Document): FoundAudio[];   // какие записи видны сейчас
}
```

| Поле `FoundAudio` | Значение |
|---|---|
| `url` | Полный адрес аудио. По нему запись узнаётся при повторном поиске |
| `title` | Название, которое сайт прямо указал для записи |
| `caption` | Строка с карточки записи. Показывается, если нет названия |
| `sourceId` | Номер записи на сайте |
| `channel` | Канал |
| `recordedAt` | Время записи |
| `duration` | Длительность в секундах |

Чего сайт не сообщает, то `null`. Придумывать значения нельзя: оператор примет их за данные сайта.

## Пример

Страница:

```html
<li class="call" data-call="4512">
  <b class="group">Диспетчер</b> <time datetime="2026-12-24T10:15:00">10:15</time>
  <audio src="/audio/4512.mp3"></audio>
</li>
```

Файл `src/core/adapters/example.ts`:

```ts
import type { SiteAdapter } from './types';

const text = (e: Element | null) => e?.textContent?.trim() || null;

export const exampleAdapter: SiteAdapter = {
  id: 'example',
  matches: (location) => location.hostname === 'calls.example.local',
  scan: (root) => [...root.querySelectorAll<HTMLElement>('li.call')].flatMap((card) => {
    const audio = card.querySelector('audio');
    if (!audio?.src) return [];
    return [{
      url: audio.src, title: null, caption: text(card.querySelector('time')),
      sourceId: card.dataset.call ?? null, channel: text(card.querySelector('.group')),
      recordedAt: card.querySelector('time')?.getAttribute('datetime') ?? null,
      duration: Number.isFinite(audio.duration) ? audio.duration : null,
    }];
  }),
};
```

В `index.ts` он ставится перед универсальным:

```ts
export const adapters: SiteAdapter[] = [exampleAdapter, genericAdapter];
```

## Правила

- `scan` вызывается при каждом изменении страницы, поэтому должен быть быстрым и ничего на странице не менять.
- Нельзя нажимать кнопки сайта, обходить вход и искать записи, которые страница не показывает.
- Очередь, распознавание и интерфейс не меняются.

## Проверка

1. Сохраните образец страницы без настоящих данных в `test-site`.
2. Добавьте проверку по образцу `tests/e2e/site.mjs`.
3. `npm run typecheck`, `npm test`, `npm run build`, затем проверьте на самом сайте.
